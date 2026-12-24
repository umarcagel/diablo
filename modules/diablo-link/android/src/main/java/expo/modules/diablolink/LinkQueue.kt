package expo.modules.diablolink

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Everything the user sends to a paired phone waits here until it has gone. The list lives on disk, so it survives Diablo being closed and the
 * phone restarting, and entries are kept for 30 days. A background worker (started with the connection service) keeps trying whenever the
 * other phone can be reached, carrying a half-sent file on from where it stopped.
 */
object LinkQueue {
  private const val KEEP_MS = Long.MAX_VALUE / 4   // waiting items are never dropped by age
  private val wake = Object()
  @Volatile private var nudged = false
  @Volatile private var running = false
  private var app: Context? = null
  private val peerNext = HashMap<String, Long>()

  private fun file(ctx: Context) = File(ctx.filesDir, "link-queue.json")
  fun outbox(ctx: Context) = File(ctx.filesDir, "link-outbox").also { it.mkdirs() }

  @Synchronized private fun load(ctx: Context): JSONArray = SafeFile.read(file(ctx)) { JSONArray(it) } ?: JSONArray()
  @Synchronized private fun save(ctx: Context, a: JSONArray) { try { SafeFile.write(file(ctx), a.toString()) } catch (e: Exception) { LinkLog.problem("saving the send list", e) } }

  @Synchronized private fun update(ctx: Context, id: String, change: (JSONObject) -> Unit) {
    val a = load(ctx)
    for (i in 0 until a.length()) if (a.getJSONObject(i).optString("id") == id) { change(a.getJSONObject(i)); save(ctx, a); return }
  }

  @Synchronized fun add(ctx: Context, e: JSONObject) {
    val a = load(ctx)
    e.put("id", LinkConfig.randomHex(6)).put("created", System.currentTimeMillis()).put("state", "waiting").put("tries", 0).put("error", "")
    a.put(e)
    save(ctx, a)
    synchronized(peerNext) { peerNext.remove(e.optString("pid")) }
    nudge()
  }

  @Synchronized fun remove(ctx: Context, id: String) {
    val a = load(ctx)
    val n = JSONArray()
    for (i in 0 until a.length()) {
      val o = a.getJSONObject(i)
      if (o.optString("id") == id) { if (o.optBoolean("owned")) try { File(o.optString("uri")).delete() } catch (x: Exception) {} } else n.put(o)
    }
    save(ctx, n)
  }

  @Synchronized fun dropPeer(ctx: Context, pid: String) {
    val a = load(ctx)
    for (i in 0 until a.length()) { val o = a.getJSONObject(i); if (o.optString("pid") == pid) remove(ctx, o.optString("id")) }
  }

  /** Try again now: one entry, or all of them when id is empty. */
  fun retry(ctx: Context, id: String) {
    val a = load(ctx)
    for (i in 0 until a.length()) {
      val o = a.getJSONObject(i)
      if (id.isBlank() || o.optString("id") == id) update(ctx, o.optString("id")) { it.put("state", "waiting").put("error", "").put("fails", 0).put("failAt", 0L) }
    }
    synchronized(peerNext) { peerNext.clear() }
    lastCheck = 0L
    nudge()
  }

  /** The list for the screen (no file locations). */
  fun list(ctx: Context): JSONArray {
    val a = load(ctx)
    val out = JSONArray()
    for (i in 0 until a.length()) {
      val o = a.getJSONObject(i)
      out.put(JSONObject().put("id", o.optString("id")).put("pid", o.optString("pid")).put("kind", o.optString("kind")).put("title", o.optString("title")).put("size", o.optLong("size"))
        .put("state", o.optString("state")).put("error", o.optString("error")).put("tries", o.optInt("tries")).put("created", o.optLong("created")))
    }
    return out
  }

  /** What is waiting for one phone, as that phone sees it when it asks (no file locations, nothing that is being pushed right now). */
  fun pendingFor(ctx: Context, pid: String): JSONArray {
    val a = load(ctx)
    val out = JSONArray()
    for (i in 0 until a.length()) {
      val o = a.getJSONObject(i)
      if (o.optString("pid") != pid || o.optString("state") == "sending") continue
      if (out.length() >= 40) break
      val item = o.optString("kind") == "item"
      out.put(JSONObject().put("id", o.optString("id")).put("kind", o.optString("kind")).put("title", o.optString("title").take(120)).put("name", o.optString("name")).put("rel", o.optString("rel")).put("size", if (item) o.optString("text").toByteArray().size.toLong() else o.optLong("size")).put("tid", o.optString("tid")).put("ikind", o.optString("ikind")))
    }
    return out
  }
  fun entry(ctx: Context, id: String, pid: String): JSONObject? {
    val a = load(ctx)
    for (i in 0 until a.length()) { val o = a.getJSONObject(i); if (o.optString("id") == id && o.optString("pid") == pid) return o }
    return null
  }
  fun markPull(ctx: Context, id: String) = update(ctx, id) { it.put("pullAt", System.currentTimeMillis()).put("error", "The other phone is fetching this now.") }
  /** The other phone has fetched this item itself: it is done. */
  fun complete(ctx: Context, id: String, pid: String) {
    val o = entry(ctx, id, pid) ?: return
    LinkLog.add("sent", o.optString("title"), LinkConfig.peerName(pid), "fetched by the other phone")
    remove(ctx, id)
  }

  @Volatile private var pullBusy = false
  fun pullAsync(c: Context, pid: String) {
    if (pullBusy) return
    pullBusy = true
    Thread({ try { pullFrom(c, pid) } catch (e: Exception) {} finally { pullBusy = false } }, "link-pull").also { it.isDaemon = true }.start()
  }

  /** Fetches, one by one, everything the other phone has waiting for this one. Carries a half-fetched file on from where it stopped. */
  fun pullFrom(c: Context, pid: String): JSONObject {
    val name = LinkConfig.peerName(pid).ifBlank { "the other phone" }
    val secret = LinkConfig.secretFor(pid) ?: return JSONObject().put("ok", false).put("error", "This phone is no longer paired.")
    val prefs = c.getSharedPreferences("diablo-pull", Context.MODE_PRIVATE)
    val l = call(c, pid, JSONObject().put("op", "pending"), "")
    if (!l.optBoolean("ok")) return JSONObject().put("ok", false).put("error", l.optString("error", "Could not ask $name.")).put("unreachable", l.optBoolean("unreachable"))
    val items = l.optJSONArray("items") ?: JSONArray()
    var got = 0
    var lastErr = ""
    for (i in 0 until items.length()) {
      val it = items.getJSONObject(i)
      val id = it.optString("id")
      val key = "done_${pid}_$id"
      if (prefs.getLong(key, 0L) == 0L) {
        val res: JSONObject
        if (it.optString("kind") == "item") {
          val tmp = File(c.cacheDir, "pull-$id.txt")
          res = LinkClient.exchange(c, secret, pid, LinkConfig.hostOf(pid), LinkConfig.portOf(pid), JSONObject().put("op", "pull").put("id", id), "", tmp.absolutePath)
          if (res.optBoolean("ok")) {
            val text = try { tmp.readText() } catch (e: Exception) { "" }
            tmp.delete()
            Arrivals.notify(c, name, it.optString("title").take(60).ifBlank { "A " + it.optString("ikind", "text") }, null)
            Inbox.add(JSONObject().put("kind", it.optString("ikind", "text").ifBlank { "text" }.take(12)).put("title", it.optString("title")).put("text", text.take(200000)).put("from", name))
          }
        } else {
          val (dir, clean) = LinkServer.targetDir(JSONObject().put("name", it.optString("name", "file")).put("rel", it.optString("rel")))
          val dest = LinkServer.uniqueFile(dir, clean)
          res = LinkClient.exchange(c, secret, pid, LinkConfig.hostOf(pid), LinkConfig.portOf(pid), JSONObject().put("op", "pull").put("id", id), "", dest.absolutePath)
          if (res.optBoolean("ok")) LinkServer.arrived(c, File(res.optString("path", dest.absolutePath)), dir, name, res.optLong("size", 0))
        }
        if (!res.optBoolean("ok")) {
          lastErr = res.optString("error", "")
          LinkLog.add("failed", it.optString("title"), name, ("fetch: " + lastErr).take(150))
          if (res.optBoolean("unreachable")) return JSONObject().put("ok", false).put("unreachable", true).put("got", got).put("error", lastErr)
          continue
        }
        prefs.edit().putLong(key, System.currentTimeMillis()).apply()
        got++
      }
      val d = LinkClient.exchange(c, secret, pid, LinkConfig.hostOf(pid), LinkConfig.portOf(pid), JSONObject().put("op", "done").put("id", id), "", "")
      if (d.optBoolean("ok")) prefs.edit().remove(key).apply()
    }
    return JSONObject().put("ok", true).put("got", got).put("left", items.length() - got).put("error", lastErr)
  }

  /** The "Get files waiting on the other phone" button: one phone, or all of them when pid is blank. */
  fun pullNow(c: Context, pid: String): JSONObject {
    var got = 0
    var err = ""
    var unreachable = false
    val ids = if (pid.isBlank()) LinkConfig.peerIds().toList() else listOf(pid)
    for (p in ids) {
      val r = try { pullFrom(c, p) } catch (e: Exception) { JSONObject().put("ok", false).put("error", e.message ?: "failed") }
      got += r.optInt("got", 0)
      if (!r.optBoolean("ok")) { err = r.optString("error"); unreachable = unreachable || r.optBoolean("unreachable") }
    }
    return JSONObject().put("ok", err.isBlank()).put("got", got).put("error", err).put("unreachable", unreachable)
  }

  /** Sends one tiny file straight away (not queued) so the connection check can say whether files really get through, and why not. */
  fun testFile(c: Context, pid: String): JSONObject {
    val f = File(c.cacheDir, "diablo-test.txt")
    try { f.writeText("Diablo test file, sent " + java.util.Date()) } catch (e: Exception) { return JSONObject().put("ok", false).put("error", "Could not make the test file.") }
    val t0 = System.currentTimeMillis()
    val r = try { call(c, pid, JSONObject().put("op", "put").put("name", "Diablo test.txt").put("size", f.length()), f.absolutePath) } catch (e: Exception) { JSONObject().put("ok", false).put("error", e.message ?: "failed").put("unreachable", true) }
    f.delete()
    return JSONObject().put("ok", r.optBoolean("ok")).put("ms", System.currentTimeMillis() - t0).put("error", r.optString("detail", "").ifBlank { r.optString("error", "") }).put("unreachable", r.optBoolean("unreachable"))
  }

  /** Puts a file in the queue. A file that might not be there later (picked through Android's picker, or kept in the cache) is copied first. */
  fun addFile(ctx: Context, pid: String, uri: String, name: String, size: Long, rel: String, mt: Long, tid: String): JSONObject {
    val e = JSONObject().put("pid", pid).put("kind", "file").put("title", if (rel.isBlank()) name else "$rel/$name").put("name", name).put("rel", rel).put("mt", mt).put("tid", tid)
    if (uri.startsWith("content:") || uri.contains("/cache/")) {
      val copy = File(outbox(ctx), LinkConfig.randomHex(8))
      try {
        val ins = LinkClient.openBody(ctx, uri) ?: return JSONObject().put("ok", false).put("error", "Could not read that file.")
        var n = 0L
        ins.use { i -> FileOutputStream(copy).use { o -> val buf = ByteArray(65536); while (true) { val r = i.read(buf); if (r < 0) break; o.write(buf, 0, r); n += r } } }
        e.put("uri", copy.absolutePath).put("owned", true).put("size", n)
        // The copy is a new file: the change time of the original no longer matches, so keep the id only if the sizes agree.
        if (size > 0 && n != size) e.put("tid", "")
      } catch (x: Exception) {
        copy.delete()
        return JSONObject().put("ok", false).put("error", "Not enough space to keep that file ready to send.")
      }
    } else {
      val path = resolvePath(uri)
      LinkPaths.problem(path)?.let { return JSONObject().put("ok", false).put("error", it) }
      e.put("uri", path).put("size", if (File(path).isFile) File(path).length() else size)
    }
    add(ctx, e)
    return JSONObject().put("ok", true).put("id", e.optString("id"))
  }

  /** A path from the Files page starts at the storage root ("Download/a.apk"); make it a full path. */
  fun resolvePath(p: String): String = LinkPaths.resolve(p)

  fun addItem(ctx: Context, pid: String, kind: String, title: String, text: String): JSONObject {
    add(ctx, JSONObject().put("pid", pid).put("kind", "item").put("ikind", kind.take(12)).put("title", title.take(200)).put("text", text.take(200000)))
    return JSONObject().put("ok", true)
  }

  fun start(ctx: Context) {
    app = ctx.applicationContext
    if (running) return
    running = true
    Thread({ loop() }, "link-queue").also { it.isDaemon = true }.start()
  }
  fun stop() { running = false; nudge() }
  fun nudge() { synchronized(wake) { nudged = true; wake.notifyAll() } }

  private fun c0(): Context = app!!

  private fun loop() {
    while (running) {
      try { checkVersions(c0()) } catch (e: Exception) {}
      try { process() } catch (e: Exception) { LinkLog.problem("send list", e) }
      try { tidy(c0()) } catch (e: Exception) {}
      synchronized(wake) {
        if (!nudged) try { wake.wait(15000) } catch (e: InterruptedException) {}
        nudged = false
      }
    }
  }

  @Volatile private var lastTidy = 0L
  /** Every few hours: removes half-received files older than 3 days and sending copies that no waiting item uses any more. */
  private fun tidy(c: Context) {
    val now = System.currentTimeMillis()
    if (now - lastTidy < 6L * 3600 * 1000) return
    lastTidy = now
    val used = HashSet<String>()
    val a = load(c)
    for (i in 0 until a.length()) used.add(a.getJSONObject(i).optString("uri"))
    outbox(c).listFiles()?.forEach { f -> if (f.absolutePath !in used && now - f.lastModified() > 24L * 3600 * 1000) f.delete() }
    c.cacheDir.listFiles()?.forEach { f -> if ((f.name.startsWith("pull-") || f.name == "diablo-test.txt") && now - f.lastModified() > 24L * 3600 * 1000) f.delete() }
    val dirs = ArrayList<File>()
    for (b in listOf(android.os.Environment.DIRECTORY_PICTURES, android.os.Environment.DIRECTORY_MOVIES, android.os.Environment.DIRECTORY_MUSIC, android.os.Environment.DIRECTORY_DOWNLOADS, android.os.Environment.DIRECTORY_DOCUMENTS)) dirs.add(File(android.os.Environment.getExternalStoragePublicDirectory(b), "Diablo Link"))
    c.getExternalFilesDir(null)?.let { dirs.add(File(it, "Diablo Link")) }
    fun walk(d: File, depth: Int) {
      val list = d.listFiles() ?: return
      for (f in list) {
        if (f.isDirectory) { if (depth < 4) walk(f, depth + 1) }
        else if ((f.name.endsWith(".part") || f.name.endsWith(".part.info")) && now - f.lastModified() > 3L * 24 * 3600 * 1000) f.delete()
      }
    }
    dirs.forEach { if (it.isDirectory) walk(it, 0) }
  }

  /** The self-check on the Connection check page: every step a file needs, one by one, each with a pass or fail and what to do. */
  fun selfCheck(c: Context, pid: String): String {
    val out = JSONArray()
    fun step(t: String, ok: Boolean, note: String) { out.put(JSONObject().put("t", t).put("ok", ok).put("note", note)) }
    val tmp = File(c.cacheDir, "self-check.txt")
    try {
      tmp.writeText("Diablo self-check")
      val found = LinkPaths.problem(LinkPaths.resolve(tmp.absolutePath))
      step("Diablo can find a file on this phone", found == null, found ?: "")
    } catch (e: Exception) { step("Diablo can find a file on this phone", false, e.javaClass.simpleName) }
    try {
      val copy = File(outbox(c), "selfcheck")
      LinkClient.openBody(c, tmp.absolutePath)!!.use { i -> FileOutputStream(copy).use { o -> i.copyTo(o) } }
      val same = copy.length() == tmp.length()
      copy.delete()
      step("A sending copy can be made", same, if (same) "" else "The copy came out a different size.")
    } catch (e: Exception) { step("A sending copy can be made", false, "Not enough space or no permission (${e.javaClass.simpleName}).") }
    tmp.delete()
    try {
      val d = LinkServer.inboxDir("x.jpg")
      val t = File(d, ".selfcheck")
      t.writeText("x"); val ok = t.exists(); t.delete()
      val own = d.absolutePath.contains("/Android/data/")
      step("This phone can save received files", ok, if (own) "Saving in Diablo's own folder, because this phone does not give Diablo access to Pictures and Downloads. Turn on all-files access in Settings to use the normal folders." else "")
      val free = d.usableSpace
      step("This phone has room for files", free > 200L * 1024 * 1024, "${Fmt.size(free)} free." + if (free > 200L * 1024 * 1024) "" else " Free some space.")
    } catch (e: Exception) { step("This phone can save received files", false, "${e.javaClass.simpleName}: ${e.message ?: ""}".take(100)) }
    try {
      val saved = SafeFile.read(file(c)) { JSONArray(it) }
      step("The send list is healthy", saved != null || !file(c).exists(), if (saved == null && file(c).exists()) "It could not be read. Diablo will start a new one." else "${saved?.length() ?: 0} waiting.")
    } catch (e: Exception) { step("The send list is healthy", false, e.javaClass.simpleName) }
    val r = refresh(c, pid)
    val name = LinkConfig.peerName(pid).ifBlank { "The other phone" }
    step("$name answers", r.optString("state") == "ok", when (r.optString("state")) { "ok" -> "Answered in ${r.optLong("ms")} ms. Diablo ${r.optString("ver")}." ; "key" -> "It is there but does not accept the saved key. Use Reconnect with a code." ; else -> "No answer. " + r.optString("error", "Open Diablo there, on the same Wi-Fi or hotspot.") })
    if (r.optString("state") == "ok") {
      val t = testFile(c, pid)
      step("$name accepts a file", t.optBoolean("ok"), if (t.optBoolean("ok")) "A test file arrived in ${t.optLong("ms")} ms." else t.optString("error", "It did not arrive."))
      val p = call(c, pid, JSONObject().put("op", "pending"), "")
      step("$name can hand over waiting files", p.optBoolean("ok"), if (p.optBoolean("ok")) "" else if (LinkConfig.peerVersion(pid) in 1..3599) "It runs an older Diablo. Update it." else p.optString("error", ""))
    } else {
      step("$name accepts a file", false, "Skipped: it did not answer.")
    }
    return out.toString()
  }

  private val busyPeers = HashSet<String>()
  private val FAIL_WAITS = longArrayOf(10L * 60000, 60L * 60000, 6L * 3600000, 24L * 3600000)

  /** One worker per paired phone, so a big file or an unreachable phone never holds up the others. */
  private fun process() {
    val c = app ?: return
    val now = System.currentTimeMillis()
    val pids = HashSet<String>()
    val a = load(c)
    for (i in 0 until a.length()) {
      val e = a.getJSONObject(i)
      val pid = e.optString("pid")
      if (now - e.optLong("created") > KEEP_MS || LinkConfig.secretFor(pid) == null) { remove(c, e.optString("id")); continue }
      pids.add(pid)
    }
    for (pid in pids) {
      val go = synchronized(busyPeers) { busyPeers.add(pid) }
      if (!go) continue
      Thread({
        try { processPeer(c, pid) } catch (e: Exception) { LinkLog.problem("sending", e) } finally { synchronized(busyPeers) { busyPeers.remove(pid) } }
      }, "link-send-" + pid.take(4)).also { it.isDaemon = true }.start()
    }
  }

  private fun processPeer(c: Context, pid: String) {
    val a = load(c)
    val mine = ArrayList<JSONObject>()
    for (i in 0 until a.length()) { val e = a.getJSONObject(i); if (e.optString("pid") == pid) mine.add(e) }
    // Small things first, so a note or a photo is not stuck behind a huge video.
    mine.sortBy { if (it.optString("kind") == "item") 0L else it.optLong("size") }
    for (e in mine) {
      val now = System.currentTimeMillis()
      val id = e.optString("id")
      if (entry(c, id, pid) == null) continue
      if (e.optString("state") == "failed") {
        // Failed things are tried again by themselves after a while (10 min, 1 h, 6 h, then daily): the cause may have been fixed.
        val wait = FAIL_WAITS[(e.optInt("fails", 1) - 1).coerceIn(0, FAIL_WAITS.size - 1)]
        if (now - e.optLong("failAt") < wait) continue
        update(c, id) { it.put("state", "waiting") }
      }
      if (now - e.optLong("pullAt") < 120000L) continue
      val until = synchronized(peerNext) { peerNext[pid] ?: 0L }
      if (now < until) return
      update(c, id) { it.put("state", "sending") }
      val r = try { attempt(c, e) } catch (x: Exception) { JSONObject().put("ok", false).put("error", "Sending stopped unexpectedly (${x.javaClass.simpleName}). It will try again.").put("soft", true).put("mine", true) }
      if (r.optBoolean("ok")) {
        LinkLog.add("sent", e.optString("title"), LinkConfig.peerName(pid))
        remove(c, id)
        if (now - e.optLong("created") > 60000) Arrivals.sentLater(c, LinkConfig.peerName(pid), e.optString("title"))
      } else if (r.optBoolean("unreachable") || r.optBoolean("soft")) {
        val tries = e.optInt("tries") + 1
        val who = LinkConfig.peerName(pid).ifBlank { "the phone" }
        val detail = r.optString("detail", "")
        val msg = if (r.optBoolean("soft")) (if (r.optBoolean("mine")) r.optString("error") else "$who says: ${r.optString("error")}") else "Can't reach $who on this network yet. Both phones need Diablo open and the same Wi-Fi or hotspot." + if (detail.isNotBlank()) " ($detail)" else ""
        update(c, id) { it.put("state", "waiting").put("tries", tries).put("error", msg) }
        if (tries == 1 || tries % 5 == 0) LinkLog.add("waiting", e.optString("title"), who, (if (r.optBoolean("soft")) r.optString("error") else detail).take(150))
        synchronized(peerNext) { peerNext[pid] = System.currentTimeMillis() + minOf(60000L, 10000L shl minOf(tries, 3)) }
        return
      } else {
        val old = LinkConfig.peerVersion(pid) == 0
        val why = r.optString("error", "Could not send.")
        val fails = e.optInt("fails") + 1
        LinkLog.add("failed", e.optString("title"), LinkConfig.peerName(pid), why)
        val tail = " Diablo will check again by itself."
        update(c, id) { it.put("state", "failed").put("fails", fails).put("failAt", System.currentTimeMillis()).put("error", (if (old) "${LinkConfig.peerName(pid)} runs an older Diablo and refused this. Update it, then tap Try now. ($why)" else why) + tail) }
      }
    }
  }

  private fun call(c: Context, pid: String, header: JSONObject, body: String): JSONObject {
    val secret = LinkConfig.secretFor(pid) ?: return JSONObject().put("ok", false).put("error", "This phone is no longer paired.")
    var r = LinkClient.exchange(c, secret, pid, LinkConfig.hostOf(pid), LinkConfig.portOf(pid), header, body, "")
    // A hang-up only means "the saved key is wrong" when the device that hung up is really this one (its advertised name matches). Another Diablo device on the network will always hang up on a key that is not its own.
    val wanted = LinkConfig.peerName(pid).trim()
    val savedHost = LinkConfig.hostOf(pid)
    var hung = false
    if (r.optBoolean("hungup") && !r.optBoolean("ok")) {
      try {
        val l = LinkClient.discover()
        for (i in 0 until l.length()) { val d = l.getJSONObject(i); if (d.getString("host") == savedHost && d.optString("name").trim().equals(wanted, true)) hung = true }
      } catch (e: Exception) { }
    }
    if (!r.optBoolean("ok") && r.optBoolean("unreachable")) {
      // First the quick ways: the hotspot/router address, then what other paired devices saw.
      val q = try { Finder.quick(c, pid) } catch (e: Exception) { null }
      if (q != null) { r = LinkClient.exchange(c, secret, pid, q.first, q.second, header, body, "") }
    }
    if (!r.optBoolean("ok") && r.optBoolean("unreachable")) {
      // Its address may have changed: look for it again, first by broadcast, then by trying every address on this network (hotspots often block broadcasts).
      for (round in 0..1) {
        val list = if (round == 0) LinkClient.discover() else LinkClient.scan(savedHost)
        var found = false
        for (i in 0 until list.length()) {
          val d = list.getJSONObject(i)
          val hello = LinkClient.exchange(c, secret, pid, d.getString("host"), d.getInt("port"), JSONObject().put("op", "hello"), "", "")
          if (hello.optBoolean("hungup") && round == 0 && d.optString("name").trim().equals(wanted, true)) hung = true
          if (hello.optBoolean("ok")) {
            hung = false
            LinkConfig.setHost(pid, d.getString("host"), d.getInt("port"))
            LinkConfig.setPeerVersion(pid, hello.optInt("v", 0), hello.optString("ver", ""))
            r = LinkClient.exchange(c, secret, pid, d.getString("host"), d.getInt("port"), header, body, "")
            found = true
            break
          }
        }
        if (found) break
      }
    }
    if (!r.optBoolean("ok") && hung) r.put("hungup", true)
    return r
  }

  /** The "Refresh connection" button: look for the phone again, keeping the saved key. state = ok, key (something answers but will not accept our key) or unreachable. */
  fun refresh(c: Context, pid: String): JSONObject {
    val t0 = System.currentTimeMillis()
    val r = try { call(c, pid, JSONObject().put("op", "hello").put("chk", 1), "") } catch (e: Exception) { JSONObject().put("ok", false).put("unreachable", true) }
    if (r.optBoolean("ok")) {
      LinkConfig.setPeerVersion(pid, r.optInt("v", 0), r.optString("ver", ""))
      c.getSharedPreferences("diablo-update", Context.MODE_PRIVATE).edit().putInt("keybad_$pid", 0).apply()
      retry(c, "")
      return JSONObject().put("state", "ok").put("ms", System.currentTimeMillis() - t0).put("ver", r.optString("ver", "")).put("free", r.optLong("free", -1L))
    }
    if (r.optBoolean("hungup")) return JSONObject().put("state", "key")
    return JSONObject().put("state", "unreachable").put("error", r.optString("detail", "").ifBlank { r.optString("error", "") })
  }

  /** Two answers in a row where the other phone is there but hangs up: its key is probably gone. Ask the user once in a while. */
  private fun noteKeyProblem(c: Context, pid: String, bad: Boolean) {
    val prefs = c.getSharedPreferences("diablo-update", Context.MODE_PRIVATE)
    if (!bad) { if (prefs.getInt("keybad_$pid", 0) != 0) prefs.edit().putInt("keybad_$pid", 0).apply(); return }
    val n = prefs.getInt("keybad_$pid", 0) + 1
    val now = System.currentTimeMillis()
    prefs.edit().putInt("keybad_$pid", n).apply()
    if (n >= 2 && now - prefs.getLong("keycard_$pid", 0L) > 5L * 60 * 1000) {
      prefs.edit().putLong("keycard_$pid", now).apply()
      Inbox.add(JSONObject().put("kind", "keyproblem").put("title", LinkConfig.peerName(pid)).put("pid", pid).put("pc", LinkConfig.peerVersion(pid) >= 9999999))
    }
  }

  /** A quick hello to one phone for the connection check: reachable or not, how long, its version and free space. */
  fun ping(c: Context, pid: String): JSONObject {
    val t0 = System.currentTimeMillis()
    val r = try { call(c, pid, JSONObject().put("op", "hello").put("chk", 1), "") } catch (e: Exception) { JSONObject().put("ok", false).put("unreachable", true) }
    if (r.optBoolean("ok")) LinkConfig.setPeerVersion(pid, r.optInt("v", 0), r.optString("ver", ""))
    return JSONObject().put("ok", r.optBoolean("ok")).put("unreachable", r.optBoolean("unreachable")).put("ms", System.currentTimeMillis() - t0).put("v", r.optInt("v", 0)).put("ver", r.optString("ver", "")).put("free", r.optLong("free", -1L)).put("error", r.optString("error", ""))
  }

  /** Look at the paired phones' versions right now (a phone just connected, the app opened, or the network changed). */
  fun checkSoon() { if (System.currentTimeMillis() - lastCheck > 20000L) { lastCheck = 0L; nudge() } }

  private val offerLock = Object()
  @Volatile private var lastCheck = 0L

  /** Asks each paired phone which Diablo it runs. If this one is newer, its own APK goes on the send list (once per version) so the other phone can update. */
  private fun checkVersions(c: Context) {
    val now = System.currentTimeMillis()
    if (now - lastCheck < 90000L) return
    lastCheck = now
    val mine = Version.code(c)
    val prefs = c.getSharedPreferences("diablo-update", Context.MODE_PRIVATE)
    for (pid in LinkConfig.peerIds()) {
      if (LinkConfig.secretFor(pid) == null) continue
      val hello = try { call(c, pid, JSONObject().put("op", "hello").put("chk", 1), "") } catch (e: Exception) { continue }
      noteKeyProblem(c, pid, !hello.optBoolean("ok") && hello.optBoolean("hungup"))
      if (!hello.optBoolean("ok")) continue
      val v = hello.optInt("v", 0)
      LinkConfig.setPeerVersion(pid, v, hello.optString("ver", ""))
      if (v >= 3600) pullAsync(c, pid)
      if (mine <= 0 || v >= mine || prefs.getInt("offered_$pid", 0) >= mine) continue
      val apk = File(c.applicationInfo.sourceDir)
      if (!apk.isFile) continue
      val ver = Version.name(c).ifBlank { mine.toString() }
      val name = "Diablo-$ver.apk"
      synchronized(offerLock) {
        prefs.edit().putInt("offered_$pid", mine).apply()
        addFile(c, pid, apk.absolutePath, name, apk.length(), "", 0L, ("d" + LinkConfig.randomHex(15)))
      }
    }
  }

  private fun attempt(c: Context, e: JSONObject): JSONObject {
    val pid = e.optString("pid")
    if (e.optString("kind") == "item") {
      return call(c, pid, JSONObject().put("op", "item").put("kind", e.optString("ikind", "text")).put("title", e.optString("title")).put("text", e.optString("text")), "")
    }
    val uri = resolvePath(e.optString("uri"))
    val name = e.optString("name", "file")
    val rel = e.optString("rel")
    var size = e.optLong("size")
    var tid = e.optString("tid")
    var seenLen = -1L
    var seenMt = 0L
    if (uri.startsWith("/")) {
      val f = File(uri)
      LinkPaths.problem(uri)?.let { return JSONObject().put("ok", false).put("error", "$it (${name})") }
      seenLen = f.length(); seenMt = f.lastModified()
      // A file that changed since it was queued must start over, or the other phone could stitch two versions together.
      if (f.length() != size || (!e.optBoolean("owned") && e.optLong("mt") > 0 && f.lastModified() != e.optLong("mt"))) { size = f.length(); tid = "" }
    }
    // A big file: ask the other phone how much room it has before starting, so it is not left half done.
    if (size >= 1L * 1024 * 1024) {
      val hi = call(c, pid, JSONObject().put("op", "hello").put("chk", 1), "")
      if (!hi.optBoolean("ok") && hi.optBoolean("unreachable")) return hi
      val free = hi.optLong("free", -1L)
      if (hi.optBoolean("ok") && free >= 0 && free < size + 50L * 1024 * 1024) {
        return JSONObject().put("ok", false).put("error", "${LinkConfig.peerName(pid)} only has ${Fmt.size(free)} free and this needs ${Fmt.size(size)}. Free some space there, then tap Try now.")
      }
    }
    var from = 0L
    if (tid.isNotBlank()) {
      val h = call(c, pid, JSONObject().put("op", "have").put("tid", tid).put("name", name).put("rel", rel), "")
      if (!h.optBoolean("ok") && h.optBoolean("unreachable")) return h
      from = if (h.optBoolean("ok")) h.optLong("have") else 0L
      if (from >= size) from = 0L
    }
    val header = JSONObject().put("op", "put").put("name", name).put("size", size)
    if (rel.isNotBlank()) header.put("rel", rel)
    if (tid.isNotBlank()) header.put("tid", tid).put("from", from)
    Xfer.begin(if (rel.isBlank()) name else "$rel/$name", size, "send", LinkConfig.peerName(pid))
    try {
      val r = call(c, pid, header, uri)
      if (!r.optBoolean("ok") && r.optBoolean("unreachable") && size > 0 && Xfer.done.get() > 0) {
        val pct = (Xfer.done.get() * 100 / size).coerceIn(0, 99)
        r.put("detail", "dropped at $pct%, will carry on from there")
      }
      // A file that was still changing while it went (a download, a recording) may have arrived cut short or mixed: send it again from the start.
      if (r.optBoolean("ok") && seenLen >= 0) {
        val f = File(uri)
        if (f.length() != seenLen || (!e.optBoolean("owned") && f.lastModified() != seenMt)) {
          update(c, e.optString("id")) { it.put("tid", "").put("size", f.length()).put("mt", f.lastModified()) }
          return JSONObject().put("ok", false).put("soft", true).put("mine", true).put("error", "$name changed while it was being sent, so it will be sent again.")
        }
      }
      return r
    } finally { Xfer.finish() }
  }
}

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
  private const val KEEP_MS = 30L * 24 * 3600 * 1000
  private val wake = Object()
  @Volatile private var nudged = false
  @Volatile private var running = false
  private var app: Context? = null
  private val peerNext = HashMap<String, Long>()

  private fun file(ctx: Context) = File(ctx.filesDir, "link-queue.json")
  fun outbox(ctx: Context) = File(ctx.filesDir, "link-outbox").also { it.mkdirs() }

  @Synchronized private fun load(ctx: Context): JSONArray = try { JSONArray(file(ctx).readText()) } catch (e: Exception) { JSONArray() }
  @Synchronized private fun save(ctx: Context, a: JSONArray) { try { file(ctx).writeText(a.toString()) } catch (e: Exception) {} }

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
      if (id.isBlank() || o.optString("id") == id) update(ctx, o.optString("id")) { it.put("state", "waiting").put("error", "") }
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
      val path = if (uri.startsWith("file://")) (android.net.Uri.parse(uri).path ?: uri) else uri
      e.put("uri", path).put("size", if (File(path).isFile) File(path).length() else size)
    }
    add(ctx, e)
    return JSONObject().put("ok", true).put("id", e.optString("id"))
  }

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
      try { process() } catch (e: Exception) {}
      synchronized(wake) {
        if (!nudged) try { wake.wait(15000) } catch (e: InterruptedException) {}
        nudged = false
      }
    }
  }

  private fun process() {
    val c = app ?: return
    val now = System.currentTimeMillis()
    val a = load(c)
    val blocked = HashSet<String>()
    for (i in 0 until a.length()) {
      val e = a.getJSONObject(i)
      val id = e.optString("id")
      val pid = e.optString("pid")
      if (now - e.optLong("created") > KEEP_MS || LinkConfig.secretFor(pid) == null) { remove(c, id); continue }
      if (e.optString("state") == "failed" || pid in blocked) continue
      val until = synchronized(peerNext) { peerNext[pid] ?: 0L }
      if (now < until) { blocked.add(pid); continue }
      update(c, id) { it.put("state", "sending") }
      val r = try { attempt(c, e) } catch (x: Exception) { JSONObject().put("ok", false).put("error", x.message ?: "Could not send.").put("unreachable", true) }
      if (r.optBoolean("ok")) {
        LinkLog.add("sent", e.optString("title"), LinkConfig.peerName(pid))
        remove(c, id)
        if (now - e.optLong("created") > 60000) Arrivals.sentLater(c, LinkConfig.peerName(pid), e.optString("title"))
      } else if (r.optBoolean("unreachable")) {
        val tries = e.optInt("tries") + 1
        update(c, id) { it.put("state", "waiting").put("tries", tries).put("error", "Can't reach ${LinkConfig.peerName(pid).ifBlank { "the phone" }} on this network yet. Both phones need Diablo open and the same Wi-Fi or hotspot.") }
        synchronized(peerNext) { peerNext[pid] = System.currentTimeMillis() + minOf(60000L, 10000L shl minOf(tries, 3)) }
        blocked.add(pid)
      } else {
        val old = LinkConfig.peerVersion(pid) == 0
        val why = r.optString("error", "Could not send.")
        LinkLog.add("failed", e.optString("title"), LinkConfig.peerName(pid), why)
        update(c, id) { it.put("state", "failed").put("error", if (old) "${LinkConfig.peerName(pid)} runs an older Diablo and refused this. Update it, then tap Try now. ($why)" else why) }
      }
    }
  }

  private fun call(c: Context, pid: String, header: JSONObject, body: String): JSONObject {
    val secret = LinkConfig.secretFor(pid) ?: return JSONObject().put("ok", false).put("error", "This phone is no longer paired.")
    var r = LinkClient.exchange(c, secret, pid, LinkConfig.hostOf(pid), LinkConfig.portOf(pid), header, body, "")
    if (!r.optBoolean("ok") && r.optBoolean("unreachable")) {
      // Its address may have changed: look for it again, first by broadcast, then by trying every address on this network (hotspots often block broadcasts).
      for (round in 0..1) {
        val list = if (round == 0) LinkClient.discover() else LinkClient.scan()
        var found = false
        for (i in 0 until list.length()) {
          val d = list.getJSONObject(i)
          val hello = LinkClient.exchange(c, secret, pid, d.getString("host"), d.getInt("port"), JSONObject().put("op", "hello"), "", "")
          if (hello.optBoolean("ok")) {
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
    return r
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
      if (!hello.optBoolean("ok")) continue
      val v = hello.optInt("v", 0)
      LinkConfig.setPeerVersion(pid, v, hello.optString("ver", ""))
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
    val uri = e.optString("uri")
    val name = e.optString("name", "file")
    val rel = e.optString("rel")
    var size = e.optLong("size")
    var tid = e.optString("tid")
    if (uri.startsWith("/")) {
      val f = File(uri)
      if (!f.isFile) return JSONObject().put("ok", false).put("error", "The file is no longer on this phone.")
      // A file that changed since it was queued must start over, or the other phone could stitch two versions together.
      if (f.length() != size || (!e.optBoolean("owned") && e.optLong("mt") > 0 && f.lastModified() != e.optLong("mt"))) { size = f.length(); tid = "" }
    }
    // A big file: ask the other phone how much room it has before starting, so it is not left half done.
    if (size >= 20L * 1024 * 1024) {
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
    try { return call(c, pid, header, uri) } finally { Xfer.finish() }
  }
}

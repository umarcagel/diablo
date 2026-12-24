package expo.modules.diablolink

import android.content.Context
import android.net.wifi.WifiManager
import android.os.Environment
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import kotlin.concurrent.thread
import kotlin.math.abs

/** Listens for the user's own paired phones on the local network. Unknown phones, wrong keys and old copies of a request are dropped silently. */
object LinkServer {
  const val TCP_PORT = 8765
  const val UDP_PORT = 8766
  private const val ZERO = "0000000000000000"

  private var tcp: ServerSocket? = null
  private var udp: DatagramSocket? = null
  private var lock: WifiManager.MulticastLock? = null
  @Volatile private var running = false
  @Volatile var port = 0
  @Volatile var pairingSecret: ByteArray? = null
  @Volatile var pairingUntil = 0L
  @Volatile private var pairFails = 0
  private val seen = LinkedHashMap<String, Long>()

  fun isRunning() = running

  fun codeSecret(code: String): ByteArray = MessageDigest.getInstance("SHA-256").digest(("diablo-pair-v1:" + code.uppercase().filter { it.isLetterOrDigit() }).toByteArray())

  @Synchronized fun start(ctx: Context) {
    if (running) return
    LinkConfig.init(ctx)
    running = true
    try {
      val wm = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      lock = wm.createMulticastLock("diablo-link").also { it.setReferenceCounted(false); it.acquire() }
    } catch (e: Exception) {}
    thread(name = "link-tcp") { tcpLoop(ctx.applicationContext) }
    thread(name = "link-udp") { udpLoop() }
  }

  @Synchronized fun stop() {
    running = false
    pairingSecret = null
    try { tcp?.close() } catch (e: Exception) {}
    try { udp?.close() } catch (e: Exception) {}
    try { lock?.release() } catch (e: Exception) {}
    tcp = null; udp = null; lock = null; port = 0
  }

  fun pairingActive() = pairingSecret != null && System.currentTimeMillis() < pairingUntil

  private fun tcpLoop(ctx: Context) {
    val s = try { ServerSocket(TCP_PORT) } catch (e: Exception) { try { ServerSocket(0) } catch (e2: Exception) { running = false; return } }
    tcp = s
    port = s.localPort
    while (running) {
      try {
        val c = s.accept()
        thread(name = "link-conn") { handle(ctx, c) }
      } catch (e: Exception) {
        if (!running) break
      }
    }
  }

  private fun udpLoop() {
    try {
      val s = DatagramSocket(null as java.net.SocketAddress?)
      s.reuseAddress = true
      s.bind(java.net.InetSocketAddress(UDP_PORT))
      s.broadcast = true
      udp = s
      val buf = ByteArray(256)
      while (running) {
        val p = DatagramPacket(buf, buf.size)
        s.receive(p)
        val msg = String(p.data, 0, p.length)
        if (msg.startsWith("DLQ")) {
          val name = LinkConfig.name().replace("|", " ")
          val reply = "DLR|$name|$port|${if (pairingActive()) 1 else 0}".toByteArray()
          s.send(DatagramPacket(reply, reply.size, p.address, p.port))
        }
      }
    } catch (e: Exception) {}
  }

  private fun readN(i: InputStream, n: Int): ByteArray {
    val b = ByteArray(n)
    var got = 0
    while (got < n) {
      val r = i.read(b, got, n - got)
      if (r < 0) throw java.io.EOFException()
      got += r
    }
    return b
  }
  private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

  /** Puts text another device copied onto this phone's clipboard. */
  private fun applyClip(ctx: Context, text: String) {
    if (text.isBlank()) return
    try {
      val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
      cm.setPrimaryClip(android.content.ClipData.newPlainText("Diablo", text))
    } catch (e: Exception) { /* the text still reaches the recent-copies list */ }
  }

  /** Quiet time: do not disturb on (alarms still ring) or off. Needs the one-time Do not disturb access. */
  private fun applyQuiet(ctx: Context, on: Boolean) {
    try {
      val nm = ctx.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
      if (nm.isNotificationPolicyAccessGranted) nm.setInterruptionFilter(if (on) android.app.NotificationManager.INTERRUPTION_FILTER_PRIORITY else android.app.NotificationManager.INTERRUPTION_FILTER_ALL)
    } catch (e: Exception) { /* no access: nothing changes */ }
  }

  private fun reply(w: FrameWriter, o: JSONObject) { w.write(o.toString().toByteArray()); w.end() }
  private fun fail(w: FrameWriter, why: String) = reply(w, JSONObject().put("ok", false).put("error", why))
  private fun drain(r: FrameReader) { while (r.read().isNotEmpty()) { } }
  /** Says why a request was refused, after reading the rest of it so the sender can read the answer. soft = worth trying again later. */
  private fun refuse(r: FrameReader, w: FrameWriter, why: String, soft: Boolean) {
    try { drain(r) } catch (e: Exception) {}
    reply(w, JSONObject().put("ok", false).put("error", why).put("soft", soft))
  }
  /** This phone's battery level (0 to 100), or -1 when it cannot be read. */
  private fun batteryPercent(ctx: Context): Int = try {
    (ctx.getSystemService(Context.BATTERY_SERVICE) as android.os.BatteryManager).getIntProperty(android.os.BatteryManager.BATTERY_PROPERTY_CAPACITY)
  } catch (e: Exception) { -1 }
  private fun isCharging(ctx: Context): Boolean = try {
    (ctx.getSystemService(Context.BATTERY_SERVICE) as android.os.BatteryManager).isCharging
  } catch (e: Exception) { false }

  const val SKEW_MS = 15L * 60 * 1000

  fun allowed(path: String): File? {
    return try {
      val f = File(path).canonicalFile
      for (root in LinkConfig.roots()) {
        val rf = File(root).canonicalFile
        if (f == rf || f.path.startsWith(rf.path + File.separator)) return f
      }
      null
    } catch (e: Exception) { null }
  }

  fun inboxDir(name: String = ""): File {
    val ext = name.substringAfterLast('.', "").lowercase()
    val base = if (!LinkConfig.sort()) Environment.DIRECTORY_DOWNLOADS else when {
      ext in Arrivals.IMAGES -> Environment.DIRECTORY_PICTURES
      ext in Arrivals.VIDEOS -> Environment.DIRECTORY_MOVIES
      ext in Arrivals.AUDIO -> Environment.DIRECTORY_MUSIC
      else -> Environment.DIRECTORY_DOWNLOADS
    }
    val d = File(Environment.getExternalStoragePublicDirectory(base), "Diablo Link")
    d.mkdirs()
    if (d.isDirectory && d.canWrite()) return d
    // This phone does not let Diablo write there (no all-files access): keep files in Diablo's own folder instead of failing.
    val own = LinkConfig.ctxApp?.getExternalFilesDir(null) ?: LinkConfig.ctxApp?.filesDir
    if (own != null) { val f = File(own, "Diablo Link"); f.mkdirs(); if (f.isDirectory) return f }
    return d
  }
  fun safeName(n: String): String {
    var s = n.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").trim().trimStart('.').trimEnd('.', ' ')
    // Very long names cannot be saved on a phone: shorten the name but keep the ending (.jpg, .apk).
    if (s.length > 120) { val dot = s.lastIndexOf('.'); val ext = if (dot > 0 && s.length - dot <= 12) s.substring(dot) else ""; s = s.substring(0, 120 - ext.length) + ext }
    // A phone limits a name to 255 bytes, and accented letters or emoji take several bytes each.
    while (s.toByteArray().size > 200 && s.length > 1) { val dot = s.lastIndexOf('.'); s = if (dot > 1 && s.length - dot <= 12) s.removeRange(dot - 1, dot) else s.dropLast(1) }
    // Never let a received file look like one of Diablo's own half-finished files.
    if (s.endsWith(".part", true) || s.endsWith(".tmp", true) || s.endsWith(".bak", true)) s += ".file"
    return s.ifBlank { "file" }
  }
  /** Where a received file goes (and its clean name). A file that belongs to a sent folder keeps its folders. */
  fun targetDir(h: JSONObject): Pair<File, String> {
    val clean = safeName(h.optString("name", "file"))
    val rel = h.optString("rel").split("/").filter { it.isNotBlank() && it != "." && it != ".." }.map { safeName(it) }.take(10)
    val dir = if (rel.isEmpty()) inboxDir(clean) else File(inboxDir("x.bin"), rel.joinToString("/")).also { it.mkdirs() }
    return Pair(dir, clean)
  }
  fun tidOf(h: JSONObject): String? = h.optString("tid").takeIf { Regex("^[0-9a-f]{8,32}$").matches(it) }
  fun partFile(dir: File, tid: String): File {
    val f = File(dir, ".dl-$tid.part")
    if (f.exists() && System.currentTimeMillis() - f.lastModified() > 3L * 24 * 3600 * 1000) f.delete()
    return f
  }
  fun uniqueFile(dir: File, name: String): File {
    var f = File(dir, name)
    if (!f.exists()) return f
    val dot = name.lastIndexOf('.')
    val base = if (dot > 0) name.substring(0, dot) else name
    val ext = if (dot > 0) name.substring(dot) else ""
    var i = 1
    while (f.exists()) { f = File(dir, "$base ($i)$ext"); i++ }
    return f
  }

  /** A finished file: tell the Gallery, show the notification, log it and hand it to the app. Never lets a failure here undo the save. */
  fun arrived(ctx: Context, dest: File, dir: File, from: String, written: Long) {
    try { Arrivals.scan(ctx, dest) } catch (e: Exception) { LinkLog.problem("adding ${dest.name} to Gallery", e) }
    try { Arrivals.notify(ctx, from, dest.name, dir) } catch (e: Exception) { LinkLog.problem("notification for ${dest.name}", e) }
    LinkLog.add("received", dest.name, from)
    Inbox.add(JSONObject().put("kind", "file").put("title", dest.name).put("path", dest.absolutePath).put("size", written).put("from", from))
  }

  private fun handle(ctx: Context, sock: Socket) {
    var isPair = false
    var wOut: FrameWriter? = null
    Locks.acquire(ctx)
    try {
      sock.soTimeout = 60000
      val ins = BufferedInputStream(sock.getInputStream(), 65536)
      val out = BufferedOutputStream(sock.getOutputStream(), 65536)
      val pid = hex(readN(ins, 8))
      val salt = readN(ins, 16)
      isPair = pid == ZERO
      val isRec = pid == LinkReconnect.REC_PID
      val secret = if (isRec) LinkReconnect.recSecret else if (isPair) (if (pairingActive()) pairingSecret else null) else LinkConfig.secretFor(pid)
      if (secret == null) return
      val key = LinkCrypto.key(secret, salt)
      val r = FrameReader(ins, key, 0)
      val w = FrameWriter(out, key, 1)
      wOut = w
      val h = JSONObject(String(r.read(), Charsets.UTF_8))
      val now = System.currentTimeMillis()
      val skew = now - h.optLong("ts")
      if (abs(skew) > SKEW_MS) {
        val mins = abs(skew) / 60000
        refuse(r, w, "The clocks of the two phones differ by $mins minutes. Set both to automatic date and time.", true)
        return
      }
      val sid = hex(salt)
      synchronized(seen) {
        val iter = seen.entries.iterator()
        while (iter.hasNext()) if (now - iter.next().value > 2 * SKEW_MS + 60000) iter.remove()
        if (seen.containsKey(sid)) return
        seen[sid] = now
      }
      if (isRec) { LinkReconnect.serve(ctx, h, sock.inetAddress?.hostAddress ?: "", r, w); return }
      val from = if (isPair) "" else LinkConfig.peerName(pid)
      if (!isPair) try { sock.inetAddress?.hostAddress?.let { LinkConfig.learnHost(pid, it) } } catch (e: Exception) {}
      when (h.optString("op")) {
        "addrs" -> { drain(r); reply(w, JSONObject().put("ok", true).put("addrs", LinkConfig.addrs())) }
        "hello" -> { drain(r); reply(w, JSONObject().put("ok", true).put("name", LinkConfig.name()).put("v", Version.code(ctx)).put("ver", Version.name(ctx)).put("free", try { android.os.Environment.getExternalStorageDirectory().usableSpace } catch (e: Exception) { -1L }).put("bat", batteryPercent(ctx)).put("chg", isCharging(ctx))); if (h.optInt("chk") == 0) LinkQueue.checkSoon() }
        "pair" -> {
          drain(r)
          if (!isPair) { fail(w, "Not in pairing mode."); return }
          val newPid = LinkConfig.randomHex(8)
          val sec = ByteArray(32).also { java.security.SecureRandom().nextBytes(it) }
          val name = h.optString("name", "Phone").take(40).ifBlank { "Phone" }
          LinkConfig.addPeer(newPid, sec, name)
          pairingSecret = null
          Inbox.add(JSONObject().put("kind", "paired").put("title", name).put("pid", newPid))
          reply(w, JSONObject().put("ok", true).put("name", LinkConfig.name()).put("pid", newPid).put("secret", android.util.Base64.encodeToString(sec, android.util.Base64.NO_WRAP)))
        }
        "item" -> {
          drain(r)
          val kind = h.optString("kind", "text").take(12)
          // A copied text or a quiet-time signal is acted on at once and quietly: no pop-up, no inbox clutter.
          val silent = kind == "clip" || kind == "quiet" || kind == "brain"
          if (!silent) Arrivals.notify(ctx, from, h.optString("title").take(60).ifBlank { "A " + h.optString("kind", "text") }, null)
          val item = JSONObject().put("kind", kind).put("title", h.optString("title").take(200)).put("text", h.optString("text").take(200000)).put("from", from)
          if (silent) item.put("auto", true)
          if (kind == "clip") applyClip(ctx, h.optString("text").take(5000))
          if (kind == "quiet") applyQuiet(ctx, h.optString("text") == "on")
          Inbox.add(item)
          reply(w, JSONObject().put("ok", true))
        }
        "ring" -> {
          drain(r)
          Inbox.add(JSONObject().put("kind", "ring").put("from", from))
          Ringer.start(ctx)
          reply(w, JSONObject().put("ok", true))
        }
        "have" -> {
          drain(r)
          val (dir, _) = targetDir(h)
          val tid = tidOf(h)
          val p = if (tid == null) null else partFile(dir, tid)
          reply(w, JSONObject().put("ok", true).put("have", if (p != null && p.exists()) p.length() else 0L))
        }
        "pending" -> {
          drain(r)
          reply(w, JSONObject().put("ok", true).put("items", LinkQueue.pendingFor(ctx, pid)))
        }
        "pull" -> {
          drain(r)
          val e = LinkQueue.entry(ctx, h.optString("id"), pid)
          if (e == null) { fail(w, "That item is no longer waiting."); return }
          if (e.optString("kind") == "item") {
            val bytes = e.optString("text").toByteArray()
            w.write(JSONObject().put("ok", true).put("item", true).put("kind", e.optString("ikind", "text")).put("title", e.optString("title")).put("size", bytes.size).put("from", 0).toString().toByteArray())
            var off = 0
            while (off < bytes.size) { val n = minOf(LinkCrypto.FRAME, bytes.size - off); w.write(bytes, off, n); off += n }
            w.end()
            return
          }
          val f = File(LinkPaths.resolve(e.optString("uri")))
          if (!f.isFile) { fail(w, "The file is no longer on that phone."); return }
          val want = h.optLong("from", 0)
          val start = if (want > 0 && want < f.length() && h.optLong("xs") == f.length() && h.optLong("xm") == f.lastModified()) want else 0L
          LinkQueue.markPull(ctx, e.optString("id"))
          w.write(JSONObject().put("ok", true).put("size", f.length()).put("mt", f.lastModified()).put("from", start).put("name", f.name).toString().toByteArray())
          Xfer.begin(e.optString("title", f.name), f.length(), "send", from)
          try {
            FileInputStream(f).use { fi ->
              var left = start
              while (left > 0) { val sk = fi.skip(left); if (sk <= 0) break; left -= sk }
              w.stream(fi) { n -> Xfer.add(n) }
            }
          } finally { Xfer.finish() }
          w.end()
        }
        "done" -> {
          drain(r)
          LinkQueue.complete(ctx, h.optString("id"), pid)
          reply(w, JSONObject().put("ok", true))
        }
        "put" -> {
          val (dir, clean) = targetDir(h)
          val dest = uniqueFile(dir, clean)
          val tid = tidOf(h)
          // With a transfer id the half-received file is kept, so a dropped connection carries on from where it stopped.
          val part = if (tid != null) partFile(dir, tid) else File(dir, dest.name + ".part")
          val declared = h.optLong("size", 0)
          val resumeAt = h.optLong("from", 0)
          val append = tid != null && resumeAt > 0 && part.exists() && part.length() == resumeAt
          if (declared > 0) {
            val free = try { dir.usableSpace } catch (e: Exception) { Long.MAX_VALUE }
            if (free < declared - (if (append) resumeAt else 0L) + 10L * 1024 * 1024) { refuse(r, w, "${LinkConfig.name()} has only ${Fmt.size(free)} free. Free some space there.", true); return }
          }
          val fo = try { FileOutputStream(part, append) } catch (e: Exception) { null }
          if (fo == null) { refuse(r, w, "${LinkConfig.name()} cannot save files in its Diablo Link folder. Open Diablo there, allow file access, then try again.", true); return }
          Xfer.begin(dest.name, declared, "receive", from)
          var written = if (append) resumeAt else 0L
          if (append) Xfer.add(resumeAt.toInt().coerceAtLeast(0))
          var ioErr: String? = null
          try {
            // Keep reading even if writing fails, so the sender can still get the reason.
            r.stream(object : java.io.OutputStream() {
              override fun write(b: Int) { write(byteArrayOf(b.toByte()), 0, 1) }
              override fun write(b: ByteArray, off: Int, len: Int) { if (ioErr == null) try { fo.write(b, off, len) } catch (e: java.io.IOException) { ioErr = e.message ?: "write failed" } }
            }) { n -> written += n; Xfer.add(n) }
          } finally { Xfer.finish(); try { fo.close() } catch (e: Exception) {} }
          if (ioErr != null) { reply(w, JSONObject().put("ok", false).put("soft", true).put("error", "${LinkConfig.name()} could not write the file (${ioErr}). It may be out of space.")); return }
          if (declared > 0 && written != declared) { if (tid == null) part.delete(); reply(w, JSONObject().put("ok", false).put("soft", true).put("error", "The file did not arrive completely.")); return }
          if (!part.renameTo(dest)) { part.delete(); reply(w, JSONObject().put("ok", false).put("soft", true).put("error", "${LinkConfig.name()} could not save the finished file.")); return }
          arrived(ctx, dest, dir, from, written)
          reply(w, JSONObject().put("ok", true).put("path", dest.absolutePath))
        }
        "list" -> {
          drain(r)
          val p = h.optString("path")
          val arr = JSONArray()
          if (p.isBlank()) {
            for (root in LinkConfig.roots()) {
              val f = File(root)
              if (f.isDirectory) arr.put(JSONObject().put("n", f.name).put("d", true).put("s", 0).put("p", f.absolutePath))
            }
            reply(w, JSONObject().put("ok", true).put("path", "").put("entries", arr))
          } else {
            val dir = allowed(p)
            if (dir == null || !dir.isDirectory) { fail(w, "That folder is not shared."); return }
            val kids = (dir.listFiles() ?: emptyArray()).filter { !it.name.startsWith(".") }.sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() }))
            // One reply must fit in one frame (64 KB), so a big folder is sent in pages. "next" is where the next page starts, -1 at the end.
            var i = h.optInt("off", 0).coerceIn(0, kids.size)
            var bytes = 0
            while (i < kids.size) {
              val k = kids[i]
              val o = JSONObject().put("n", k.name).put("d", k.isDirectory).put("s", if (k.isFile) k.length() else 0).put("p", k.absolutePath)
              val len = o.toString().toByteArray().size + 2
              if (bytes + len > 40000 && arr.length() > 0) break
              arr.put(o); bytes += len; i++
            }
            reply(w, JSONObject().put("ok", true).put("path", dir.absolutePath).put("entries", arr).put("next", if (i < kids.size) i else -1).put("total", kids.size))
          }
        }
        "get" -> {
          drain(r)
          val f = allowed(h.optString("path"))
          if (f == null || !f.isFile) { fail(w, "That file is not shared."); return }
          val want = h.optLong("from", 0)
          val from = if (want > 0 && want < f.length() && h.optLong("xs") == f.length() && h.optLong("xm") == f.lastModified()) want else 0L
          w.write(JSONObject().put("ok", true).put("size", f.length()).put("mt", f.lastModified()).put("from", from).put("name", f.name).toString().toByteArray())
          Xfer.begin(f.name, f.length(), "send", LinkConfig.peerName(pid))
          try {
            FileInputStream(f).use { fi ->
              var left = from
              while (left > 0) { val s = fi.skip(left); if (s <= 0) break; left -= s }
              w.stream(fi) { n -> Xfer.add(n) }
            }
          } finally { Xfer.finish() }
          w.end()
        }
        "thumb" -> {
          // A small picture (JPEG) of an image or video, so the computer can show a grid without downloading the files.
          drain(r)
          val f = allowed(h.optString("path"))
          if (f == null || !f.isFile) { fail(w, "That file is not shared."); return }
          val bytes = Thumbs.make(f, h.optInt("px", 192).coerceIn(64, 320))
          if (bytes == null) { fail(w, "No preview for this file."); return }
          w.write(JSONObject().put("ok", true).put("size", bytes.size).toString().toByteArray())
          var o = 0
          while (o < bytes.size) { val n = minOf(LinkCrypto.FRAME, bytes.size - o); w.write(bytes, o, n); o += n }
          w.end()
        }
        "range" -> {
          // Part of a file (from, len) so the computer can play a video or song while it arrives, and jump around in it.
          drain(r)
          val f = allowed(h.optString("path"))
          if (f == null || !f.isFile) { fail(w, "That file is not shared."); return }
          val from = h.optLong("from", 0).coerceIn(0, f.length())
          var left = minOf(h.optLong("len", f.length() - from), f.length() - from).coerceAtLeast(0)
          w.write(JSONObject().put("ok", true).put("size", f.length()).put("mt", f.lastModified()).put("from", from).put("len", left).toString().toByteArray())
          FileInputStream(f).use { fi ->
            var skip = from
            while (skip > 0) { val s = fi.skip(skip); if (s <= 0) break; skip -= s }
            val buf = ByteArray(LinkCrypto.FRAME)
            var sent = 0L
            while (left > 0) { val n = fi.read(buf, 0, minOf(buf.size.toLong(), left).toInt()); if (n <= 0) break; w.write(buf, 0, n); left -= n; sent += n }
            NativeLog.range(ctx, f.name, "the PC", sent)
          }
          w.end()
        }
        "keyreq" -> {
          drain(r)
          // A computer asks for the AI keys. Nothing moves until the person taps Allow in Diablo (see pullInbox).
          Inbox.add(JSONObject().put("kind", "keyrequest").put("pid", pid).put("title", from).put("from", from))
          reply(w, JSONObject().put("ok", true))
        }
        "command" -> {
          drain(r)
          val snap = try { JSONObject(File(ctx.filesDir, "pc-snapshot.json").readText()) } catch (e: Exception) { JSONObject() }
          if (!snap.optBoolean("cmds")) { fail(w, "Commands from computers are switched off on the phone."); return }
          val what = h.optString("cmd").take(12)
          if (what != "say" && what != "openapp") { fail(w, "Unknown command."); return }
          Inbox.add(JSONObject().put("kind", "command").put("auto", true).put("cmd", what).put("text", h.optString("text").take(500)).put("from", from))
          reply(w, JSONObject().put("ok", true))
        }
        "speed" -> {
          // A speed test for the computer: send it N MB of throw-away data (down), or take N MB from it and throw that away (up).
          drain(r)
          val mb = h.optInt("mb", 16).coerceIn(1, 64)
          if (h.optBoolean("up")) { reply(w, JSONObject().put("ok", true)) }
          else {
            var left = mb * 1048576L
            w.write(JSONObject().put("ok", true).put("size", left).toString().toByteArray())
            val chunk = ByteArray(LinkCrypto.FRAME)
            while (left > 0) { val n = minOf(chunk.size.toLong(), left).toInt(); w.write(chunk, 0, n); left -= n }
            w.end()
          }
        }
        "snap" -> {
          drain(r)
          // The notes, tasks and alarms Diablo last wrote for computers (written by the app; see syncPcSnapshot).
          // One reply must fit one frame, so notes come in pages (noff = where to start, next = where the next page starts, -1 = done).
          val snap = try { JSONObject(File(ctx.filesDir, "pc-snapshot.json").readText()) } catch (e: Exception) { JSONObject() }
          val noff = h.optInt("noff", 0).coerceAtLeast(0)
          val out = JSONObject().put("ok", true).put("at", snap.optLong("at")).put("off", snap.optBoolean("off"))
          var used = 200
          if (noff == 0) {
            val tasks = snap.optJSONArray("tasks") ?: JSONArray()
            val keep = JSONArray()
            for (k in 0 until tasks.length()) { val sz = tasks.get(k).toString().toByteArray().size + 1; if (used + sz > 24000) break; keep.put(tasks.get(k)); used += sz }
            out.put("tasks", keep)
            val al = snap.optJSONArray("alarms") ?: JSONArray()
            val keepA = JSONArray()
            for (k in 0 until al.length()) { val sz = al.get(k).toString().toByteArray().size + 1; if (used + sz > 30000) break; keepA.put(al.get(k)); used += sz }
            out.put("alarms", keepA)
            val g = snap.optJSONObject("guard")
            if (g != null && g.toString().toByteArray().size < 12000) { out.put("guard", g); used += g.toString().toByteArray().size } else out.put("guard", JSONObject.NULL)
          }
          val notes = snap.optJSONArray("notes") ?: JSONArray()
          val page = JSONArray()
          var k = noff
          while (k < notes.length()) {
            val sz = notes.get(k).toString().toByteArray().size + 1
            if (page.length() > 0 && used + sz > 52000) break
            if (page.length() == 0 && used + sz > 62000) { k++; continue } // a single giant note is skipped rather than breaking the reply
            page.put(notes.get(k)); used += sz; k++
          }
          out.put("notes", page).put("next", if (k < notes.length()) k else -1).put("total", notes.length())
          reply(w, out)
        }
        "change" -> {
          drain(r)
          val snap = try { JSONObject(File(ctx.filesDir, "pc-snapshot.json").readText()) } catch (e: Exception) { JSONObject() }
          val kind = h.optString("kind").take(12)
          if (snap.optBoolean("off")) { fail(w, "Sharing notes, tasks and alarms with computers is switched off on the phone."); return }
          if (kind !in setOf("note", "task", "noteedit", "taskdone", "alarm", "alarmdel")) { fail(w, "Unknown change."); return }
          val o = JSONObject().put("kind", kind).put("auto", true).put("from", from)
            .put("title", h.optString("title").take(300)).put("text", h.optString("text").take(200000))
          if (h.has("id")) o.put("id", h.optString("id").take(80))
          if (h.has("due")) o.put("due", h.optString("due").take(40))
          if (h.has("base")) o.put("base", h.optLong("base"))
          if (h.has("time")) o.put("time", h.optString("time").take(8))
          if (h.has("repeat")) o.put("repeat", h.optString("repeat").take(12))
          Inbox.add(o)
          reply(w, JSONObject().put("ok", true))
        }
        else -> { drain(r); fail(w, "Unknown request.") }
      }
    } catch (e: javax.crypto.AEADBadTagException) {
      if (isPair && ++pairFails >= 5) { pairingSecret = null; pairFails = 0 }
    } catch (e: Exception) {
      try { wOut?.let { reply(it, JSONObject().put("ok", false).put("error", "${LinkConfig.name()} had a problem: ${e.javaClass.simpleName}${e.message?.let { ": " + it.take(80) } ?: ""}").put("soft", true)) } } catch (x: Exception) {}
    } finally {
      try { sock.close() } catch (e: Exception) {}
      Locks.release()
    }
  }
}

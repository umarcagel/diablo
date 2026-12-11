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

  private fun reply(w: FrameWriter, o: JSONObject) { w.write(o.toString().toByteArray()); w.end() }
  private fun fail(w: FrameWriter, why: String) = reply(w, JSONObject().put("ok", false).put("error", why))
  private fun drain(r: FrameReader) { while (r.read().isNotEmpty()) { } }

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
    return d
  }
  fun safeName(n: String): String {
    val s = n.replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").trim().trimStart('.').take(120)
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

  private fun handle(ctx: Context, sock: Socket) {
    var isPair = false
    Locks.acquire(ctx)
    try {
      sock.soTimeout = 30000
      val ins = BufferedInputStream(sock.getInputStream(), 65536)
      val out = BufferedOutputStream(sock.getOutputStream(), 65536)
      val pid = hex(readN(ins, 8))
      val salt = readN(ins, 16)
      isPair = pid == ZERO
      val secret = if (isPair) (if (pairingActive()) pairingSecret else null) else LinkConfig.secretFor(pid)
      if (secret == null) return
      val key = LinkCrypto.key(secret, salt)
      val r = FrameReader(ins, key, 0)
      val w = FrameWriter(out, key, 1)
      val h = JSONObject(String(r.read(), Charsets.UTF_8))
      val now = System.currentTimeMillis()
      if (abs(now - h.optLong("ts")) > 120000) return
      val sid = hex(salt)
      synchronized(seen) {
        val iter = seen.entries.iterator()
        while (iter.hasNext()) if (now - iter.next().value > 300000) iter.remove()
        if (seen.containsKey(sid)) return
        seen[sid] = now
      }
      val from = if (isPair) "" else LinkConfig.peerName(pid)
      when (h.optString("op")) {
        "hello" -> { drain(r); reply(w, JSONObject().put("ok", true).put("name", LinkConfig.name()).put("v", Version.code(ctx)).put("ver", Version.name(ctx)).put("free", try { android.os.Environment.getExternalStorageDirectory().usableSpace } catch (e: Exception) { -1L })); if (h.optInt("chk") == 0) LinkQueue.checkSoon() }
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
          Arrivals.notify(ctx, from, h.optString("title").take(60).ifBlank { "A " + h.optString("kind", "text") }, null)
          Inbox.add(JSONObject().put("kind", h.optString("kind", "text").take(12)).put("title", h.optString("title").take(200)).put("text", h.optString("text").take(200000)).put("from", from))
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
        "put" -> {
          val (dir, clean) = targetDir(h)
          val dest = uniqueFile(dir, clean)
          val tid = tidOf(h)
          // With a transfer id the half-received file is kept, so a dropped connection carries on from where it stopped.
          val part = if (tid != null) partFile(dir, tid) else File(dir, dest.name + ".part")
          val declared = h.optLong("size", 0)
          val resumeAt = h.optLong("from", 0)
          val append = tid != null && resumeAt > 0 && part.exists() && part.length() == resumeAt
          Xfer.begin(dest.name, declared, "receive", from)
          var written = if (append) resumeAt else 0L
          if (append) Xfer.add(resumeAt.toInt().coerceAtLeast(0))
          try {
            FileOutputStream(part, append).use { fo -> r.stream(fo) { n -> written += n; Xfer.add(n) } }
          } finally { Xfer.finish() }
          if (declared > 0 && written != declared) { if (tid == null) part.delete(); fail(w, "The file did not arrive completely."); return }
          if (!part.renameTo(dest)) { part.delete(); fail(w, "Could not save the file."); return }
          Arrivals.scan(ctx, dest)
          Arrivals.notify(ctx, from, dest.name, dir)
          LinkLog.add("received", dest.name, from)
          Inbox.add(JSONObject().put("kind", "file").put("title", dest.name).put("path", dest.absolutePath).put("size", written).put("from", from))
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
            val kids = (dir.listFiles() ?: emptyArray()).filter { !it.name.startsWith(".") }.sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() })).take(1000)
            for (k in kids) arr.put(JSONObject().put("n", k.name).put("d", k.isDirectory).put("s", if (k.isFile) k.length() else 0).put("p", k.absolutePath))
            reply(w, JSONObject().put("ok", true).put("path", dir.absolutePath).put("entries", arr))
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
        else -> { drain(r); fail(w, "Unknown request.") }
      }
    } catch (e: javax.crypto.AEADBadTagException) {
      if (isPair && ++pairFails >= 5) { pairingSecret = null; pairFails = 0 }
    } catch (e: Exception) {
    } finally {
      try { sock.close() } catch (e: Exception) {}
      Locks.release()
    }
  }
}

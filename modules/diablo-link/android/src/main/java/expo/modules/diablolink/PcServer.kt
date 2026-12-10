package expo.modules.diablolink

import android.content.Context
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import kotlin.concurrent.thread

/**
 * A tiny web page served by the phone for the user's own PC. The PC pairs once with a PIN shown on the phone;
 * after that its browser carries a long random key in a cookie and just works. Everything stays on the local network.
 */
object PcServer {
  const val PORT = 8780
  @Volatile var port = 0
  @Volatile var pin: String? = null
  @Volatile var pinUntil = 0L
  @Volatile private var fails = 0
  @Volatile private var running = false
  private var sock: ServerSocket? = null

  /** QR sign-ins waiting for the phone to scan them: token -> when it was made, the browser's description, and (once scanned) the key to hand over. */
  private class Pending(val created: Long, val label: String, @Volatile var cookie: String? = null)
  private val pending = HashMap<String, Pending>()

  private fun labelFor(ua: String?): String {
    val u = ua ?: ""
    val os = when { u.contains("Windows") -> "Windows"; u.contains("Android") -> "Android"; u.contains("iPhone") || u.contains("iPad") -> "iPhone"; u.contains("Mac OS") -> "Mac"; u.contains("Linux") -> "Linux"; else -> "" }
    val br = when { u.contains("Edg/") -> "Edge"; u.contains("OPR/") -> "Opera"; u.contains("Firefox") -> "Firefox"; u.contains("Chrome") -> "Chrome"; u.contains("Safari") -> "Safari"; else -> "browser" }
    return if (os.isEmpty()) "PC ($br)" else "$os PC ($br)"
  }

  /** The phone scanned a QR code shown by a PC page. Returns the PC's name, or null if the code is unknown or too old. */
  fun approve(token: String): String? {
    val p: Pending
    synchronized(pending) {
      val now = System.currentTimeMillis()
      pending.entries.removeAll { now - it.value.created > 180000 }
      p = pending[token] ?: return null
      if (p.cookie != null) return null
    }
    val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
    val key = bytes.joinToString("") { "%02x".format(it) }
    LinkConfig.addPc(p.label, sha(key))
    p.cookie = key
    Inbox.add(JSONObject().put("kind", "paired").put("title", p.label))
    return p.label
  }

  fun pairingActive() = pin != null && System.currentTimeMillis() < pinUntil

  @Synchronized fun start(ctx: Context) {
    if (running) return
    running = true
    val app = ctx.applicationContext
    thread(name = "pc-http") {
      val s = try { ServerSocket(PORT) } catch (e: Exception) { try { ServerSocket(0) } catch (e2: Exception) { running = false; return@thread } }
      sock = s
      port = s.localPort
      while (running) {
        try {
          val c = s.accept()
          thread(name = "pc-conn") { handle(app, c) }
        } catch (e: Exception) { if (!running) break }
      }
    }
  }

  @Synchronized fun stop() {
    running = false
    pin = null
    try { sock?.close() } catch (e: Exception) {}
    sock = null; port = 0
  }

  fun newPin(): String {
    val r = SecureRandom()
    val p = (0 until 6).map { r.nextInt(10) }.joinToString("")
    pin = p; pinUntil = System.currentTimeMillis() + 180000; fails = 0
    return p
  }

  private fun sha(s: String): String = MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

  private class Req(val method: String, val path: String, val query: Map<String, String>, val headers: Map<String, String>, val ins: InputStream) {
    val length: Long get() = headers["content-length"]?.toLongOrNull() ?: 0L
    fun body(max: Int): String {
      val n = length
      if (n > max) throw IllegalArgumentException("too big")
      val b = ByteArray(n.toInt()); var got = 0
      while (got < b.size) { val r = ins.read(b, got, b.size - got); if (r < 0) break; got += r }
      return String(b, 0, got, Charsets.UTF_8)
    }
  }

  private fun readHead(ins: InputStream): String? {
    val bo = ByteArrayOutputStream()
    var last4 = 0
    while (bo.size() < 16384) {
      val c = ins.read()
      if (c < 0) return null
      bo.write(c)
      last4 = (last4 shl 8) or c
      if (last4 == 0x0d0a0d0a) return bo.toString("ISO-8859-1")
    }
    return null
  }

  private fun parseQuery(q: String): Map<String, String> {
    val m = HashMap<String, String>()
    if (q.isEmpty()) return m
    for (kv in q.split("&")) {
      val i = kv.indexOf('=')
      try { if (i < 0) m[URLDecoder.decode(kv, "UTF-8")] = "" else m[URLDecoder.decode(kv.substring(0, i), "UTF-8")] = URLDecoder.decode(kv.substring(i + 1), "UTF-8") } catch (e: Exception) {}
    }
    return m
  }

  private fun send(out: OutputStream, code: Int, type: String, body: ByteArray, extra: String = "") {
    val msg = when (code) { 200 -> "OK"; 400 -> "Bad Request"; 401 -> "Unauthorized"; 403 -> "Forbidden"; 404 -> "Not Found"; 413 -> "Too Large"; else -> "Error" }
    val head = "HTTP/1.1 $code $msg\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n$extra\r\n"
    out.write(head.toByteArray(Charsets.ISO_8859_1)); out.write(body); out.flush()
  }
  private fun json(out: OutputStream, o: JSONObject, code: Int = 200, extra: String = "") = send(out, code, "application/json; charset=utf-8", o.toString().toByteArray(), extra)
  private fun err(out: OutputStream, code: Int, why: String) = json(out, JSONObject().put("ok", false).put("error", why), code)

  private fun hostOk(h: String?): Boolean {
    if (h == null) return false
    val host = h.substringBefore(":").lowercase()
    return host == "localhost" || Regex("^\\d{1,3}(\\.\\d{1,3}){3}$").matches(host)
  }

  private fun cookieOf(h: String?): String? {
    if (h == null) return null
    for (p in h.split(";")) { val t = p.trim(); if (t.startsWith("dl=")) return t.substring(3) }
    return null
  }

  private fun streamFile(out: OutputStream, f: File, name: String) = streamIn(out, FileInputStream(f), f.length(), name)

  private fun streamIn(out: OutputStream, ins: InputStream, size: Long, name: String) {
    val enc = URLEncoder.encode(name, "UTF-8").replace("+", "%20")
    val head = "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\n" + (if (size >= 0) "Content-Length: $size\r\n" else "") +
      "Content-Disposition: attachment; filename*=UTF-8''$enc\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
    out.write(head.toByteArray(Charsets.ISO_8859_1))
    ins.use { i ->
      val buf = ByteArray(65536)
      while (true) { val n = i.read(buf); if (n < 0) break; out.write(buf, 0, n); Xfer.add(n) }
    }
    out.flush()
  }

  private fun handle(ctx: Context, s: Socket) {
    Locks.acquire(ctx)
    try {
      s.soTimeout = 60000
      val ins = BufferedInputStream(s.getInputStream(), 65536)
      val out = s.getOutputStream()
      val head = readHead(ins) ?: return
      val lines = head.split("\r\n")
      val parts = lines[0].split(" ")
      if (parts.size < 2) return
      val headers = HashMap<String, String>()
      for (l in lines.drop(1)) { val i = l.indexOf(':'); if (i > 0) headers[l.substring(0, i).trim().lowercase()] = l.substring(i + 1).trim() }
      val target = parts[1]
      val path = target.substringBefore("?")
      val req = Req(parts[0].uppercase(), path, parseQuery(target.substringAfter("?", "")), headers, ins)

      if (!hostOk(headers["host"])) { err(out, 403, "Use the phone's address."); return }
      if (req.method == "GET" && path == "/") {
        val html = ctx.assets.open("pc.html").use { it.readBytes() }
        send(out, 200, "text/html; charset=utf-8", html, "Content-Security-Policy: default-src 'self'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'\r\n")
        return
      }
      if (req.method == "GET" && path == "/qr.js") {
        send(out, 200, "application/javascript; charset=utf-8", ctx.assets.open("qr.js").use { it.readBytes() })
        return
      }
      if (req.method == "GET" && path == "/api/qr-new") {
        val t = ByteArray(16).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
        synchronized(pending) {
          val now = System.currentTimeMillis()
          pending.entries.removeAll { now - it.value.created > 180000 }
          if (pending.size >= 10) { err(out, 403, "Too many waiting."); return }
          pending[t] = Pending(now, labelFor(headers["user-agent"]))
        }
        json(out, JSONObject().put("ok", true).put("t", t).put("seconds", 180))
        return
      }
      if (req.method == "GET" && path == "/api/qr-wait") {
        val t = req.query["t"] ?: ""
        val p = synchronized(pending) { pending[t] }
        if (p == null || System.currentTimeMillis() - p.created > 180000) { synchronized(pending) { pending.remove(t) }; json(out, JSONObject().put("ok", true).put("done", false).put("expired", true)); return }
        val key = p.cookie
        if (key == null) { json(out, JSONObject().put("ok", true).put("done", false)); return }
        synchronized(pending) { pending.remove(t) }
        json(out, JSONObject().put("ok", true).put("done", true), 200, "Set-Cookie: dl=$key; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict\r\n")
        return
      }
      if (req.method == "POST" && headers["x-diablo"] != "1") { err(out, 403, "Not allowed."); return }

      if (req.method == "POST" && path == "/api/pair") {
        if (!pairingActive()) { err(out, 403, "Pairing is not open on the phone."); return }
        val b = try { JSONObject(req.body(2000)) } catch (e: Exception) { err(out, 400, "Bad request."); return }
        if (b.optString("pin") != pin) {
          if (++fails >= 5) { pin = null }
          err(out, 403, "That code is not right."); return
        }
        pin = null
        val bytes = ByteArray(32).also { SecureRandom().nextBytes(it) }
        val token = bytes.joinToString("") { "%02x".format(it) }
        val name = b.optString("name", "PC").take(40).ifBlank { "PC" }
        LinkConfig.addPc(name, sha(token))
        Inbox.add(JSONObject().put("kind", "paired").put("title", name))
        json(out, JSONObject().put("ok", true), 200, "Set-Cookie: dl=$token; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict\r\n")
        return
      }

      val pc = cookieOf(headers["cookie"])?.let { LinkConfig.pcForHash(sha(it)) }
      if (pc == null) { err(out, 401, "Not paired."); return }

      when {
        req.method == "GET" && path == "/api/status" ->
          json(out, JSONObject().put("ok", true).put("phone", LinkConfig.name()).put("pc", pc))
        req.method == "GET" && path == "/api/list" -> {
          val p = req.query["path"] ?: ""
          val arr = JSONArray()
          if (p.isBlank()) {
            for (root in LinkConfig.roots()) { val f = File(root); if (f.isDirectory) arr.put(JSONObject().put("n", f.name).put("d", true).put("s", 0).put("p", f.absolutePath)) }
            json(out, JSONObject().put("ok", true).put("path", "").put("parent", "").put("entries", arr))
          } else {
            val dir = LinkServer.allowed(p)
            if (dir == null || !dir.isDirectory) { err(out, 403, "That folder is not shared."); return }
            val kids = (dir.listFiles() ?: emptyArray()).filter { !it.name.startsWith(".") }.sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() })).take(2000)
            for (k in kids) arr.put(JSONObject().put("n", k.name).put("d", k.isDirectory).put("s", if (k.isFile) k.length() else 0).put("p", k.absolutePath))
            val par = dir.parentFile?.let { LinkServer.allowed(it.absolutePath)?.absolutePath } ?: ""
            json(out, JSONObject().put("ok", true).put("path", dir.absolutePath).put("parent", par).put("entries", arr))
          }
        }
        req.method == "GET" && path == "/api/get" -> {
          val f = LinkServer.allowed(req.query["path"] ?: "")
          if (f == null || !f.isFile) { err(out, 403, "That file is not shared."); return }
          Xfer.begin(f.name, f.length())
          try { streamFile(out, f, f.name) } finally { Xfer.finish() }
        }
        req.method == "GET" && path == "/api/zip" -> {
          val dir = LinkServer.allowed(req.query["path"] ?: "")
          if (dir == null || !dir.isDirectory) { err(out, 403, "That folder is not shared."); return }
          val head = "HTTP/1.1 200 OK\r\nContent-Type: application/zip\r\nContent-Disposition: attachment; filename*=UTF-8''" + URLEncoder.encode(dir.name.ifBlank { "phone" } + ".zip", "UTF-8").replace("+", "%20") + "\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n"
          out.write(head.toByteArray(Charsets.ISO_8859_1))
          Xfer.begin(dir.name + ".zip", 0)
          try {
            java.util.zip.ZipOutputStream(out).use { z ->
              z.setLevel(1)
              var count = 0
              val stack = ArrayDeque<File>(); stack.add(dir)
              val buf = ByteArray(65536)
              while (stack.isNotEmpty() && count < 20000) {
                val d = stack.removeLast()
                for (k in (d.listFiles() ?: emptyArray()).sortedBy { it.name }) {
                  if (k.name.startsWith(".")) continue
                  val canon = LinkServer.allowed(k.absolutePath) ?: continue
                  if (canon.isDirectory) { stack.add(canon); continue }
                  if (!canon.isFile) continue
                  z.putNextEntry(java.util.zip.ZipEntry(canon.relativeTo(dir).path.replace(File.separatorChar, '/')))
                  FileInputStream(canon).use { i -> while (true) { val n = i.read(buf); if (n < 0) break; z.write(buf, 0, n); Xfer.add(n) } }
                  z.closeEntry(); count++
                }
              }
            }
          } finally { Xfer.finish() }
        }
        req.method == "POST" && path == "/api/put" -> {
          val clean = LinkServer.safeName(req.query["name"] ?: "file")
          val dir = LinkServer.inboxDir(clean)
          val dest = LinkServer.uniqueFile(dir, clean)
          val part = File(dir, dest.name + ".part")
          val declared = req.length
          Xfer.begin(dest.name, declared)
          var written = 0L
          try {
            FileOutputStream(part).use { fo ->
              val buf = ByteArray(65536)
              while (written < declared) {
                val n = ins.read(buf, 0, minOf(buf.size.toLong(), declared - written).toInt())
                if (n < 0) break
                fo.write(buf, 0, n); written += n; Xfer.add(n)
              }
            }
          } finally { Xfer.finish() }
          if (written != declared || !part.renameTo(dest)) { part.delete(); err(out, 400, "The file did not arrive completely."); return }
          Arrivals.scan(ctx, dest)
          Arrivals.notify(ctx, pc, dest.name, dir)
          Inbox.add(JSONObject().put("kind", "file").put("title", dest.name).put("path", dest.absolutePath).put("size", written).put("from", pc))
          json(out, JSONObject().put("ok", true).put("name", dest.name))
        }
        req.method == "POST" && path == "/api/item" -> {
          val b = try { JSONObject(req.body(300000)) } catch (e: Exception) { err(out, 400, "Bad request."); return }
          val kind = b.optString("kind", "text").take(12)
          val o = JSONObject().put("kind", kind).put("title", b.optString("title").take(200)).put("text", b.optString("text").take(200000)).put("from", pc)
          if (kind == "note" || kind == "task" || kind == "noteedit" || kind == "taskdone") o.put("auto", true)
          if (b.has("id")) o.put("id", b.optString("id").take(80))
          if (b.has("due")) o.put("due", b.optString("due").take(40))
          Inbox.add(o)
          json(out, JSONObject().put("ok", true))
        }
        req.method == "POST" && path == "/api/ring" -> {
          Inbox.add(JSONObject().put("kind", "ring").put("from", pc))
          Ringer.start(ctx)
          json(out, JSONObject().put("ok", true))
        }
        req.method == "POST" && path == "/api/stopring" -> { Ringer.stop(ctx); json(out, JSONObject().put("ok", true)) }
        req.method == "GET" && path == "/api/outbox" ->
          json(out, JSONObject().put("ok", true).put("items", PcOutbox.list(ctx)))
        req.method == "GET" && path == "/api/outfile" -> {
          val u = PcOutbox.uriOf(ctx, req.query["id"] ?: "")
          if (u == null) { err(out, 404, "Not found."); return }
          val ins2: InputStream? = try {
            if (u.first.startsWith("/")) FileInputStream(u.first) else ctx.contentResolver.openInputStream(Uri.parse(u.first))
          } catch (e: Exception) { null }
          if (ins2 == null) { err(out, 404, "That file is no longer available."); return }
          Xfer.begin(u.second, 0)
          try { streamIn(out, ins2, -1, u.second) } finally { Xfer.finish() }
        }
        req.method == "GET" && (path == "/api/notes" || path == "/api/tasks") -> {
          val snap = try { JSONObject(File(ctx.filesDir, "pc-snapshot.json").readText()) } catch (e: Exception) { JSONObject() }
          val key = if (path == "/api/notes") "notes" else "tasks"
          json(out, JSONObject().put("ok", true).put("items", snap.optJSONArray(key) ?: JSONArray()).put("at", snap.optLong("at")))
        }
        else -> err(out, 404, "Not found.")
      }
    } catch (e: Exception) {
    } finally {
      try { s.close() } catch (e: Exception) {}
      Locks.release()
    }
  }
}

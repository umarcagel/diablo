package expo.modules.diabloalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.security.SecureRandom
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Lets a computer on the same Wi-Fi (or on this phone's hotspot) open the phone's files in a web browser.
 * Nothing leaves the local network. A 6-digit PIN is needed, and the server stops by itself after 30 idle minutes.
 */
object WifiShare {
  const val ACTION_STOP = "expo.modules.diabloalarm.WIFI_SHARE_STOP"
  @Volatile var server: WifiServer? = null

  private fun err(msg: String) = JSONObject().put("error", msg).toString()

  /** Addresses of this phone on local networks (Wi-Fi, hotspot, USB tethering), never the mobile data connection. */
  fun addresses(): List<String> {
    val out = ArrayList<String>()
    try {
      val all = NetworkInterface.getNetworkInterfaces() ?: return out
      for (ni in all) {
        val n = ni.name.lowercase()
        if (!ni.isUp || ni.isLoopback) continue
        if (n.startsWith("rmnet") || n.startsWith("ccmni") || n.startsWith("tun") || n.startsWith("ppp") || n.startsWith("dummy") || n.startsWith("v4-")) continue
        for (a in ni.inetAddresses) {
          if (a is Inet4Address && !a.isLoopbackAddress && a.isSiteLocalAddress) out.add(a.hostAddress ?: continue)
        }
      }
    } catch (e: Exception) {
      // none found
    }
    return out
  }

  fun status(): String {
    val s = server
    val o = JSONObject().put("running", s != null && s.running)
    if (s != null && s.running) {
      o.put("port", s.port).put("pin", s.pin)
      val urls = JSONArray()
      for (a in addresses()) urls.put("http://$a:${s.port}")
      o.put("urls", urls)
    }
    return o.toString()
  }

  fun start(c: Context): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    val cur = server
    if (cur != null && cur.running) return status()
    PhoneControl.refreshVolumes(c)
    WifiServer.appCtx = c.applicationContext
    val pin = String.format("%06d", SecureRandom().nextInt(1000000))
    val s = WifiServer(pin)
    if (!s.start()) return err("Diablo could not open a network port on this phone.")
    server = s
    try {
      ContextCompat.startForegroundService(c, Intent(c, WifiShareService::class.java))
    } catch (e: Exception) {
      // The server keeps running while the app is open even if Android refuses the notification service.
    }
    return status()
  }

  fun stop(c: Context) {
    server?.stop()
    server = null
    try { c.stopService(Intent(c, WifiShareService::class.java)) } catch (e: Exception) { }
  }
}

class WifiServer(val pin: String) {
  @Volatile var running = false
  @Volatile var lastActive = System.currentTimeMillis()
  var port = 0
  private var sock: ServerSocket? = null
  private val pool = Executors.newCachedThreadPool()
  private val tokens = java.util.Collections.synchronizedSet(HashSet<String>())
  private val rnd = SecureRandom()
  private val open = java.util.Collections.synchronizedSet(HashSet<Socket>())
  private val active = AtomicInteger(0)
  private class Strikes(var count: Int = 0, var until: Long = 0L)
  private val strikes = HashMap<String, Strikes>()

  fun start(): Boolean {
    for (p in 8080..8095) {
      try {
        sock = ServerSocket(p, 30)
        port = p
        break
      } catch (e: Exception) {
        sock = null
      }
    }
    val s = sock ?: return false
    running = true
    Thread {
      while (running) {
        try {
          val c = s.accept()
          val a = c.inetAddress
          // Only devices on a local network may connect; anything coming in from the wider internet is dropped.
          if (a == null || !(a.isSiteLocalAddress || a.isLinkLocalAddress || a.isLoopbackAddress) || active.get() >= 16) {
            try { c.close() } catch (e: Exception) { }
            continue
          }
          active.incrementAndGet()
          open.add(c)
          pool.execute {
            try { handle(c) } finally { open.remove(c); active.decrementAndGet() }
          }
        } catch (e: Exception) {
          if (!running) break
        }
      }
    }.also { it.isDaemon = true }.start()
    return true
  }

  fun stop() {
    running = false
    try { sock?.close() } catch (e: Exception) { }
    synchronized(open) { for (c in open) try { c.close() } catch (e: Exception) { } }
    try { pool.shutdownNow() } catch (e: Exception) { }
    tokens.clear()
  }

  private fun readLine(inp: InputStream, deadline: Long = Long.MAX_VALUE): String? {
    val sb = StringBuilder()
    while (true) {
      if (System.currentTimeMillis() > deadline) return null
      val b = inp.read()
      if (b < 0) return if (sb.isEmpty()) null else sb.toString()
      if (b == 10) return sb.toString().trimEnd('\r')
      sb.append(b.toChar())
      if (sb.length > 16384) return null
    }
  }

  private fun query(q: String): Map<String, String> {
    val m = HashMap<String, String>()
    for (kv in q.split('&')) {
      if (kv.isEmpty()) continue
      val i = kv.indexOf('=')
      try {
        if (i < 0) m[URLDecoder.decode(kv, "UTF-8")] = "" else m[URLDecoder.decode(kv.substring(0, i), "UTF-8")] = URLDecoder.decode(kv.substring(i + 1), "UTF-8")
      } catch (e: Exception) { }
    }
    return m
  }

  private fun reason(code: Int) = when (code) { 200 -> "OK"; 206 -> "Partial Content"; 400 -> "Bad Request"; 401 -> "Unauthorized"; 403 -> "Forbidden"; 404 -> "Not Found"; 416 -> "Range Not Satisfiable"; 429 -> "Too Many Requests"; else -> "Error" }

  private fun head(out: OutputStream, code: Int, ctype: String, length: Long, extra: String = "") {
    val sb = StringBuilder("HTTP/1.1 $code ${reason(code)}\r\nContent-Type: $ctype\r\n")
    if (length >= 0) sb.append("Content-Length: $length\r\n")
    sb.append("Connection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\n").append(extra).append("\r\n")
    out.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
  }

  private fun send(out: OutputStream, code: Int, ctype: String, body: ByteArray, extra: String = "") {
    head(out, code, ctype, body.size.toLong(), extra)
    out.write(body)
    out.flush()
  }

  private fun json(out: OutputStream, code: Int, text: String, extra: String = "") = send(out, code, "application/json; charset=utf-8", text.toByteArray(Charsets.UTF_8), extra)

  private fun jerr(msg: String) = JSONObject().put("error", msg).toString()

  private fun cookieToken(h: Map<String, String>): String? {
    val c = h["cookie"] ?: return null
    for (p in c.split(';')) {
      val t = p.trim()
      if (t.startsWith("dt=")) return t.substring(3)
    }
    return null
  }

  private val hostOk = Regex("^(\\d{1,3}(\\.\\d{1,3}){3}|localhost)(:\\d+)?$")

  private fun handle(s: Socket) {
    try {
      s.soTimeout = 15000
      val headDeadline = System.currentTimeMillis() + 20000
      val inp = BufferedInputStream(s.getInputStream(), 16384)
      val out = BufferedOutputStream(s.getOutputStream(), 65536)
      val reqLine = readLine(inp, headDeadline) ?: return
      val parts = reqLine.split(' ')
      if (parts.size < 3) return
      val method = parts[0]
      val target = parts[1]
      val h = HashMap<String, String>()
      while (true) {
        val l = readLine(inp, headDeadline) ?: return
        if (l.isEmpty()) break
        val i = l.indexOf(':')
        if (i > 0) h[l.substring(0, i).trim().lowercase()] = l.substring(i + 1).trim()
        if (h.size > 60) return
      }
      s.soTimeout = 60000
      // Refuses look-alike host names (DNS rebinding): only the phone's address or localhost is accepted.
      if (!hostOk.matches(h["host"] ?: "")) { send(out, 403, "text/plain", "Forbidden".toByteArray()); return }
      val path = target.substringBefore('?')
      val q = query(target.substringAfter('?', ""))
      val len = (h["content-length"] ?: "0").toLongOrNull() ?: 0L

      if (method == "GET" && path == "/") {
        val html = try { appCtx?.assets?.open("wifi_share.html")?.use { it.readBytes() } } catch (e: Exception) { null }
        send(out, if (html != null) 200 else 404, "text/html; charset=utf-8", html ?: "Page missing".toByteArray(), "Content-Security-Policy: default-src 'self' 'unsafe-inline' blob: data:; frame-ancestors 'none'\r\n")
        return
      }
      if (method == "POST" && path == "/api/login") {
        if (h["x-diablo"] != "1") { json(out, 403, jerr("Forbidden")); return }
        val who = s.inetAddress?.hostAddress ?: "?"
        val body = if (len in 1..2048) String(readExactly(inp, len.toInt()), Charsets.UTF_8) else ""
        val given = try { JSONObject(body).optString("pin") } catch (e: Exception) { "" }
        val now = System.currentTimeMillis()
        val verdict: Int = synchronized(strikes) {
          val st = strikes.getOrPut(who) { Strikes() }
          if (strikes.size > 200) strikes.entries.removeAll { it.value.until < now && it.value.count == 0 }
          if (now < st.until) 429
          else if (given.isNotEmpty() && java.security.MessageDigest.isEqual(given.toByteArray(), pin.toByteArray())) { st.count = 0; 200 }
          else {
            st.count++
            if (st.count >= 5) { st.until = now + 60000; st.count = 0 }
            401
          }
        }
        when (verdict) {
          200 -> {
            val raw = ByteArray(24); rnd.nextBytes(raw)
            val tok = raw.joinToString("") { "%02x".format(it) }
            tokens.add(tok)
            json(out, 200, "{\"ok\":true}", "Set-Cookie: dt=$tok; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800\r\n")
          }
          429 -> json(out, 429, jerr("Too many wrong PINs. Wait a minute."))
          else -> json(out, 401, jerr("Wrong PIN."))
        }
        return
      }
      val tok = cookieToken(h)
      if (tok == null || !tokens.contains(tok)) { json(out, 401, jerr("login")); return }
      lastActive = System.currentTimeMillis()
      if (method == "POST" && h["x-diablo"] != "1") { json(out, 403, jerr("Forbidden")); return }

      when {
        method == "GET" && path == "/api/list" -> json(out, 200, PhoneControl.browse(q["path"] ?: "", false))
        method == "GET" && path == "/api/file" -> serveFile(out, h, q)
        method == "GET" && path == "/api/zip" -> serveZip(out, q)
        method == "POST" && path == "/api/upload" -> upload(inp, out, q, len)
        method == "POST" && path == "/api/mkdir" -> json(out, 200, PhoneControl.makeFolder(q["path"] ?: "", q["name"] ?: ""))
        method == "POST" && path == "/api/rename" -> json(out, 200, PhoneControl.rename(q["path"] ?: "", q["name"] ?: ""))
        method == "POST" && path == "/api/delete" -> json(out, 200, PhoneControl.trash(q["path"] ?: ""))
        else -> json(out, 404, jerr("Not found"))
      }
    } catch (e: Exception) {
      // the browser went away or sent rubbish; nothing to do
    } finally {
      try { s.close() } catch (e: Exception) { }
    }
  }

  private fun readExactly(inp: InputStream, n: Int): ByteArray {
    val buf = ByteArray(n)
    var got = 0
    while (got < n) {
      val r = inp.read(buf, got, n - got)
      if (r < 0) break
      got += r
    }
    return buf.copyOf(got)
  }

  /** Only pictures, video, audio, PDF and plain text may open inside the page; anything that could run code is forced to download. */
  private fun inlineOk(mime: String) = mime.startsWith("image/") && !mime.contains("svg") || mime.startsWith("video/") || mime.startsWith("audio/") || mime == "application/pdf" || mime == "text/plain"

  private fun serveFile(out: OutputStream, h: Map<String, String>, q: Map<String, String>) {
    val f = PhoneControl.safe(q["path"] ?: "")
    if (f == null || !f.isFile || !f.canRead()) { json(out, 404, jerr("Not found")); return }
    val mime = PhoneControl.mimeOf(f).let { if (it == "*/*") "application/octet-stream" else it }
    val inline = q["dl"] != "1" && inlineOk(mime)
    val total = f.length()
    var start = 0L
    var end = total - 1
    var code = 200
    val range = h["range"]
    if (range != null && range.startsWith("bytes=") && total > 0) {
      val spec = range.removePrefix("bytes=").substringBefore(',').trim()
      val a = spec.substringBefore('-').toLongOrNull()
      val b = spec.substringAfter('-', "").toLongOrNull()
      if (a != null) { start = a; if (b != null) end = minOf(b, total - 1) }
      else if (b != null) { start = maxOf(0, total - b) }
      if (start > end || start >= total) { send(out, 416, "text/plain", ByteArray(0), "Content-Range: bytes */$total\r\n"); return }
      code = 206
    }
    val name = java.net.URLEncoder.encode(f.name, "UTF-8").replace("+", "%20")
    val disp = (if (inline) "inline" else "attachment") + "; filename*=UTF-8''" + name
    var extra = "Content-Disposition: $disp\r\nAccept-Ranges: bytes\r\n"
    if (code == 206) extra += "Content-Range: bytes $start-$end/$total\r\n"
    if (!inline) extra += "Content-Security-Policy: sandbox\r\n"
    val length = if (total == 0L) 0L else end - start + 1
    head(out, code, if (inline) mime else if (mime.startsWith("text/") || mime.contains("xml") || mime.contains("html")) "application/octet-stream" else mime, length, extra)
    java.io.RandomAccessFile(f, "r").use { raf ->
      raf.seek(start)
      val buf = ByteArray(65536)
      var left = length
      while (left > 0) {
        val n = raf.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
        if (n <= 0) break
        out.write(buf, 0, n)
        left -= n
        lastActive = System.currentTimeMillis()
      }
    }
    out.flush()
  }

  private fun serveZip(out: OutputStream, q: Map<String, String>) {
    val d = PhoneControl.safe(q["path"].let { if (it.isNullOrBlank()) "." else it })
    if (d == null || !d.isDirectory) { json(out, 404, jerr("Not found")); return }
    val name = java.net.URLEncoder.encode((d.name.ifBlank { "files" }) + ".zip", "UTF-8").replace("+", "%20")
    head(out, 200, "application/zip", -1, "Content-Disposition: attachment; filename*=UTF-8''$name\r\n")
    val zos = ZipOutputStream(out)
    zos.setLevel(1)
    fun add(f: File, prefix: String) {
      lastActive = System.currentTimeMillis()
      val n = prefix + f.name
      if (f.isDirectory) {
        if (f.name == "Diablo recycle" || (f.parentFile?.name == "Android" && (f.name == "data" || f.name == "obb"))) return
        zos.putNextEntry(ZipEntry("$n/")); zos.closeEntry()
        f.listFiles()?.forEach { add(it, "$n/") }
      } else if (f.canRead()) {
        zos.putNextEntry(ZipEntry(n))
        f.inputStream().use { it.copyTo(zos, 65536) }
        zos.closeEntry()
      }
    }
    d.listFiles()?.forEach { add(it, "") }
    zos.finish()
    out.flush()
  }

  private fun upload(inp: InputStream, out: OutputStream, q: Map<String, String>, len: Long) {
    val dir = PhoneControl.safe(q["path"].let { if (it.isNullOrBlank()) "." else it })
    if (dir == null || !dir.isDirectory) { json(out, 200, jerr("That folder is not available.")); return }
    val name = (q["name"] ?: "").replace('/', '_').replace('\\', '_').trim().trimStart('.').ifBlank { "upload" }
    val tmp = File(dir, ".diablo-upload-" + System.nanoTime())
    var ok = false
    try {
      tmp.outputStream().use { fo ->
        val buf = ByteArray(65536)
        var left = len
        while (left > 0) {
          val n = inp.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
          if (n < 0) throw java.io.IOException("cut off")
          fo.write(buf, 0, n)
          left -= n
          lastActive = System.currentTimeMillis()
        }
      }
      val target = PhoneControl.uniqueTarget(dir, name)
      ok = tmp.renameTo(target)
      if (ok) json(out, 200, JSONObject().put("ok", true).put("name", target.name).toString()) else json(out, 200, jerr("The file could not be saved."))
    } catch (e: Exception) {
      try { json(out, 200, jerr("The upload was interrupted.")) } catch (x: Exception) { }
    } finally {
      if (!ok) tmp.delete()
    }
  }

  companion object {
    @Volatile var appCtx: Context? = null
  }
}

class WifiShareService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var wake: PowerManager.WakeLock? = null
  private var wifi: WifiManager.WifiLock? = null
  private val tick = object : Runnable {
    override fun run() {
      val s = WifiShare.server
      if (s == null || !s.running) { stopSelf(); return }
      if (System.currentTimeMillis() - s.lastActive > 30 * 60 * 1000L) { WifiShare.stop(this@WifiShareService); return }
      try { wake?.let { if (!it.isHeld) it.acquire(60 * 60 * 1000L) } } catch (e: Exception) { }
      handler.postDelayed(this, 60000)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == WifiShare.ACTION_STOP) {
      WifiShare.stop(this)
      stopSelf()
      return START_NOT_STICKY
    }
    val s = WifiShare.server
    WifiServer.appCtx = applicationContext
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) {
      val ch = NotificationChannel("diablo_wifi_share_q", "Wi-Fi file sharing", NotificationManager.IMPORTANCE_MIN)
      ch.setShowBadge(false)
      nm.createNotificationChannel(ch)
    }
    val open = PendingIntent.getActivity(this, 6, packageManager.getLaunchIntentForPackage(packageName) ?: Intent(), PendingIntent.FLAG_IMMUTABLE)
    val stop = PendingIntent.getService(this, 7, Intent(this, WifiShareService::class.java).setAction(WifiShare.ACTION_STOP), PendingIntent.FLAG_IMMUTABLE)
    val where = if (s == null || !s.running) "Sharing has stopped" else WifiShare.addresses().firstOrNull()?.let { "http://$it:${s.port}" } ?: "Connect to Wi-Fi or turn on your hotspot"
    val n: Notification = NotificationCompat.Builder(this, "diablo_wifi_share_q")
      .setSmallIcon(android.R.drawable.ic_menu_share)
      .setContentTitle("Sharing files over Wi-Fi")
      .setContentText(where)
      .setOngoing(true)
      .setContentIntent(open)
      .addAction(0, "Stop", stop)
      .build()
    try {
      if (Build.VERSION.SDK_INT >= 34) startForeground(7003, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(7003, n)
    } catch (e: Exception) {
      return START_NOT_STICKY
    }
    if (s == null || !s.running) { stopSelf(); return START_NOT_STICKY }
    try {
      if (wake == null) {
        wake = (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "diablo:wifishare").also { it.acquire(60 * 60 * 1000L) }
      }
      if (wifi == null) {
        val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
        @Suppress("DEPRECATION")
        wifi = wm.createWifiLock(if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF, "diablo:wifishare").also { it.acquire() }
      }
    } catch (e: Exception) {
      // sharing still works; the phone may just sleep the connection sooner
    }
    handler.removeCallbacks(tick)
    handler.postDelayed(tick, 60000)
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    handler.removeCallbacks(tick)
    try { wake?.let { if (it.isHeld) it.release() } } catch (e: Exception) { }
    try { wifi?.let { if (it.isHeld) it.release() } } catch (e: Exception) { }
    super.onDestroy()
  }
}

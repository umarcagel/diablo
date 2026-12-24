package expo.modules.diablolink

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.security.SecureRandom

/** Shares this installed Diablo (its own app file) to another phone on the same Wi-Fi or hotspot. Closes itself after 10 minutes. */
object Share {
  private var server: ServerSocket? = null
  private var token = ""
  private var until = 0L
  private var apk: File? = null
  private var appCtx: Context? = null

  /** The phone's own address on the Wi-Fi or hotspot it is using, or "". */
  fun localIp(): String {
    var best = ""
    try {
      for (ni in NetworkInterface.getNetworkInterfaces()) {
        if (!ni.isUp || ni.isLoopback) continue
        for (a in ni.inetAddresses) {
          if (a is Inet4Address && a.isSiteLocalAddress) {
            val n = ni.name.lowercase()
            if (n.startsWith("wlan") || n.startsWith("ap") || n.startsWith("swlan")) return a.hostAddress ?: ""
            if (best.isEmpty()) best = a.hostAddress ?: ""
          }
        }
      }
    } catch (e: Throwable) {}
    return best
  }

  @Synchronized fun stop() {
    try { server?.close() } catch (e: Throwable) {}
    server = null; token = ""
  }

  @Synchronized fun start(c: Context): String {
    stop()
    val ip = localIp()
    if (ip.isEmpty()) return JSONObject().put("ok", false).put("error", "Connect to Wi-Fi (or switch on your hotspot) first.").toString()
    val info = c.applicationInfo
    val f = File(info.sourceDir)
    if (!f.exists()) return JSONObject().put("ok", false).put("error", "Diablo's app file could not be found.").toString()
    if (!info.splitSourceDirs.isNullOrEmpty()) return JSONObject().put("ok", false).put("error", "This copy of Diablo is made of several parts and cannot be shared this way. Install it from the download link once, then it can.").toString()
    apk = f
    appCtx = c.applicationContext
    val ss = ServerSocket(0, 8)
    server = ss
    val bytes = ByteArray(8); SecureRandom().nextBytes(bytes)
    token = bytes.joinToString("") { "%02x".format(it) }
    until = System.currentTimeMillis() + 10 * 60_000L
    val t = token
    Thread {
      while (!ss.isClosed) {
        try {
          val s = ss.accept()
          Thread { try { handle(s, t) } catch (e: Throwable) {} finally { try { s.close() } catch (x: Throwable) {} } }.start()
          if (System.currentTimeMillis() > until) { stop(); break }
        } catch (e: Throwable) { break }
      }
    }.also { it.isDaemon = true }.start()
    Thread {
      try { Thread.sleep(10 * 60_000L + 2000) } catch (e: Throwable) {}
      synchronized(Share) { if (server === ss) stop() }
    }.also { it.isDaemon = true }.start()
    NativeLog.add(c, "share", "device", true, "Started sharing Diablo to a nearby phone (closes in 10 minutes)")
    return JSONObject().put("ok", true).put("url", "http://$ip:${ss.localPort}/$t").put("size", f.length()).put("minutes", 10).toString()
  }

  private fun readLine(i: InputStream): String {
    val sb = StringBuilder()
    while (sb.length < 2000) { val b = i.read(); if (b < 0 || b == '\n'.code) break; if (b != '\r'.code) sb.append(b.toChar()) }
    return sb.toString()
  }

  private fun handle(s: Socket, t: String) {
    s.soTimeout = 15_000
    val line = readLine(s.getInputStream())
    // skip headers
    while (true) { val h = readLine(s.getInputStream()); if (h.isEmpty()) break }
    val path = line.split(" ").getOrNull(1)?.substringBefore("?") ?: ""
    val out = s.getOutputStream()
    if (System.currentTimeMillis() > until || token != t) { reply(out, 410, "text/plain", "This link has closed.".toByteArray()); return }
    when (path) {
      "/$t", "/$t/" -> {
        val html = "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><body style='font-family:sans-serif;margin:24px;text-align:center'><h2>Diablo AI</h2><p>Shared from a phone on this Wi-Fi.</p><p><a href='/$t/diablo.apk' style='display:inline-block;padding:16px 28px;background:#A31621;color:#fff;border-radius:12px;text-decoration:none;font-size:18px'>Download Diablo</a></p><p style='color:#77736D'>When it finishes, open the file and tap Install. If your phone asks, allow installing from this browser. If it says the file may be harmful, tap Keep.</p></body>"
        reply(out, 200, "text/html; charset=utf-8", html.toByteArray())
      }
      "/$t/diablo.apk" -> {
        val f = apk
        if (f == null || !f.exists()) { reply(out, 404, "text/plain", "Not found".toByteArray()); return }
        val head = "HTTP/1.1 200 OK\r\nContent-Type: application/vnd.android.package-archive\r\nContent-Length: ${f.length()}\r\nContent-Disposition: attachment; filename=\"Diablo-AI.apk\"\r\nConnection: close\r\n\r\n"
        out.write(head.toByteArray())
        var sent = 0L
        try { f.inputStream().use { sent = it.copyTo(out, 64 * 1024) }; out.flush() } finally { NativeLog.add(appCtx, "share", "file", sent >= f.length(), if (sent >= f.length()) "A nearby phone downloaded Diablo (${Fmt.size(sent)})" else "A nearby phone started downloading Diablo but it stopped at ${Fmt.size(sent)}", sent) }
      }
      else -> reply(out, 404, "text/plain", "Not found".toByteArray())
    }
  }

  private fun reply(out: java.io.OutputStream, code: Int, type: String, body: ByteArray) {
    val head = "HTTP/1.1 $code ${if (code == 200) "OK" else "Error"}\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n"
    out.write(head.toByteArray()); out.write(body); out.flush()
  }
}

package expo.modules.diablolink

import android.content.Context
import android.net.Uri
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
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.SecureRandom

/** Talks to the user's other phone. Every byte goes through the same sealed frames as the server side. */
object LinkClient {
  fun openBody(ctx: Context, uri: String): InputStream? = when {
    uri.isBlank() -> null
    uri.startsWith("content://") -> ctx.contentResolver.openInputStream(Uri.parse(uri))
    uri.startsWith("file://") -> FileInputStream(File(Uri.parse(uri).path ?: uri))
    else -> FileInputStream(File(uri))
  }

  /** One request and its answer. A file can be read from `bodyUri` and sent, and the answer's file can be saved to `saveTo`. */
  fun exchange(ctx: Context, secret: ByteArray, pidHex: String, host: String, port: Int, header: JSONObject, bodyUri: String, saveTo: String): JSONObject {
    val sock = Socket()
    try {
      sock.connect(InetSocketAddress(host, port), 4000)
      sock.soTimeout = 30000
      val out = BufferedOutputStream(sock.getOutputStream(), 65536)
      val ins = BufferedInputStream(sock.getInputStream(), 65536)
      val salt = ByteArray(16).also { SecureRandom().nextBytes(it) }
      val pid = ByteArray(8) { i -> pidHex.substring(i * 2, i * 2 + 2).toInt(16).toByte() }
      out.write(pid)
      out.write(salt)
      val key = LinkCrypto.key(secret, salt)
      val w = FrameWriter(out, key, 0)
      val r = FrameReader(ins, key, 1)
      header.put("ts", System.currentTimeMillis())
      w.write(header.toString().toByteArray())
      val body = openBody(ctx, bodyUri)
      if (body != null) body.use { w.stream(it) { n -> Xfer.add(n) } }
      w.end()
      val resp = JSONObject(String(r.read(), Charsets.UTF_8))
      if (saveTo.isNotBlank() && resp.optBoolean("ok")) {
        val dest = File(saveTo)
        dest.parentFile?.mkdirs()
        val part = File(dest.path + ".part")
        Xfer.begin(dest.name, resp.optLong("size", 0))
        try {
          FileOutputStream(part).use { fo -> r.stream(fo) { n -> Xfer.add(n) } }
        } finally { Xfer.finish() }
        if (dest.exists()) dest.delete()
        if (!part.renameTo(dest)) { part.delete(); return JSONObject().put("ok", false).put("error", "Could not save the file.") }
        Arrivals.scan(ctx, dest)
        resp.put("path", dest.absolutePath)
      } else {
        while (r.read().isNotEmpty()) { }
      }
      return resp
    } catch (e: javax.crypto.AEADBadTagException) {
      return JSONObject().put("ok", false).put("error", "The other phone did not accept this connection. Check the code or pair again.")
    } catch (e: java.net.ConnectException) {
      return JSONObject().put("ok", false).put("error", "Could not reach the other phone. Turn on Ready to receive there and use the same Wi-Fi.").put("unreachable", true)
    } catch (e: SocketTimeoutException) {
      return JSONObject().put("ok", false).put("error", "The other phone did not answer.").put("unreachable", true)
    } catch (e: Exception) {
      return JSONObject().put("ok", false).put("error", e.message ?: "The connection failed.").put("unreachable", true)
    } finally {
      try { sock.close() } catch (e: Exception) {}
    }
  }

  private fun localAddresses(): Set<String> {
    val s = HashSet<String>()
    try {
      for (ni in NetworkInterface.getNetworkInterfaces()) for (a in ni.inetAddresses) a.hostAddress?.let { s.add(it) }
    } catch (e: Exception) {}
    return s
  }

  fun localIp(): String {
    try {
      for (ni in NetworkInterface.getNetworkInterfaces()) {
        if (!ni.isUp || ni.isLoopback) continue
        for (a in ni.inetAddresses) if (a is java.net.Inet4Address && !a.isLoopbackAddress) return a.hostAddress ?: ""
      }
    } catch (e: Exception) {}
    return ""
  }

  /** Asks the local network who is listening. Returns a list of {host, port, name, pairing}. */
  fun discover(): JSONArray {
    val found = LinkedHashMap<String, JSONObject>()
    val mine = localAddresses()
    var s: DatagramSocket? = null
    try {
      s = DatagramSocket()
      s.broadcast = true
      s.soTimeout = 300
      val q = "DLQ".toByteArray()
      val targets = HashSet<String>()
      targets.add("255.255.255.255")
      try {
        for (ni in NetworkInterface.getNetworkInterfaces()) {
          if (!ni.isUp || ni.isLoopback) continue
          for (ia in ni.interfaceAddresses) ia.broadcast?.hostAddress?.let { targets.add(it) }
        }
      } catch (e: Exception) {}
      val deadline = System.currentTimeMillis() + 1800
      var round = 0
      while (System.currentTimeMillis() < deadline) {
        if (round < 3) {
          for (t in targets) try { s.send(DatagramPacket(q, q.size, InetAddress.getByName(t), LinkServer.UDP_PORT)) } catch (e: Exception) {}
          round++
        }
        try {
          val buf = ByteArray(256)
          val p = DatagramPacket(buf, buf.size)
          s.receive(p)
          val msg = String(p.data, 0, p.length)
          val host = p.address.hostAddress ?: continue
          if (host in mine || !msg.startsWith("DLR|")) continue
          val parts = msg.split("|")
          if (parts.size < 4) continue
          found[host] = JSONObject().put("host", host).put("port", parts[2].toIntOrNull() ?: LinkServer.TCP_PORT).put("name", parts[1]).put("pairing", parts[3] == "1")
        } catch (e: SocketTimeoutException) {}
      }
    } catch (e: Exception) {
    } finally {
      try { s?.close() } catch (e: Exception) {}
    }
    val arr = JSONArray()
    found.values.forEach { arr.put(it) }
    return arr
  }
}

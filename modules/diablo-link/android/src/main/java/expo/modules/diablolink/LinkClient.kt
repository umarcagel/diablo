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
    else -> FileInputStream(File(LinkPaths.resolve(uri)))
  }

  /** One request and its answer. A file can be read from `bodyUri` and sent, and the answer's file can be saved to `saveTo`. */
  fun exchange(ctx: Context, secret: ByteArray, pidHex: String, host: String, port: Int, header: JSONObject, bodyUri: String, saveTo: String): JSONObject {
    val sock = Socket()
    Locks.acquire(ctx)
    try {
      sock.connect(InetSocketAddress(host, port), 6000)
      sock.soTimeout = 60000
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
      // Carrying on a download that was cut off: ask for the rest, and say which version of the file we have.
      val partFile = if (saveTo.isNotBlank()) File(saveTo + ".part") else null
      val infoFile = if (saveTo.isNotBlank()) File(saveTo + ".part.info") else null
      if ((header.optString("op") == "get" || header.optString("op") == "pull") && partFile != null && infoFile != null) {
        val bits = try { infoFile.readText().split(":") } catch (e: Exception) { emptyList() }
        if (partFile.exists() && bits.size == 2 && bits[0].toLongOrNull() != null && bits[1].toLongOrNull() != null) {
          header.put("from", partFile.length()).put("xs", bits[0].toLong()).put("xm", bits[1].toLong())
        } else { partFile.delete(); infoFile.delete() }
      }
      val body = try { openBody(ctx, bodyUri) } catch (e: Exception) { return JSONObject().put("ok", false).put("error", "Could not read the file on this phone (${e.javaClass.simpleName}).") }
      w.write(header.toString().toByteArray())
      if (body != null) body.use { b ->
        // Carrying on an upload: the other phone told us how much it already has.
        var skip = if (header.optString("op") == "put") header.optLong("from", 0) else 0L
        while (skip > 0) { val s = b.skip(skip); if (s <= 0) break; skip -= s }
        w.stream(b) { n -> Xfer.add(n) }
      }
      w.end()
      val resp = JSONObject(String(r.read(), Charsets.UTF_8))
      if (saveTo.isNotBlank() && resp.optBoolean("ok")) {
        val dest = File(saveTo)
        dest.parentFile?.mkdirs()
        val part = File(dest.path + ".part")
        val from = resp.optLong("from", 0)
        val append = from > 0 && part.exists() && part.length() == from
        if (!append) part.delete()
        try { File(dest.path + ".part.info").writeText("${resp.optLong("size", 0)}:${resp.optLong("mt", 0)}") } catch (e: Exception) { LinkLog.problem("resume note", e) }
        Xfer.begin(dest.name, resp.optLong("size", 0), "receive", LinkConfig.peerName(pidHex))
        if (append) Xfer.add(from.toInt().coerceAtLeast(0))
        try {
          FileOutputStream(part, append).use { fo -> r.stream(fo) { n -> Xfer.add(n) } }
        } finally { Xfer.finish() }
        if (resp.optLong("size", 0) > 0 && part.length() != resp.optLong("size", 0)) return JSONObject().put("ok", false).put("error", "The file did not arrive completely.").put("unreachable", true)
        File(dest.path + ".part.info").delete()
        if (dest.exists()) dest.delete()
        if (!part.renameTo(dest)) { part.delete(); return JSONObject().put("ok", false).put("error", "Could not save the file.") }
        Arrivals.scan(ctx, dest)
        resp.put("path", dest.absolutePath)
      } else {
        while (r.read().isNotEmpty()) { }
      }
      return resp
    } catch (e: javax.crypto.AEADBadTagException) {
      return JSONObject().put("ok", false).put("error", "The other phone did not accept this connection. Check the code or pair again.").put("hungup", true)
    } catch (e: java.net.ConnectException) {
      return JSONObject().put("ok", false).put("error", "Could not reach the other phone. Check that it is on the same Wi-Fi and Diablo is installed there.").put("detail", "nothing answered at that address").put("unreachable", true)
    } catch (e: SocketTimeoutException) {
      return JSONObject().put("ok", false).put("error", "The other phone did not answer.").put("detail", "timed out").put("unreachable", true)
    } catch (e: java.io.EOFException) {
      return JSONObject().put("ok", false).put("error", "The other phone closed the connection.").put("detail", "the other phone hung up without a reason").put("unreachable", true).put("hungup", true)
    } catch (e: Exception) {
      return JSONObject().put("ok", false).put("error", e.message ?: "The connection failed.").put("detail", (e.javaClass.simpleName + (e.message?.let { ": " + it.take(60) } ?: ""))).put("unreachable", true)
    } finally {
      try { sock.close() } catch (e: Exception) {}
      Locks.release()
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
  /** Looks through every /24 network this phone is on (Wi-Fi or its own hotspot) for phones listening on our port. Works where broadcasts are blocked. */
  fun scan(near: String = ""): JSONArray {
    val out = JSONArray()
    val mine = localAddresses()
    val bases = LinkedHashSet<String>()
    try {
      for (ni in NetworkInterface.getNetworkInterfaces()) {
        if (!ni.isUp || ni.isLoopback) continue
        for (ia in ni.inetAddresses) {
          val a = ia as? java.net.Inet4Address ?: continue
          if (a.isSiteLocalAddress) bases.add(a.hostAddress!!.substringBeforeLast('.'))
        }
      }
    } catch (e: Exception) {}
    if (bases.isEmpty()) return out
    // The network the device was last on, and the addresses closest to its last address, are tried first.
    val nearBase = near.substringBeforeLast('.', "")
    val nearLast = near.substringAfterLast('.', "").toIntOrNull() ?: -1
    val orderedBases = bases.sortedBy { if (it == nearBase) 0 else 1 }
    val pool = java.util.concurrent.Executors.newFixedThreadPool(64)
    val hits = java.util.concurrent.ConcurrentLinkedQueue<String>()
    try {
      for (b in orderedBases.take(3)) {
        val order = if (b == nearBase && nearLast in 1..254) (1..254).sortedBy { Math.abs(it - nearLast) } else (1..254).toList()
        for (i in order) {
          val host = "$b.$i"
          if (host in mine) continue
          pool.execute { try { Socket().use { s -> s.connect(InetSocketAddress(host, LinkServer.TCP_PORT), 350); hits.add(host) } } catch (e: Exception) {} }
        }
      }
    } finally { pool.shutdown() }
    try { pool.awaitTermination(8, java.util.concurrent.TimeUnit.SECONDS) } catch (e: Exception) { pool.shutdownNow() }
    for (h in hits) out.put(JSONObject().put("host", h).put("port", LinkServer.TCP_PORT))
    return out
  }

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

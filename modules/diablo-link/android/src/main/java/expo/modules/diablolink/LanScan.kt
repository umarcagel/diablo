package expo.modules.diablolink

import android.content.Context
import android.net.wifi.WifiManager
import org.json.JSONArray
import org.json.JSONObject
import java.net.ConnectException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Lists devices on the Wi-Fi this phone is using: who answers, plus a name when the device shares one. Runs only when asked, saves nothing. */
object LanScan {
  private val PORTS = intArrayOf(8765, 80, 443, 445, 139, 62078, 8080, 53, 22, 5555)

  private fun myNet(): Pair<String, Int>? {
    try {
      for (ni in NetworkInterface.getNetworkInterfaces()) {
        if (!ni.isUp || ni.isLoopback) continue
        for (a in ni.interfaceAddresses) {
          val ad = a.address
          if (ad is Inet4Address && ad.isSiteLocalAddress) return Pair(ad.hostAddress ?: continue, a.networkPrefixLength.toInt())
        }
      }
    } catch (e: Throwable) {}
    return null
  }

  private fun netbiosName(ip: String): String {
    try {
      val q = ByteArray(50)
      q[0] = 0x82.toByte(); q[1] = 0x28; q[5] = 1
      q[12] = 0x20; q[13] = 'C'.code.toByte(); q[14] = 'K'.code.toByte()
      for (i in 15..43) q[i] = 'A'.code.toByte()
      q[44] = 0; q[46] = 0x21; q[48] = 0; q[49] = 1
      DatagramSocket().use { s ->
        s.soTimeout = 350
        s.send(DatagramPacket(q, q.size, InetAddress.getByName(ip), 137))
        val buf = ByteArray(600)
        val p = DatagramPacket(buf, buf.size)
        s.receive(p)
        if (p.length > 57 && buf[56].toInt() > 0) return String(buf, 57, 15, Charsets.US_ASCII).trim()
      }
    } catch (e: Throwable) {}
    return ""
  }

  private fun probe(ip: String): JSONObject? {
    var alive = false
    val open = ArrayList<Int>()
    for (port in PORTS) {
      try {
        Socket().use { s -> s.connect(InetSocketAddress(ip, port), 220); alive = true; open.add(port) }
      } catch (e: ConnectException) {
        alive = true            // the device answered "closed": it is there
      } catch (e: Throwable) {}
      if (alive && open.size >= 2) break
    }
    if (!alive) { try { alive = InetAddress.getByName(ip).isReachable(300) } catch (e: Throwable) {} }
    if (!alive) return null
    var name = netbiosName(ip)
    if (name.isEmpty()) {
      try {
        val ex = Executors.newSingleThreadExecutor()
        val f = ex.submit(Callable { InetAddress.getByName(ip).canonicalHostName })
        val h = try { f.get(1200, TimeUnit.MILLISECONDS) } catch (e: Throwable) { "" }
        ex.shutdownNow()
        if (h.isNotEmpty() && h != ip) name = h.substringBefore('.')
      } catch (e: Throwable) {}
    }
    val diablo = 8765 in open
    val hint = when {
      diablo -> "Diablo is on this device"
      62078 in open -> "Apple phone or tablet"
      445 in open || 139 in open -> "Windows PC or shared drive"
      5555 in open -> "Android device (debug on)"
      80 in open || 443 in open || 8080 in open -> "Has a web page (router, TV, printer, camera)"
      else -> ""
    }
    return JSONObject().put("ip", ip).put("name", name).put("hint", hint).put("diablo", diablo)
  }

  fun scan(c: Context): String {
    val me = myNet() ?: return JSONObject().put("ok", false).put("error", "Connect to Wi-Fi first.").toString()
    val parts = me.first.split(".")
    val base = parts.take(3).joinToString(".")
    var gateway = ""
    try {
      @Suppress("DEPRECATION")
      val g = (c.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).dhcpInfo.gateway
      if (g != 0) gateway = "${g and 0xff}.${(g shr 8) and 0xff}.${(g shr 16) and 0xff}.${(g shr 24) and 0xff}"
    } catch (e: Throwable) {}
    val pool = Executors.newFixedThreadPool(48)
    val futures = (1..254).map { n ->
      val ip = "$base.$n"
      pool.submit(Callable { if (ip == me.first) JSONObject().put("ip", ip).put("name", "").put("hint", "") else probe(ip) })
    }
    val list = ArrayList<JSONObject>()
    val deadline = System.currentTimeMillis() + 25_000
    for (f in futures) {
      try { val o = f.get(maxOf(1L, deadline - System.currentTimeMillis()), TimeUnit.MILLISECONDS); if (o != null) list.add(o) } catch (e: Throwable) { f.cancel(true) }
    }
    pool.shutdownNow()
    for (o in list) {
      val ip = o.getString("ip")
      if (ip == me.first) o.put("me", true)
      if (ip == gateway) o.put("router", true)
    }
    list.sortBy { it.getString("ip").substringAfterLast('.').toInt() }
    NativeLog.add(c, "wifi-scan", "device", true, "Scanned the Wi-Fi: ${list.size} devices answered")
    return JSONObject().put("ok", true).put("me", me.first).put("devices", JSONArray(list)).toString()
  }
}

package expo.modules.diablolink

import android.content.Context
import org.json.JSONObject

/** Quick ways to find a paired device again when its saved address stopped working: the hotspot/router address, and asking other paired devices where they saw it. */
object Finder {
  private fun hello(c: Context, pid: String, host: String, port: Int): Boolean {
    val secret = LinkConfig.secretFor(pid) ?: return false
    return try { LinkClient.exchange(c, secret, pid, host, port, JSONObject().put("op", "hello"), "", "").optBoolean("ok") } catch (e: Exception) { false }
  }

  /** The address of whatever this phone is connected to: the hotspot phone, or the router. */
  fun gateway(c: Context): String? {
    return try {
      val wm = c.applicationContext.getSystemService(Context.WIFI_SERVICE) as android.net.wifi.WifiManager
      @Suppress("DEPRECATION") val g = wm.dhcpInfo?.gateway ?: 0
      if (g == 0) null else "${g and 0xff}.${(g shr 8) and 0xff}.${(g shr 16) and 0xff}.${(g shr 24) and 0xff}"
    } catch (e: Exception) { null }
  }

  /** Tries the gateway, then addresses other paired devices saw. Returns host/port of the device (and remembers it), or null. */
  fun quick(c: Context, pid: String): Pair<String, Int>? {
    val tried = HashSet<String>()
    tried.add(LinkConfig.hostOf(pid))
    val gw = gateway(c)
    if (gw != null && tried.add(gw) && hello(c, pid, gw, LinkServer.TCP_PORT)) { LinkConfig.setHost(pid, gw, LinkServer.TCP_PORT); return Pair(gw, LinkServer.TCP_PORT) }
    for (q in LinkConfig.peerPids()) {
      if (q == pid) continue
      val qh = LinkConfig.hostOf(q); val qs = LinkConfig.secretFor(q) ?: continue
      if (qh.isBlank()) continue
      val r = try { LinkClient.exchange(c, qs, q, qh, LinkConfig.portOf(q), JSONObject().put("op", "addrs"), "", "") } catch (e: Exception) { continue }
      val arr = r.optJSONArray("addrs") ?: continue
      for (i in 0 until arr.length()) {
        val a = arr.getJSONObject(i)
        if (a.optString("pid") != pid) continue
        val h = a.optString("host"); val p = a.optInt("port", LinkServer.TCP_PORT)
        if (h.isNotBlank() && tried.add(h) && hello(c, pid, h, p)) { LinkConfig.setHost(pid, h, p); return Pair(h, p) }
      }
    }
    // Last: mDNS announcements (works on some networks where broadcast does not).
    try {
      for ((h, p) in Mdns.find(c)) if (tried.add(h) && hello(c, pid, h, p)) { LinkConfig.setHost(pid, h, p); return Pair(h, p) }
    } catch (e: Exception) {}
    return null
  }
}

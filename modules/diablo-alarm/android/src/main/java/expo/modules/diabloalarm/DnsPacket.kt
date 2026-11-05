package expo.modules.diabloalarm

/** Minimal IPv4/UDP/DNS helpers for the local DNS-only VPN. Only DNS questions are ever read; nothing else touches this code. */
object DnsPacket {
  class Query(val srcIp: ByteArray, val dstIp: ByteArray, val srcPort: Int, val dstPort: Int, val payloadOffset: Int, val payloadLen: Int)

  private fun u16(b: ByteArray, o: Int) = ((b[o].toInt() and 0xff) shl 8) or (b[o + 1].toInt() and 0xff)

  fun parse(buf: ByteArray, len: Int): Query? {
    if (len < 28) return null
    if ((buf[0].toInt() shr 4) != 4) return null
    val ihl = (buf[0].toInt() and 0x0f) * 4
    if (buf[9].toInt() != 17 || len < ihl + 8) return null
    val srcPort = u16(buf, ihl)
    val dstPort = u16(buf, ihl + 2)
    val payloadLen = minOf(u16(buf, ihl + 4) - 8, len - ihl - 8)
    if (dstPort != 53 || payloadLen < 12) return null
    return Query(buf.copyOfRange(12, 16), buf.copyOfRange(16, 20), srcPort, dstPort, ihl + 8, payloadLen)
  }

  /** The host name in the first question, or null if the packet is odd. */
  fun qname(payload: ByteArray): String? {
    val sb = StringBuilder()
    var i = 12
    while (i < payload.size) {
      val n = payload[i].toInt() and 0xff
      if (n == 0) return sb.toString().lowercase()
      if (n and 0xc0 != 0 || i + 1 + n > payload.size) return null
      if (sb.isNotEmpty()) sb.append('.')
      for (k in 1..n) sb.append((payload[i + k].toInt() and 0xff).toChar())
      i += n + 1
      if (sb.length > 253) return null
    }
    return null
  }

  private fun questionEnd(payload: ByteArray): Int {
    var i = 12
    while (i < payload.size) {
      val n = payload[i].toInt() and 0xff
      if (n == 0) return minOf(payload.size, i + 1 + 4)
      i += n + 1
    }
    return payload.size
  }

  /** An "that name does not exist" answer, used to block a tracker. */
  fun nxdomain(query: ByteArray): ByteArray {
    val out = query.copyOfRange(0, questionEnd(query))
    out[2] = ((query[2].toInt() and 0x79) or 0x80).toByte()
    out[3] = 0x83.toByte()
    for (k in 6..11) out[k] = 0
    return out
  }

  /** Wraps a DNS answer in an IPv4/UDP packet addressed back to the asker. */
  fun reply(q: Query, dnsPayload: ByteArray): ByteArray {
    val total = 20 + 8 + dnsPayload.size
    val out = ByteArray(total)
    out[0] = 0x45
    out[2] = (total shr 8).toByte(); out[3] = total.toByte()
    out[8] = 64
    out[9] = 17
    System.arraycopy(q.dstIp, 0, out, 12, 4)
    System.arraycopy(q.srcIp, 0, out, 16, 4)
    var sum = 0
    for (i in 0 until 20 step 2) sum += ((out[i].toInt() and 0xff) shl 8) or (out[i + 1].toInt() and 0xff)
    while (sum shr 16 != 0) sum = (sum and 0xffff) + (sum shr 16)
    val cs = sum.inv() and 0xffff
    out[10] = (cs shr 8).toByte(); out[11] = cs.toByte()
    out[20] = (q.dstPort shr 8).toByte(); out[21] = q.dstPort.toByte()
    out[22] = (q.srcPort shr 8).toByte(); out[23] = q.srcPort.toByte()
    val udp = 8 + dnsPayload.size
    out[24] = (udp shr 8).toByte(); out[25] = udp.toByte()
    System.arraycopy(dnsPayload, 0, out, 28, dnsPayload.size)
    return out
  }
}

/** Advertising and tracking domains that are blocked when the user switches blocking on. Deliberately short and conservative. */
object Trackers {
  private val LIST = setOf(
    "doubleclick.net", "googlesyndication.com", "googleadservices.com", "google-analytics.com", "app-measurement.com", "adservice.google.com",
    "adcolony.com", "applovin.com", "unityads.unity3d.com", "mopub.com", "inmobi.com", "vungle.com", "chartboost.com", "supersonicads.com",
    "ironsrc.com", "flurry.com", "adnxs.com", "criteo.com", "taboola.com", "outbrain.com", "scorecardresearch.com", "moatads.com",
    "adsrvr.org", "pubmatic.com", "rubiconproject.com", "openx.net", "smaato.net", "tapjoy.com", "startapp.com", "bidswitch.net",
    "analytics.yahoo.com", "ads.tiktok.com", "analytics.tiktok.com", "an.facebook.com", "ads.pinterest.com", "analytics.twitter.com", "ads-twitter.com",
  )

  fun isTracker(host: String): Boolean {
    var h = host.lowercase()
    while (true) {
      if (h in LIST) return true
      val i = h.indexOf('.')
      if (i < 0) return false
      h = h.substring(i + 1)
    }
  }
}

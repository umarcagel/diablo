package expo.modules.diabloalarm

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.Executors

/**
 * A DNS-only local VPN. Only the pretend DNS server's address is routed into it, so ordinary traffic never passes through
 * this app. Each DNS question is logged (host name and, when Android allows, the app) and either answered by the phone's
 * normal DNS server or, if tracker blocking is on, answered with "no such name".
 */
class GuardianVpnService : VpnService() {
  companion object {
    @Volatile var running = false
    const val ACTION_STOP = "expo.modules.diabloalarm.VPN_STOP"
    private const val FAKE_DNS = "10.77.0.1"
  }

  private var tun: ParcelFileDescriptor? = null
  private var worker: Thread? = null
  private val pool = Executors.newFixedThreadPool(4)

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopVpn()
      return START_NOT_STICKY
    }
    if (!running) startVpn()
    return START_STICKY
  }

  private fun upstreamServers(): List<InetAddress> {
    val found = ArrayList<InetAddress>()
    try {
      val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val lp = cm.getLinkProperties(cm.activeNetwork)
      lp?.dnsServers?.filterIsInstance<Inet4Address>()?.let { found.addAll(it) }
    } catch (e: Exception) {
      // use the fallbacks
    }
    found.add(InetAddress.getByName("1.1.1.1"))
    found.add(InetAddress.getByName("8.8.8.8"))
    return found
  }

  private fun startVpn() {
    val upstream = upstreamServers() // read before the VPN exists, while the real network is still the active one
    val b = Builder().setSession("Diablo Guardian").addAddress("10.77.0.2", 32).addDnsServer(FAKE_DNS).addRoute(FAKE_DNS, 32).setBlocking(true)
    try { b.addDisallowedApplication(packageName) } catch (e: Exception) { /* fine */ }
    val fd = b.establish() ?: return
    tun = fd
    running = true
    val blockTrackers = Guardian.isBlocking(applicationContext)
    worker = Thread {
      val db = Guardian.db(applicationContext)
      val input = FileInputStream(fd.fileDescriptor)
      val output = FileOutputStream(fd.fileDescriptor)
      val buf = ByteArray(32767)
      try {
        while (running) {
          val n = input.read(buf)
          if (n <= 0) continue
          val pkt = buf.copyOf(n)
          val q = DnsPacket.parse(pkt, n) ?: continue
          pool.execute { handle(pkt, q, upstream, output, db, blockTrackers) }
        }
      } catch (e: Exception) {
        // the interface was closed
      } finally {
        try { db.close() } catch (e: Exception) { /* ignore */ }
      }
    }.also { it.start() }
  }

  private fun owner(q: DnsPacket.Query): String {
    if (Build.VERSION.SDK_INT < 29) return ""
    return try {
      val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val uid = cm.getConnectionOwnerUid(17, InetSocketAddress(InetAddress.getByAddress(q.srcIp), q.srcPort), InetSocketAddress(InetAddress.getByAddress(q.dstIp), 53))
      if (uid < 10000) "" else packageManager.getPackagesForUid(uid)?.firstOrNull() ?: ""
    } catch (e: Exception) { "" }
  }

  private fun handle(pkt: ByteArray, q: DnsPacket.Query, upstream: List<InetAddress>, output: FileOutputStream, db: android.database.sqlite.SQLiteDatabase, block: Boolean) {
    try {
      val payload = pkt.copyOfRange(q.payloadOffset, q.payloadOffset + q.payloadLen)
      val host = DnsPacket.qname(payload) ?: return
      val blocked = block && Trackers.isTracker(host)
      try { Guardian.logDns(db, host, owner(q), blocked) } catch (e: Exception) { /* logging is best effort */ }
      val answer = if (blocked) DnsPacket.nxdomain(payload) else forward(payload, upstream) ?: return
      synchronized(output) { output.write(DnsPacket.reply(q, answer)) }
    } catch (e: Exception) {
      // drop this one question; the app will simply retry
    }
  }

  private fun forward(payload: ByteArray, upstream: List<InetAddress>): ByteArray? {
    for (server in upstream) {
      val s = DatagramSocket()
      try {
        protect(s)
        s.soTimeout = 3500
        s.send(DatagramPacket(payload, payload.size, server, 53))
        val buf = ByteArray(4096)
        val r = DatagramPacket(buf, buf.size)
        s.receive(r)
        return buf.copyOf(r.length)
      } catch (e: Exception) {
        // try the next server
      } finally {
        s.close()
      }
    }
    return null
  }

  private fun stopVpn() {
    running = false
    try { tun?.close() } catch (e: Exception) { /* ignore */ }
    tun = null
    stopSelf()
  }

  override fun onDestroy() {
    running = false
    try { tun?.close() } catch (e: Exception) { /* ignore */ }
    pool.shutdownNow()
    super.onDestroy()
  }

  override fun onRevoke() {
    stopVpn()
    super.onRevoke()
  }
}

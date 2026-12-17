package expo.modules.diablolink

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** mDNS (Bonjour-style) announcing and looking, as a backup when plain broadcasts are blocked. The announcement carries no name, only a port. */
object Mdns {
  private const val TYPE = "_diablo._tcp."
  private var regListener: NsdManager.RegistrationListener? = null

  @Synchronized fun register(ctx: Context) {
    if (regListener != null) return
    try {
      val nsd = ctx.applicationContext.getSystemService(Context.NSD_SERVICE) as NsdManager
      val info = NsdServiceInfo().apply { serviceName = "Diablo-" + LinkConfig.randomHex(3); serviceType = TYPE; port = if (LinkServer.port > 0) LinkServer.port else LinkServer.TCP_PORT }
      val l = object : NsdManager.RegistrationListener {
        override fun onServiceRegistered(i: NsdServiceInfo) {}
        override fun onRegistrationFailed(i: NsdServiceInfo, e: Int) { regListener = null }
        override fun onServiceUnregistered(i: NsdServiceInfo) {}
        override fun onUnregistrationFailed(i: NsdServiceInfo, e: Int) {}
      }
      regListener = l
      nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, l)
    } catch (e: Exception) { regListener = null }
  }

  @Synchronized fun unregister(ctx: Context) {
    val l = regListener ?: return
    regListener = null
    try { (ctx.applicationContext.getSystemService(Context.NSD_SERVICE) as NsdManager).unregisterService(l) } catch (e: Exception) {}
  }

  /** Looks for Diablo announcements for a couple of seconds. Returns host/port pairs (not this phone). */
  fun find(ctx: Context, waitMs: Long = 2500): List<Pair<String, Int>> {
    val out = java.util.concurrent.CopyOnWriteArrayList<Pair<String, Int>>()
    val mine = try { java.net.NetworkInterface.getNetworkInterfaces().toList().flatMap { it.inetAddresses.toList() }.mapNotNull { it.hostAddress }.toSet() } catch (e: Exception) { emptySet() }
    val nsd = try { ctx.applicationContext.getSystemService(Context.NSD_SERVICE) as NsdManager } catch (e: Exception) { return out }
    val found = java.util.concurrent.LinkedBlockingQueue<NsdServiceInfo>()
    val disc = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(t: String) {}
      override fun onServiceFound(i: NsdServiceInfo) { found.add(i) }
      override fun onServiceLost(i: NsdServiceInfo) {}
      override fun onDiscoveryStopped(t: String) {}
      override fun onStartDiscoveryFailed(t: String, e: Int) {}
      override fun onStopDiscoveryFailed(t: String, e: Int) {}
    }
    try { nsd.discoverServices(TYPE, NsdManager.PROTOCOL_DNS_SD, disc) } catch (e: Exception) { return out }
    val end = System.currentTimeMillis() + waitMs
    try {
      while (System.currentTimeMillis() < end) {
        val i = found.poll(200, TimeUnit.MILLISECONDS) ?: continue
        val done = CountDownLatch(1)
        // Android resolves one at a time.
        try {
          nsd.resolveService(i, object : NsdManager.ResolveListener {
            override fun onResolveFailed(s: NsdServiceInfo, e: Int) { done.countDown() }
            override fun onServiceResolved(s: NsdServiceInfo) {
              val h = s.host?.hostAddress
              if (h != null && h !in mine && Regex("^\\d{1,3}(\\.\\d{1,3}){3}$").matches(h)) out.add(Pair(h, s.port))
              done.countDown()
            }
          })
          done.await(1200, TimeUnit.MILLISECONDS)
        } catch (e: Exception) {}
      }
    } finally { try { nsd.stopServiceDiscovery(disc) } catch (e: Exception) {} }
    return out.distinct()
  }
}

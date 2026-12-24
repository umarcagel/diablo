package expo.modules.diablolink

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

/** Keeps the private connection to the user's own phone alive in the background, with a visible notification the user can stop. */
class LinkService : Service() {
  companion object {
    const val ACTION_START = "expo.modules.diablolink.START"
    const val ACTION_STOP = "expo.modules.diablolink.STOP"
    const val ACTION_STOP_RING = "expo.modules.diablolink.STOP_RING"
    const val ACTION_SEND_OFFER = "expo.modules.diablolink.SEND_OFFER"
    const val CHANNEL = "diablo-link-quiet"
    const val NOTIFICATION_ID = 7201

    fun build(ctx: Context): Notification {
      val launch = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
      val open = if (launch != null) PendingIntent.getActivity(ctx, 0, launch, PendingIntent.FLAG_IMMUTABLE) else null
      val b = NotificationCompat.Builder(ctx, CHANNEL)
        .setSmallIcon(ctx.applicationInfo.icon)
        .setContentTitle(if (Ringer.ringing) "Your other phone is looking for this phone" else if (Xfer.active) (if (Xfer.dir == "receive") "Receiving " else "Sending ") + Xfer.name else "Diablo is connected")
        .setContentText(if (Ringer.ringing) "Ringing now" else if (Xfer.active) xferLine() else "Your phones and PC can share with this phone")
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setPriority(NotificationCompat.PRIORITY_MIN)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      if (Xfer.active && !Ringer.ringing) {
        val t = Xfer.total
        if (t > 0) b.setProgress(100, ((Xfer.done.get() * 100) / t).toInt().coerceIn(0, 100), false) else b.setProgress(0, 0, true)
      }
      if (open != null) b.setContentIntent(open)
      if (Ringer.ringing) b.addAction(0, "Stop ringing", pending(ctx, ACTION_STOP_RING, 1))
      return b.build()
    }

    private fun xferLine(): String {
      val t = Xfer.total
      val who = if (Xfer.who.isBlank()) "" else (if (Xfer.dir == "receive") "from " else "to ") + Xfer.who + " · "
      return if (t > 0) who + ((Xfer.done.get() * 100) / t).coerceIn(0, 100) + "% of " + Fmt.size(t) else who + Fmt.size(Xfer.done.get())
    }

    fun pending(ctx: Context, action: String, code: Int): PendingIntent =
      PendingIntent.getService(ctx, code, Intent(ctx, LinkService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun refresh(ctx: Context) {
      try { (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, build(ctx.applicationContext)) } catch (e: Exception) {}
    }
  }

  private var netCb: android.net.ConnectivityManager.NetworkCallback? = null
  private var apReceiver: android.content.BroadcastReceiver? = null
  private val kickHandler = android.os.Handler(android.os.Looper.getMainLooper())
  private val kickRun = Runnable { LinkQueue.retry(applicationContext, "") }
  /** Wi-Fi or a hotspot came, went or changed. Wait a few seconds (it often flickers), then look for the other phone and send what is waiting. */
  private fun kick() { kickHandler.removeCallbacks(kickRun); kickHandler.postDelayed(kickRun, 3000) }
  private fun watchNetwork() {
    if (netCb != null) return
    try {
      val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
      val cb = object : android.net.ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: android.net.Network) { kick() }
        override fun onLost(network: android.net.Network) { kick() }
        override fun onLinkPropertiesChanged(network: android.net.Network, lp: android.net.LinkProperties) { kick() }
      }
      cm.registerNetworkCallback(android.net.NetworkRequest.Builder().build(), cb)
      netCb = cb
    } catch (e: Exception) {}
    // This phone's own hotspot being switched on or off does not always raise a network callback.
    try {
      val rc = object : android.content.BroadcastReceiver() { override fun onReceive(c: Context?, i: Intent?) { kick() } }
      val f = android.content.IntentFilter().also { it.addAction("android.net.wifi.WIFI_AP_STATE_CHANGED"); it.addAction("android.net.conn.TETHER_STATE_CHANGED"); it.addAction(android.net.wifi.WifiManager.WIFI_STATE_CHANGED_ACTION) }
      androidx.core.content.ContextCompat.registerReceiver(this, rc, f, androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED)
      apReceiver = rc
    } catch (e: Exception) {}
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    LinkConfig.init(this)
    if (Build.VERSION.SDK_INT >= 26) {
      (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).createNotificationChannel(NotificationChannel(CHANNEL, "Diablo connection", NotificationManager.IMPORTANCE_MIN))
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val n = build(this)
    try {
      // 1 shl 30 is the "special use" service type (Android 14).
      if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIFICATION_ID, n, 1 shl 30) else startForeground(NOTIFICATION_ID, n)
    } catch (e: Exception) {}
    when (intent?.action) {
      ACTION_STOP -> {
        // Only used when the last device is removed or pairing ends with nothing paired; a paired device keeps the connection on.
        if (LinkConfig.on()) { LinkServer.start(this); PcServer.start(this); LinkQueue.start(this); return START_STICKY }
        Ringer.stop(this)
        LinkServer.stop()
        PcServer.stop()
        LinkQueue.stop()
        stopSelf()
        return START_NOT_STICKY
      }
      ACTION_STOP_RING -> Ringer.stop(this)
      ACTION_SEND_OFFER -> {
        val pid = intent.getStringExtra("pid") ?: ""
        val path = intent.getStringExtra("path") ?: ""
        val f = java.io.File(path)
        if (pid.isNotBlank() && f.isFile) {
          LinkQueue.addFile(this, pid, path, f.name, f.length(), "", f.lastModified(), "u" + LinkConfig.randomHex(15))
          LinkLog.add("queued", f.name, LinkConfig.peerName(pid))
        }
        try { (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(intent.getIntExtra("nid", 0)) } catch (e: Exception) {}
        LinkQueue.checkSoon()
      }
      else -> {
        // A restart by Android has no intent: only come back if the user left it on.
        if (intent == null && !LinkConfig.on()) { stopSelf(); return START_NOT_STICKY }
        LinkServer.start(this)
        PcServer.start(this)
        LinkQueue.start(this)
        Mdns.register(this)
        watchNetwork()
        NewFileWatcher.start(this)
        startTicker()
      }
    }
    return START_STICKY
  }

  private val tickHandler = android.os.Handler(android.os.Looper.getMainLooper())
  private var ticking = false
  private var wasActive = false
  private var tickCount = 0
  /** While a file is moving, keep the notification's progress bar up to date. */
  private fun startTicker() {
    if (ticking) return
    ticking = true
    tickHandler.post(object : Runnable {
      override fun run() {
        if (!ticking) return
        NativeLog.flushRanges(applicationContext, false)
        val active = Xfer.active
        if (active || wasActive) refresh(applicationContext)
        wasActive = active
        // Quiet self-repair: if the listener stopped while a device is paired, start it again.
        tickCount++
        if (tickCount % 20 == 0 && LinkConfig.on() && !LinkServer.isRunning()) {
          try { LinkServer.start(applicationContext); PcServer.start(applicationContext); LinkQueue.start(applicationContext) } catch (e: Exception) {}
        }
        tickHandler.postDelayed(this, 1000)
      }
    })
  }

  /** Swiping Diablo away from recent apps must not end the connection. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    if (LinkConfig.on()) {
      try { androidx.core.content.ContextCompat.startForegroundService(this, Intent(this, LinkService::class.java).setAction(ACTION_START)) } catch (e: Exception) {}
    }
    super.onTaskRemoved(rootIntent)
  }

  override fun onDestroy() {
    NativeLog.flushRanges(this, true)
    NativeLog.add(this, "connection", "device", true, "The connection service stopped")
    ticking = false
    NewFileWatcher.stop(this)
    try { netCb?.let { (getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager).unregisterNetworkCallback(it) } } catch (e: Exception) {}
    netCb = null
    try { apReceiver?.let { unregisterReceiver(it) } } catch (e: Exception) {}
    apReceiver = null
    kickHandler.removeCallbacks(kickRun)
    Mdns.unregister(this)
    LinkServer.stop()
    PcServer.stop()
    super.onDestroy()
  }
}

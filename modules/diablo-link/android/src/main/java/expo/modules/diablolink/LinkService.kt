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
    const val CHANNEL = "diablo-link-quiet"
    const val NOTIFICATION_ID = 7201

    fun build(ctx: Context): Notification {
      val launch = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
      val open = if (launch != null) PendingIntent.getActivity(ctx, 0, launch, PendingIntent.FLAG_IMMUTABLE) else null
      val b = NotificationCompat.Builder(ctx, CHANNEL)
        .setSmallIcon(ctx.applicationInfo.icon)
        .setContentTitle(if (Ringer.ringing) "Your other phone is looking for this phone" else "Diablo is connected")
        .setContentText(if (Ringer.ringing) "Ringing now" else "Your phones and PC can share with this phone")
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setPriority(NotificationCompat.PRIORITY_MIN)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      if (open != null) b.setContentIntent(open)
      if (Ringer.ringing) b.addAction(0, "Stop ringing", pending(ctx, ACTION_STOP_RING, 1))
      b.addAction(0, "Turn off", pending(ctx, ACTION_STOP, 2))
      return b.build()
    }

    private fun pending(ctx: Context, action: String, code: Int): PendingIntent =
      PendingIntent.getService(ctx, code, Intent(ctx, LinkService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun refresh(ctx: Context) {
      try { (ctx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, build(ctx.applicationContext)) } catch (e: Exception) {}
    }
  }

  private var netCb: android.net.ConnectivityManager.NetworkCallback? = null
  /** When Wi-Fi or a hotspot appears or changes, try the waiting items straight away. */
  private fun watchNetwork() {
    if (netCb != null) return
    try {
      val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
      val cb = object : android.net.ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: android.net.Network) { LinkQueue.retry(applicationContext, "") }
      }
      cm.registerNetworkCallback(android.net.NetworkRequest.Builder().build(), cb)
      netCb = cb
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
        LinkConfig.setOn(false)
        Ringer.stop(this)
        LinkServer.stop()
        PcServer.stop()
        LinkQueue.stop()
        stopSelf()
        return START_NOT_STICKY
      }
      ACTION_STOP_RING -> Ringer.stop(this)
      else -> {
        // A restart by Android has no intent: only come back if the user left it on.
        if (intent == null && !LinkConfig.on()) { stopSelf(); return START_NOT_STICKY }
        LinkServer.start(this)
        PcServer.start(this)
        LinkQueue.start(this)
        watchNetwork()
      }
    }
    return START_STICKY
  }

  override fun onDestroy() {
    try { netCb?.let { (getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager).unregisterNetworkCallback(it) } } catch (e: Exception) {}
    netCb = null
    LinkServer.stop()
    PcServer.stop()
    super.onDestroy()
  }
}

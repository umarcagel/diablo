package expo.modules.diabloalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/** Runs the morning briefing, evening look-ahead and "Listen" as a foreground service, so Android lets the speech finish. */
class BriefService : Service() {
  companion object {
    const val CHANNEL = "diablo_briefing_speak"
    const val NOTIFICATION_ID = 7310
    const val EXTRA_KIND = "kind"
    const val EXTRA_TEXT = "text"

    /** Starts the service; returns false when Android refuses (the caller then falls back to a plain background thread). */
    fun start(c: Context, kind: String, text: String = ""): Boolean {
      return try {
        val i = Intent(c, BriefService::class.java).putExtra(EXTRA_KIND, kind).putExtra(EXTRA_TEXT, text)
        ContextCompat.startForegroundService(c, i)
        true
      } catch (e: Throwable) {
        false
      }
    }
  }

  private var running = false

  override fun onBind(intent: Intent?): IBinder? = null

  private fun note(title: String): Notification {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
      val ch = NotificationChannel(CHANNEL, "Diablo spoken briefing", NotificationManager.IMPORTANCE_LOW)
      ch.setSound(null, null)
      nm.createNotificationChannel(ch)
    }
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_dialog_info)
      .setContentTitle(title)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOngoing(true)
      .build()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val kind = intent?.getStringExtra(EXTRA_KIND) ?: "brief"
    val text = intent?.getStringExtra(EXTRA_TEXT) ?: ""
    NativeLog.add(applicationContext, "Briefing", "alarm", true, if (kind == "evening") "The evening look-ahead was read out." else "The morning briefing was read out.")
    val n = note(if (kind == "evening") "Diablo evening look-ahead" else "Diablo briefing")
    try {
      if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) else startForeground(NOTIFICATION_ID, n)
    } catch (e: Throwable) {
      stopSelf()
      return START_NOT_STICKY
    }
    if (running) return START_NOT_STICKY
    running = true
    val app = applicationContext
    val lock = try { (getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "diablo:brief").also { it.acquire(3 * 60_000L) } } catch (e: Throwable) { null }
    Thread {
      try {
        when (kind) {
          "brief" -> Scout.brief(app)
          "evening" -> Scout.evening(app)
          "listen", "test" -> Scout.speakBlocking(app, text)
        }
      } catch (e: Throwable) {
      } finally {
        try { if (lock?.isHeld == true) lock.release() } catch (e: Throwable) { }
        running = false
        stopForeground(true)
        stopSelf()
      }
    }.start()
    return START_NOT_STICKY
  }
}

package expo.modules.diabloalarm

import android.app.ActivityManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.json.JSONObject

/**
 * Optional "keep Diablo ready" service. It does no work at all: it only holds a small silent notification so
 * Android treats the app as in use and restarts it if the system (not the user) ends it. Alarms themselves
 * never depend on it. It cannot survive the user's Force stop, which Android forbids for every app.
 */
class KeepAliveService : Service() {
  companion object {
    private const val CHANNEL = "diablo_keep_ready"
    private const val ID = 7002
    private const val PREFS = "diablo_ai_keepalive"

    fun enabled(c: Context): Boolean = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("on", false)

    fun set(c: Context, on: Boolean) {
      c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("on", on).apply()
      if (on) startIfEnabled(c) else c.stopService(Intent(c, KeepAliveService::class.java))
    }

    fun startIfEnabled(c: Context) {
      if (!enabled(c)) return
      try {
        androidx.core.content.ContextCompat.startForegroundService(c, Intent(c, KeepAliveService::class.java))
      } catch (e: Exception) {
        // Android refused to start it right now; it will be tried again next time Diablo opens
      }
    }

    /** The most recent reason Android ended Diablo's process, so the app can say "you force-stopped me". */
    fun lastExit(c: Context): String {
      val o = JSONObject()
      try {
        if (Build.VERSION.SDK_INT >= 30) {
          val am = c.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
          val last = am.getHistoricalProcessExitReasons(c.packageName, 0, 1).firstOrNull()
          if (last != null) {
            o.put("ts", last.timestamp)
            o.put("reason", when (last.reason) {
              android.app.ApplicationExitInfo.REASON_USER_REQUESTED -> "force_stop"
              android.app.ApplicationExitInfo.REASON_LOW_MEMORY -> "low_memory"
              android.app.ApplicationExitInfo.REASON_CRASH, android.app.ApplicationExitInfo.REASON_CRASH_NATIVE -> "crash"
              else -> "other"
            })
          }
        }
      } catch (e: Exception) {
        // unknown
      }
      return o.toString()
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!enabled(this)) {
      stopSelf()
      return START_NOT_STICKY
    }
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) {
      val ch = NotificationChannel(CHANNEL, "Diablo AI is ready", NotificationManager.IMPORTANCE_MIN)
      ch.setShowBadge(false)
      ch.setSound(null, null)
      ch.enableVibration(false)
      nm.createNotificationChannel(ch)
    }
    val open = PendingIntent.getActivity(this, 5, packageManager.getLaunchIntentForPackage(packageName) ?: Intent(), PendingIntent.FLAG_IMMUTABLE)
    val n: Notification = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setContentTitle("Diablo AI is ready")
      .setContentText("Your alarms and reminders are looked after.")
      .setPriority(NotificationCompat.PRIORITY_MIN)
      .setOngoing(true)
      .setContentIntent(open)
      .build()
    try {
      if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(ID, n)
    } catch (e: Exception) {
      stopSelf()
      return START_NOT_STICKY
    }
    return START_STICKY
  }
}

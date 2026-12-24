package expo.modules.diablolink

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.net.TrafficStats
import android.text.SpannableString
import android.text.Spanned
import android.text.style.StyleSpan
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.graphics.drawable.IconCompat

/** Shows the internet speed (upload plus download) as a small number in the status bar and keeps the daily data record. */
class MeterService : Service() {
  companion object {
    const val CHANNEL = "diablo-meter-top"
    const val BAR_CHANNEL = "diablo-meter-bar"
    const val ALERT_CHANNEL = "diablo-meter-alert-s"
    const val ID = 7301
    const val ALERT_ID = 7302

    fun start(c: Context) {
      try { androidx.core.content.ContextCompat.startForegroundService(c, Intent(c, MeterService::class.java)) } catch (e: Throwable) {}
    }
    fun stop(c: Context) { try { c.stopService(Intent(c, MeterService::class.java)) } catch (e: Throwable) {} }
  }

  private val h = Handler(Looper.getMainLooper())
  private var lastRx = -1L; private var lastTx = -1L; private var lastMr = -1L; private var lastMt = -1L
  private var lastAt = 0L
  private var lastFlush = 0L
  private val pending = LongArray(4)
  private var shownSpeed = -1L
  private val recent = java.util.ArrayDeque<Long>()   // the last few seconds, so a short burst of traffic stays readable
  private var running = false

  private val tick = object : Runnable {
    override fun run() {
      val awake = try { (getSystemService(Context.POWER_SERVICE) as PowerManager).isInteractive } catch (e: Throwable) { true }
      sample(awake)
      h.postDelayed(this, if (awake) 1000L else 30_000L)
    }
  }
  private val screen = object : BroadcastReceiver() {
    override fun onReceive(c: Context?, i: Intent?) { if (i?.action == Intent.ACTION_SHUTDOWN) { flush(); return }; if (i?.action == Intent.ACTION_SCREEN_OFF) SpeedOverlay.hide(this@MeterService); h.removeCallbacks(tick); h.post(tick) }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    if (Build.VERSION.SDK_INT >= 26) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Internet speed", NotificationManager.IMPORTANCE_DEFAULT).also { it.setShowBadge(false); it.setSound(null, null); it.enableVibration(false); it.enableLights(false) })
      nm.createNotificationChannel(NotificationChannel(ALERT_CHANNEL, "Data plan alerts", NotificationManager.IMPORTANCE_LOW))
      nm.createNotificationChannel(NotificationChannel(BAR_CHANNEL, "Internet speed (shown on the status bar)", NotificationManager.IMPORTANCE_MIN).also { it.setShowBadge(false); it.setSound(null, null); it.enableVibration(false); it.enableLights(false) })
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val n = notification("0", "Internet speed", "Waiting for traffic")
    try { if (Build.VERSION.SDK_INT >= 34) startForeground(ID, n, 1 shl 30) else startForeground(ID, n) } catch (e: Throwable) {}
    if (!running) {
      running = true
      try { registerReceiver(screen, IntentFilter().also { it.addAction(Intent.ACTION_SCREEN_ON); it.addAction(Intent.ACTION_SCREEN_OFF); it.addAction(Intent.ACTION_SHUTDOWN) }) } catch (e: Throwable) {}
      h.post(tick)
    }
    return START_STICKY
  }

  override fun onDestroy() {
    running = false
    h.removeCallbacks(tick)
    SpeedOverlay.hide(this)
    try { unregisterReceiver(screen) } catch (e: Throwable) {}
    flush()
    super.onDestroy()
  }

  private fun counter(v: Long) = if (v < 0) 0L else v

  private fun sample(awake: Boolean) {
    val now = SystemClock.elapsedRealtime()
    val rx = counter(TrafficStats.getTotalRxBytes()); val tx = counter(TrafficStats.getTotalTxBytes())
    val mr = counter(TrafficStats.getMobileRxBytes()); val mt = counter(TrafficStats.getMobileTxBytes())
    if (lastRx >= 0) {
      // After a restart the counters begin again at zero: then what we see is all new.
      val dr = if (rx >= lastRx) rx - lastRx else rx
      val dt = if (tx >= lastTx) tx - lastTx else tx
      val dmr = (if (mr >= lastMr) mr - lastMr else mr).coerceAtMost(dr)
      val dmt = (if (mt >= lastMt) mt - lastMt else mt).coerceAtMost(dt)
      pending[0] += dr - dmr; pending[1] += dt - dmt; pending[2] += dmr; pending[3] += dmt
      val secs = ((now - lastAt) / 1000.0).coerceAtLeast(0.5)
      val bps = ((dr + dt) / secs).toLong()
      if (awake) {
        Meter.pushLive((dr / secs).toLong(), (dt / secs).toLong())
        shownSpeed = bps
        show(bps, (dr / secs).toLong(), (dt / secs).toLong())
        recent.addLast(bps); while (recent.size > 3) recent.removeFirst()
        SpeedOverlay.show(this, Meter.bar(recent.maxOrNull() ?: bps))
      }
    }
    lastRx = rx; lastTx = tx; lastMr = mr; lastMt = mt; lastAt = now
    if (!awake || now - lastFlush > 30_000) flush()
  }

  private fun flush() {
    lastFlush = SystemClock.elapsedRealtime()
    if (pending.all { it == 0L }) return
    Meter.add(this, pending.copyOf())
    for (i in 0..3) pending[i] = 0
    try {
      MeterWidget.update(this)
      val level = Meter.alertLevel(this)
      if (level > 0) alert(level)
    } catch (e: Throwable) {}
  }

  private fun alert(level: Int) {
    val p = Meter.plan(this)
    val used = Meter.planUsed(this, p)
    val text = if (level >= 100) "You have used your data plan: ${Meter.bytes(used)} of ${Meter.bytes(p.optLong("limit"))}." else "You have used 80% of your data plan: ${Meter.bytes(used)} of ${Meter.bytes(p.optLong("limit"))}."
    val b = NotificationCompat.Builder(this, ALERT_CHANNEL).setSmallIcon(applicationInfo.icon).setContentTitle(if (level >= 100) "Data plan used up" else "Data plan almost used").setContentText(text).setAutoCancel(true).setContentIntent(open())
    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(ALERT_ID, b.build())
    NativeLog.add(this, "data-plan", "phone", true, text)
  }

  private fun open(): PendingIntent? {
    val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return null
    return PendingIntent.getActivity(this, 1, launch, PendingIntent.FLAG_IMMUTABLE)
  }

  private fun show(bps: Long, rx: Long, tx: Long) {
    val t = Meter.today(this)
    val body: String? = if (Meter.details(this)) "Today: Wi-Fi ${Meter.bytes(t[0] + t[1])} · Mobile ${Meter.bytes(t[2] + t[3])}" else null
    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(ID, notification(Meter.bar(recent.maxOrNull() ?: bps), "↓ ${Meter.speed(rx)}   ↑ ${Meter.speed(tx)}", body))
  }

  private fun notification(iconText: String, title: String, text: String?): Notification {
    val bold = SpannableString(title); bold.setSpan(StyleSpan(Typeface.BOLD), 0, title.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    val tap = PendingIntent.getActivity(this, 2, Intent(this, MeterTapActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
    // When the number is drawn on the status bar itself, the notification shows no icon there and stays minimal.
    val bar = SpeedOverlay.active(this)
    val icon = if (bar) IconCompat.createWithBitmap(Bitmap.createBitmap(96, 96, Bitmap.Config.ARGB_8888)) else IconCompat.createWithBitmap(textIcon(iconText))
    val b = NotificationCompat.Builder(this, if (bar) BAR_CHANNEL else CHANNEL)
      .setSmallIcon(icon)
      .setContentTitle(bold)
      .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setSilent(true)
      .setSortKey("0")
      .setPriority(if (bar) NotificationCompat.PRIORITY_MIN else NotificationCompat.PRIORITY_DEFAULT).setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setContentIntent(tap)
    if (text != null) b.setContentText(text)
    return b.build()
  }

  /** The speed as the status-bar icon: big white number with a small unit letter under it (Android tints it). */
  private fun textIcon(text: String): Bitmap {
    val size = 96
    val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val c = Canvas(bmp)
    val face = try { Typeface.create("sans-serif-condensed", Typeface.BOLD) } catch (e: Throwable) { Typeface.DEFAULT_BOLD }
    val p = Paint(Paint.ANTI_ALIAS_FLAG).also { it.color = Color.WHITE; it.typeface = face; it.textAlign = Paint.Align.CENTER }
    val unit = text.takeLastWhile { it.isLetter() }
    val num = text.dropLast(unit.length).ifEmpty { text }
    if (unit.isEmpty() || num == text) {
      var s = 92f; p.textSize = s
      while (p.measureText(text) > size - 2 && s > 20f) { s -= 2f; p.textSize = s }
      c.drawText(text, size / 2f, size / 2f - (p.ascent() + p.descent()) / 2f, p)
      return bmp
    }
    var s = 70f; p.textSize = s
    while (p.measureText(num) > size - 2 && s > 20f) { s -= 2f; p.textSize = s }
    c.drawText(num, size / 2f, 66f - p.descent(), p)
    p.textSize = 34f
    c.drawText(unit, size / 2f, 94f - p.descent(), p)
    return bmp
  }
}

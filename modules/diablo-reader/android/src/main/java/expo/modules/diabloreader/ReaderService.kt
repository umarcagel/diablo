package expo.modules.diabloreader

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.app.NotificationCompat
import java.util.Locale

/**
 * Reads text aloud with the phone's own voice, in the background (screen off is fine).
 * No AI is involved: the text never leaves the phone while it is being read.
 */
class ReaderService : Service() {
  companion object {
    const val ACTION_START = "expo.modules.diabloreader.START"
    const val ACTION_PAUSE = "expo.modules.diabloreader.PAUSE"
    const val ACTION_RESUME = "expo.modules.diabloreader.RESUME"
    const val ACTION_STOP = "expo.modules.diabloreader.STOP"
    const val ACTION_BACK = "expo.modules.diabloreader.BACK"
    const val ACTION_FORWARD = "expo.modules.diabloreader.FORWARD"
    const val ACTION_FASTER = "expo.modules.diabloreader.FASTER"
    const val ACTION_SLOWER = "expo.modules.diabloreader.SLOWER"
    const val CHANNEL = "diablo-reader"
    const val NOTIFICATION_ID = 7101
  }

  private val handler = Handler(Looper.getMainLooper())
  private var tts: TextToSpeech? = null
  private var ready = false
  private var wantSpeak = false
  private var generation = 0
  private var wake: PowerManager.WakeLock? = null
  private var focusRequest: AudioFocusRequest? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    ReaderState.loadRate(this)
    ensureChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Android requires the foreground notification quickly after startForegroundService.
    startForegroundCompat(buildNotification())
    when (intent?.action) {
      ACTION_START, ACTION_RESUME -> play()
      ACTION_PAUSE -> pause()
      ACTION_STOP -> stopAll()
      ACTION_BACK -> jump(-1)
      ACTION_FORWARD -> jump(1)
      ACTION_FASTER -> changeRate(0.15f)
      ACTION_SLOWER -> changeRate(-0.15f)
    }
    return START_NOT_STICKY
  }

  private fun ensureTts() {
    if (tts != null) return
    tts = TextToSpeech(applicationContext) { status ->
      handler.post {
        if (status == TextToSpeech.SUCCESS) {
          try {
            val t = tts ?: return@post
            val r = t.setLanguage(Locale.getDefault())
            if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) t.setLanguage(Locale.US)
            t.setAudioAttributes(
              AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
            )
            t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
              override fun onStart(utteranceId: String?) {}
              override fun onDone(utteranceId: String?) { handler.post { spoken(utteranceId) } }
              @Deprecated("Deprecated in Java")
              override fun onError(utteranceId: String?) { handler.post { spoken(utteranceId, failed = true) } }
            })
            ready = true
          } catch (e: Exception) {
            ready = false
          }
          if (wantSpeak) speakCurrent()
        } else {
          ReaderState.playing = false
          refreshNotification()
        }
      }
    }
  }

  private fun play() {
    if (ReaderState.chunks.isEmpty()) { stopAll(); return }
    ReaderState.active = true
    ReaderState.playing = true
    wantSpeak = true
    acquireWake()
    requestFocus()
    ensureTts()
    if (ready) speakCurrent()
    refreshNotification()
  }

  private fun pause() {
    wantSpeak = false
    generation++
    ReaderState.playing = false
    try { tts?.stop() } catch (e: Exception) {}
    ReaderState.savePosition(this)
    releaseWake()
    refreshNotification()
  }

  private fun stopAll() {
    wantSpeak = false
    generation++
    ReaderState.playing = false
    ReaderState.active = false
    try { tts?.stop() } catch (e: Exception) {}
    ReaderState.savePosition(this)
    abandonFocus()
    releaseWake()
    stopForegroundCompat()
    stopSelf()
  }

  private fun jump(delta: Int) {
    if (ReaderState.chunks.isEmpty()) return
    // "back" first goes to the start of this piece, a second tap goes to the previous one: keep it simple, one piece per tap.
    ReaderState.index = (ReaderState.index + delta).coerceIn(0, ReaderState.chunks.size - 1)
    ReaderState.savePosition(this)
    generation++
    try { tts?.stop() } catch (e: Exception) {}
    if (ReaderState.playing) speakCurrent()
    refreshNotification()
  }

  private fun changeRate(delta: Float) {
    ReaderState.rate = (ReaderState.rate + delta).coerceIn(0.5f, 2.0f)
    ReaderState.saveRate(this)
    if (ReaderState.playing) {
      generation++
      try { tts?.stop() } catch (e: Exception) {}
      speakCurrent()
    }
  }

  private fun speakCurrent() {
    val t = tts ?: return
    if (!ready || !wantSpeak) return
    val i = ReaderState.index
    if (i >= ReaderState.chunks.size) { finished(); return }
    try {
      t.setSpeechRate(ReaderState.rate)
      val id = "g$generation-c$i"
      t.speak(ReaderState.chunks[i], TextToSpeech.QUEUE_FLUSH, null, id)
    } catch (e: Exception) {
      ReaderState.playing = false
      refreshNotification()
    }
  }

  private fun spoken(utteranceId: String?, failed: Boolean = false) {
    if (utteranceId == null || !wantSpeak) return
    // ignore callbacks from pieces that were cancelled by pause, jump or rate change
    if (!utteranceId.startsWith("g$generation-")) return
    if (failed) { pause(); return }
    ReaderState.index += 1
    ReaderState.savePosition(this)
    if (ReaderState.index >= ReaderState.chunks.size) finished() else { speakCurrent(); refreshNotification() }
  }

  private fun finished() {
    ReaderState.index = 0
    ReaderState.savePosition(this)
    stopAll()
  }

  // --- audio focus: a phone call or another player pauses reading ----------------------
  private fun requestFocus() {
    val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (Build.VERSION.SDK_INT >= 26) {
      val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        .setOnAudioFocusChangeListener { change ->
          if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) handler.post { pause() }
        }.build()
      focusRequest = req
      am.requestAudioFocus(req)
    }
  }
  private fun abandonFocus() {
    val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    if (Build.VERSION.SDK_INT >= 26) focusRequest?.let { am.abandonAudioFocusRequest(it) }
    focusRequest = null
  }

  private fun acquireWake() {
    try {
      if (wake == null) {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "diablo:reader").apply { setReferenceCounted(false) }
      }
      if (wake?.isHeld == false) wake?.acquire(6 * 60 * 60 * 1000L)
    } catch (e: Exception) {}
  }
  private fun releaseWake() {
    try { if (wake?.isHeld == true) wake?.release() } catch (e: Exception) {}
  }

  // --- notification ----------------------------------------------------------------------
  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT >= 26) {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Diablo reading aloud", NotificationManager.IMPORTANCE_LOW))
    }
  }

  private fun servicePending(action: String, code: Int): PendingIntent {
    val i = Intent(this, ReaderService::class.java).setAction(action)
    return PendingIntent.getService(this, code, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun buildNotification(): Notification {
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val open = if (launch != null) PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE) else null
    val total = ReaderState.chunks.size
    val progress = if (total > 0) "${(ReaderState.index * 100 / total).coerceIn(0, 100)}% read" else ""
    val b = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(applicationInfo.icon)
      .setContentTitle(if (ReaderState.title.isNotEmpty()) ReaderState.title else "Diablo AI reading")
      .setContentText(if (ReaderState.playing) "Reading aloud · $progress" else "Paused · $progress")
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
    if (open != null) b.setContentIntent(open)
    b.addAction(0, "Back", servicePending(ACTION_BACK, 1))
    if (ReaderState.playing) b.addAction(0, "Pause", servicePending(ACTION_PAUSE, 2)) else b.addAction(0, "Play", servicePending(ACTION_RESUME, 3))
    b.addAction(0, "Next", servicePending(ACTION_FORWARD, 4))
    b.addAction(0, "Stop", servicePending(ACTION_STOP, 5))
    return b.build()
  }

  private fun refreshNotification() {
    try {
      val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      nm.notify(NOTIFICATION_ID, buildNotification())
    } catch (e: Exception) {}
  }

  private fun startForegroundCompat(n: Notification) {
    try {
      if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
      else startForeground(NOTIFICATION_ID, n)
    } catch (e: Exception) {}
  }

  @Suppress("DEPRECATION")
  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE) else stopForeground(true)
  }

  override fun onDestroy() {
    wantSpeak = false
    ReaderState.playing = false
    ReaderState.active = false
    try { tts?.stop(); tts?.shutdown() } catch (e: Exception) {}
    tts = null
    ready = false
    abandonFocus()
    releaseWake()
    super.onDestroy()
  }
}

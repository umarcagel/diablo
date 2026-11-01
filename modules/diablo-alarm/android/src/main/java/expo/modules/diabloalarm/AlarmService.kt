package expo.modules.diabloalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** What the lock-screen activity shows. */
object AlarmState {
  @Volatile var ringing: Boolean = false
  @Volatile var line: String = ""
  @Volatile var label: String = ""
  @Volatile var id: String = ""
}

/**
 * A soothing alarm: a soft chime and a calm, gradually louder spoken line, with one gentle
 * vibration pulse every five seconds. No looping siren.
 */
class AlarmService : Service() {
  companion object {
    const val ACTION_START = "diablo.ai.alarm.START"
    const val ACTION_STOP = "diablo.ai.alarm.STOP"
    const val ACTION_SNOOZE = "diablo.ai.alarm.SNOOZE"
    const val CHANNEL = "diablo_ai_alarm_ring"
    const val NOTIFICATION_ID = 7001
    const val GAP_AFTER_SPEECH_MS = 11_000L
    const val PULSE_EVERY_MS = 5_000L
    const val MAX_RING_MS = 10 * 60_000L
    const val SNOOZE_MS = 10 * 60_000L
  }

  private val handler = Handler(Looper.getMainLooper())
  private var tts: TextToSpeech? = null
  private var ttsReady = false
  private var chime: MediaPlayer? = null
  private var vibrator: Vibrator? = null
  private var lines: List<String> = emptyList()
  private var lineIndex = 0
  private var currentId = ""
  private var started = false

  private val pulseTick = object : Runnable {
    override fun run() {
      pulse()
      handler.postDelayed(this, PULSE_EVERY_MS)
    }
  }
  private val cycleTick = Runnable { cycle() }
  private val timeout = Runnable { finishRinging(false) }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> {
        finishRinging(false)
        return START_NOT_STICKY
      }
      ACTION_SNOOZE -> {
        finishRinging(true)
        return START_NOT_STICKY
      }
      else -> beginRinging(intent?.getStringExtra("id") ?: "")
    }
    return START_NOT_STICKY
  }

  private fun beginRinging(id: String) {
    if (started) cleanup()
    started = true
    currentId = id
    val alarm: JSONObject? = AlarmStore.get(this, id)
    val label = alarm?.optString("label", "") ?: ""
    lines = readLines(alarm)
    lineIndex = 0
    AlarmState.id = id
    AlarmState.label = label
    AlarmState.line = ""
    AlarmState.ringing = true

    startForegroundCompat(buildNotification(label))
    initTts()
    handler.post(pulseTick)
    handler.postDelayed(cycleTick, 1500)
    handler.postDelayed(timeout, MAX_RING_MS)
    // Show the lock-screen page directly when the phone allows it.
    try {
      startActivity(activityIntent().addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: Exception) {
      // the full-screen notification still covers this
    }
  }

  private fun readLines(alarm: JSONObject?): List<String> {
    val out = mutableListOf<String>()
    try {
      val arr = alarm?.optJSONArray("lines")
      if (arr != null) for (i in 0 until arr.length()) {
        val s = arr.optString(i, "").trim()
        if (s.isNotEmpty()) out.add(s)
      }
    } catch (e: Exception) {
      // use the default below
    }
    if (out.isEmpty()) {
      out.add("Good morning. It is time to wake up. Take a slow breath, and when you are ready, let us begin.")
      out.add("Still here. Whenever you are ready, gently sit up. The day is waiting for you.")
      out.add("A little more now. Please sit up and let your feet find the floor.")
    }
    return out
  }

  private fun activityIntent(): Intent =
    Intent(this, AlarmActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)

  private fun servicePending(action: String, code: Int): PendingIntent =
    PendingIntent.getService(this, code, Intent(this, AlarmService::class.java).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  private fun buildNotification(label: String): Notification {
    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) {
      val ch = NotificationChannel(CHANNEL, "Diablo AI alarm", NotificationManager.IMPORTANCE_HIGH)
      ch.setSound(null, null)
      ch.enableVibration(false)
      ch.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      nm.createNotificationChannel(ch)
    }
    val open = PendingIntent.getActivity(this, 1, activityIntent(), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val time = SimpleDateFormat("h:mm a", Locale.getDefault()).format(Date())
    return NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setContentTitle(if (label.isNotEmpty()) "Diablo AI · $label" else "Diablo AI alarm")
      .setContentText("It's $time. Tap to open.")
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setFullScreenIntent(open, true)
      .setContentIntent(open)
      .addAction(0, "Snooze 10 min", servicePending(ACTION_SNOOZE, 2))
      .addAction(0, "I'm up", servicePending(ACTION_STOP, 3))
      .build()
  }

  private fun startForegroundCompat(n: Notification) {
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, n)
    }
  }

  private fun initTts() {
    tts = TextToSpeech(this) { status ->
      if (status == TextToSpeech.SUCCESS) {
        try {
          tts?.language = Locale.getDefault()
          tts?.setSpeechRate(0.88f)
          tts?.setPitch(0.95f)
          tts?.setAudioAttributes(
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
          )
          tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) { handler.post { scheduleNextCycle() } }
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) { handler.post { scheduleNextCycle() } }
          })
          ttsReady = true
        } catch (e: Exception) {
          ttsReady = false
        }
      }
    }
  }

  private var melodyIndex = 0

  /** One round: a short original melody, then the spoken piece; the next round starts after the speech ends. */
  private fun cycle() {
    if (!started) return
    if (!ttsReady) {
      handler.postDelayed(cycleTick, 1200)
      return
    }
    if (!playMelody()) speakNext()
  }

  private fun scheduleNextCycle() {
    if (!started) return
    handler.removeCallbacks(cycleTick)
    handler.postDelayed(cycleTick, GAP_AFTER_SPEECH_MS)
  }

  private fun playMelody(): Boolean {
    return try {
      val names = arrayOf("wake_melody_1", "wake_melody_2", "wake_melody_3")
      val resId = resources.getIdentifier(names[melodyIndex % names.size], "raw", packageName)
      melodyIndex += 1
      if (resId == 0) return false
      val afd = resources.openRawResourceFd(resId)
      chime?.release()
      val vol = minOf(0.8f, 0.35f + 0.05f * lineIndex)
      chime = MediaPlayer().apply {
        setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
        setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
        afd.close()
        isLooping = false
        setVolume(vol, vol)
        setOnCompletionListener { handler.post { speakNext() } }
        setOnErrorListener { _, _, _ -> handler.post { speakNext() }; true }
        prepare()
        start()
      }
      true
    } catch (e: Exception) {
      false
    }
  }

  private fun speakNext() {
    val n = lines.size
    val i = lineIndex
    val pick = if (i < n) i else (n / 2) + (i - n) % maxOf(1, n - n / 2)
    val text = lines[minOf(pick, n - 1)]
    lineIndex += 1
    AlarmState.line = text
    // Starts quiet and rises a little each time, so waking is gradual.
    val volume = minOf(1.0f, 0.45f + 0.12f * i)
    val params = Bundle()
    params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume)
    params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_ALARM)
    try {
      tts?.speak(text, TextToSpeech.QUEUE_FLUSH, params, "diablo-line-$i")
    } catch (e: Exception) {
      // try again next cycle
    }
  }

  private fun playChime() {
    try {
      val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION) ?: return
      chime?.release()
      chime = MediaPlayer().apply {
        setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
        setDataSource(this@AlarmService, uri)
        isLooping = false
        setVolume(0.35f, 0.35f)
        prepare()
        start()
      }
    } catch (e: Exception) {
      // the voice alone is enough
    }
  }

  @Suppress("DEPRECATION")
  private fun pulse() {
    try {
      val v = vibrator ?: if (Build.VERSION.SDK_INT >= 31) {
        (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
      } else {
        getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
      }
      vibrator = v
      if (Build.VERSION.SDK_INT >= 26) {
        // One short, soft pulse (low amplitude).
        v.vibrate(VibrationEffect.createOneShot(220, 70))
      } else {
        v.vibrate(220)
      }
    } catch (e: Exception) {
      // vibration is optional
    }
  }

  private fun cleanup() {
    handler.removeCallbacksAndMessages(null)
    try { tts?.stop(); tts?.shutdown() } catch (e: Exception) {}
    tts = null
    ttsReady = false
    try { chime?.release() } catch (e: Exception) {}
    chime = null
    try { vibrator?.cancel() } catch (e: Exception) {}
  }

  @Suppress("DEPRECATION")
  private fun finishRinging(snooze: Boolean) {
    cleanup()
    started = false
    val id = currentId
    try {
      val a = AlarmStore.get(this, id)
      if (a != null) {
        if (snooze) {
          a.put("at", System.currentTimeMillis() + SNOOZE_MS)
          AlarmStore.upsert(this, a)
          AlarmScheduler.set(this, a)
        } else if (a.optString("repeat", "none") == "none") {
          AlarmStore.remove(this, id)
        }
      }
    } catch (e: Exception) {
      // ignore
    }
    AlarmState.ringing = false
    stopForeground(true)
    stopSelf()
  }

  override fun onDestroy() {
    cleanup()
    AlarmState.ringing = false
    super.onDestroy()
  }
}

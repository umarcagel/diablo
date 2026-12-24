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
import android.Manifest
import android.content.pm.PackageManager
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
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
  @Volatile var snoozeLeft: Boolean = true
  @Volatile var snoozeMinutes: Int = 10
  /** True while the lock-screen page is on screen (the microphone may only be used then). */
  @Volatile var visible: Boolean = false
}

/**
 * A talking alarm: a short melody, then a spoken line, getting louder and firmer each round.
 * The user picks the level (calm, firm, aggressive) and melody; one soft vibration pulse every
 * five seconds at every level. No looping siren.
 */
class AlarmService : Service() {
  companion object {
    const val ACTION_START = "diablo.ai.alarm.START"
    const val ACTION_STOP = "diablo.ai.alarm.STOP"
    const val ACTION_STOP_QUIET = "diablo.ai.alarm.STOP_QUIET"
    const val LISTEN_MS = 8_000L
    const val ACTION_SNOOZE = "diablo.ai.alarm.SNOOZE"
    const val CHANNEL = "diablo_ai_alarm_ring"
    const val NOTIFICATION_ID = 7001
    const val GAP_AFTER_SPEECH_MS = 7_000L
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
  private var briefingText = ""
  private var briefingMode = false
  private var recognizer: SpeechRecognizer? = null
  private var listening = false
  private val mutedStreams = mutableListOf<Int>()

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
      ACTION_STOP_QUIET -> {
        finishRinging(false)
        return START_NOT_STICKY
      }
      ACTION_STOP -> {
        NativeLog.add(applicationContext, "Alarm", "alarm", true, "The alarm was stopped.")
        dismissWithBriefing()
        return START_NOT_STICKY
      }
      ACTION_SNOOZE -> {
        NativeLog.add(applicationContext, "Alarm", "alarm", true, "The alarm was snoozed.")
        if (SnoozeRules.left(this, currentId)) finishRinging(true)
        return START_NOT_STICKY
      }
      else -> { NativeLog.add(applicationContext, "Alarm", "alarm", true, "An alarm started ringing."); beginRinging(intent?.getStringExtra("id") ?: "") }
    }
    return START_NOT_STICKY
  }

  private fun beginRinging(id: String) {
    if (started) cleanup()
    started = true
    currentId = id
    AlarmState.snoozeLeft = SnoozeRules.left(this, id)
    AlarmState.snoozeMinutes = SnoozeRules.minutes(this)
    val alarm: JSONObject? = AlarmStore.get(this, id)
    val label = alarm?.optString("label", "") ?: ""
    lines = readLines(alarm)
    briefingText = alarm?.optString("briefing", "")?.trim() ?: ""
    briefingMode = false
    lineIndex = 0
    intensity = AlarmStyle.intensity(this)
    melodyChoice = AlarmStyle.melody(this)
    melodyIndex = 0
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
      val hour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY)
      if (hour in 4..10) {
        out.add("Good morning. It is time to wake up. Take a slow breath, and when you are ready, let us begin.")
        out.add("Still here. Whenever you are ready, gently sit up. The day is waiting for you.")
        out.add("A little more now. Please sit up and let your feet find the floor.")
      } else {
        val greeting = if (hour in 5..11) "Good morning" else if (hour in 12..16) "Good afternoon" else if (hour >= 17) "Good evening" else "Hello"
        out.add("$greeting. This is your reminder. Whenever you are ready, please take a moment for it.")
        out.add("Still here. This reminder is waiting for you.")
        out.add("One more nudge. Please have a look at your reminder.")
      }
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
    val b = NotificationCompat.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
      .setContentTitle(if (label.isNotEmpty()) "Diablo AI · $label" else "Diablo AI alarm")
      .setContentText("It's $time. Tap to open.")
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setFullScreenIntent(open, true)
      .setContentIntent(open)
      .addAction(0, "I'm up", servicePending(ACTION_STOP, 3))
    if (AlarmState.snoozeLeft) b.addAction(0, "Snooze ${AlarmState.snoozeMinutes} min", servicePending(ACTION_SNOOZE, 2))
    return b.build()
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
          tts?.setSpeechRate(0.95f)
          tts?.setPitch(0.95f)
          tts?.setAudioAttributes(
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
          )
          tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) { handler.post { speechEnded(utteranceId) } }
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) { handler.post { speechEnded(utteranceId) } }
          })
          ttsReady = true
        } catch (e: Exception) {
          ttsReady = false
        }
      }
    }
  }

  private var melodyIndex = 0
  private var intensity = 1
  private var melodyChoice = 0

  // Per-level settings: calm keeps the original soft behaviour; firm and aggressive start louder, rise faster and leave shorter gaps.
  private fun gapMs() = when (intensity) { 0 -> GAP_AFTER_SPEECH_MS; 1 -> 5_000L; else -> 3_500L }
  private fun speechVolume(i: Int) = when (intensity) { 0 -> minOf(1.0f, 0.55f + 0.12f * i); 1 -> minOf(1.0f, 0.8f + 0.07f * i); else -> 1.0f }
  private fun melodyVolume(i: Int) = when (intensity) { 0 -> minOf(0.85f, 0.45f + 0.06f * i); 1 -> minOf(1.0f, 0.7f + 0.08f * i); else -> 1.0f }
  private fun speechRate(i: Int) = when (intensity) { 0 -> 0.95f; 1 -> minOf(1.1f, 1.0f + 0.02f * i); else -> minOf(1.3f, 1.05f + 0.04f * i) }
  private fun speechPitch(i: Int) = when (intensity) { 0 -> 0.95f; 1 -> 1.0f; else -> minOf(1.1f, 1.0f + 0.02f * i) }

  /** Gentle melodies 1-4, bright 5-8, urgent 9-12. A chosen melody always wins; the mix moves toward urgent as the ring goes on. */
  private fun melodyNumber(): Int {
    if (melodyChoice in 1..12) return melodyChoice
    val order = when (intensity) {
      0 -> intArrayOf(1, 2, 3, 4, 5, 8, 7)
      1 -> intArrayOf(5, 7, 8, 6, 9, 12, 10, 6, 9, 11)
      else -> intArrayOf(9, 12, 10, 11, 6, 9, 12, 10)
    }
    return order[melodyIndex % order.size]
  }

  /** One round: a short original melody, then the spoken piece; the next round starts after the speech ends. */
  private fun cycle() {
    if (!started) return
    if (!ttsReady) {
      handler.postDelayed(cycleTick, 1200)
      return
    }
    if (listening) stopListening() // the next round has begun
    if (!playMelody()) speakNext()
  }

  private fun speechEnded(utteranceId: String?) {
    if (!started) return
    if (utteranceId == "diablo-briefing") {
      finishRinging(false)
      return
    }
    if (briefingMode) return
    // Listen for "I'm up" / "snooze" in the quiet moment after the voice, then carry on.
    handler.removeCallbacks(cycleTick)
    handler.postDelayed({ startListening() }, if (intensity == 0) 1200L else 700L)
    handler.postDelayed(cycleTick, gapMs())
  }

  private fun muteBeeps() {
    try {
      val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
      for (stream in intArrayOf(AudioManager.STREAM_MUSIC, AudioManager.STREAM_NOTIFICATION, AudioManager.STREAM_SYSTEM)) {
        try {
          if (!am.isStreamMute(stream) && !mutedStreams.contains(stream)) {
            am.adjustStreamVolume(stream, AudioManager.ADJUST_MUTE, 0)
            mutedStreams.add(stream)
          }
        } catch (e: Exception) {
          // left alone
        }
      }
    } catch (e: Exception) {
      // ignore
    }
  }

  private fun unmuteBeeps() {
    try {
      val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
      for (stream in mutedStreams.toList()) {
        try { am.adjustStreamVolume(stream, AudioManager.ADJUST_UNMUTE, 0) } catch (e: Exception) {}
      }
    } catch (e: Exception) {
      // ignore
    }
    mutedStreams.clear()
  }

  private fun startListening() {
    if (!started || briefingMode || listening) return
    if (!AlarmState.visible) return
    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) return
    if (!SpeechRecognizer.isRecognitionAvailable(this)) return
    try {
      muteBeeps()
      val r = SpeechRecognizer.createSpeechRecognizer(this)
      recognizer = r
      listening = true
      r.setRecognitionListener(object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(rmsdB: Float) {}
        override fun onBufferReceived(buffer: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onPartialResults(partialResults: Bundle?) {}
        override fun onEvent(eventType: Int, params: Bundle?) {}
        override fun onError(error: Int) { handler.post { stopListening() } }
        override fun onResults(results: Bundle?) {
          val heard = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) ?: arrayListOf()
          handler.post {
            stopListening()
            handleHeard(heard)
          }
        }
      })
      val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
        putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
        putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
      }
      r.startListening(intent)
      handler.postDelayed({ stopListening() }, LISTEN_MS)
    } catch (e: Exception) {
      stopListening()
    }
  }

  private fun stopListening() {
    if (!listening && recognizer == null) return
    listening = false
    try { recognizer?.cancel(); recognizer?.destroy() } catch (e: Exception) {}
    recognizer = null
    unmuteBeeps()
  }

  private fun handleHeard(heard: List<String>) {
    if (!started || briefingMode) return
    for (raw in heard) {
      val t = raw.lowercase(Locale.getDefault()).replace(Regex("[.!?,]"), " ").trim()
      if (t.isEmpty()) continue
      if (Regex("\\b(snooze|five more|more minutes|later|sleep)\\b").containsMatchIn(t)) {
        if (SnoozeRules.left(this, currentId)) {
          finishRinging(true)
          return
        }
        continue
      }
      if (Regex("\\b(i'?m up|i am up|awake|stop|dismiss|turn it off|turn off|okay|good morning|got it|enough)\\b").containsMatchIn(t)) {
        dismissWithBriefing()
        return
      }
    }
  }

  /** "I'm up": stop the alarm sounds, then read a short morning briefing before closing. */
  private fun dismissWithBriefing() {
    if (!started || briefingMode) {
      if (!started) finishRinging(false)
      return
    }
    if (briefingText.isEmpty() || !ttsReady) {
      finishRinging(false)
      return
    }
    briefingMode = true
    stopListening()
    handler.removeCallbacks(cycleTick)
    handler.removeCallbacks(pulseTick)
    try { vibrator?.cancel() } catch (e: Exception) {}
    try { chime?.release() } catch (e: Exception) {}
    chime = null
    AlarmState.line = briefingText
    val params = Bundle()
    params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 0.8f)
    params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_ALARM)
    try {
      tts?.speak(briefingText, TextToSpeech.QUEUE_FLUSH, params, "diablo-briefing")
    } catch (e: Exception) {
      finishRinging(false)
    }
  }

  private fun playMelody(): Boolean {
    return try {
      val resId = resources.getIdentifier("wake_melody_" + melodyNumber(), "raw", packageName)
      melodyIndex += 1
      if (resId == 0) return false
      val afd = resources.openRawResourceFd(resId)
      chime?.release()
      val vol = melodyVolume(lineIndex)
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
    val volume = speechVolume(i)
    try { tts?.setSpeechRate(speechRate(i)); tts?.setPitch(speechPitch(i)) } catch (e: Exception) { /* keep the current voice */ }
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
    stopListening()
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
          a.put("at", System.currentTimeMillis() + SnoozeRules.minutes(this) * 60_000L)
          a.put("snoozed", a.optInt("snoozed", 0) + 1)
          AlarmStore.upsert(this, a)
          AlarmScheduler.set(this, a)
        } else if (a.optString("repeat", "none") == "none") {
          AlarmStore.remove(this, id)
        } else if (a.optInt("snoozed", 0) != 0) {
          a.put("snoozed", 0)
          AlarmStore.upsert(this, a)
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

package expo.modules.diablolink

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator

/** Rings loudly, even when the phone is on silent, so a lost phone can be found. Stops by itself after a minute. */
object Ringer {
  private val handler = Handler(Looper.getMainLooper())
  private var tone: Ringtone? = null
  private var oldVolume = -1
  @Volatile var ringing = false
  private var app: Context? = null

  /** One short buzz every second, driven from here, so nothing keeps buzzing once ringing stops. */
  private fun pulse() {
    val c = app ?: return
    if (!ringing) return
    try {
      val v = c.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
      v.vibrate(VibrationEffect.createOneShot(600, VibrationEffect.DEFAULT_AMPLITUDE))
    } catch (e: Exception) {}
    handler.postDelayed({ pulse() }, 1000)
  }

  private fun silenceVibration(c: Context) {
    try { (c.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator).cancel() } catch (e: Exception) {}
  }

  fun start(ctx: Context) {
    handler.post {
      try {
        if (ringing) return@post
        val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        oldVolume = am.getStreamVolume(AudioManager.STREAM_ALARM)
        am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0)
        val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        val t = RingtoneManager.getRingtone(ctx, uri)
        t.audioAttributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        if (Build.VERSION.SDK_INT >= 28) t.isLooping = true
        t.play()
        tone = t
        ringing = true
        app = ctx.applicationContext
        pulse()
        handler.postDelayed({ stop(ctx) }, 60000)
        LinkService.refresh(ctx)
      } catch (e: Exception) {
        ringing = false
      }
    }
  }

  fun stop(ctx: Context) {
    handler.post {
      try { tone?.stop() } catch (e: Exception) {}
      tone = null
      val was0 = ringing
      ringing = false
      handler.removeCallbacksAndMessages(null)
      silenceVibration(ctx)
      handler.postDelayed({ silenceVibration(ctx) }, 250)
      handler.postDelayed({ silenceVibration(ctx) }, 1200)
      ringing = was0
      try {
        if (oldVolume >= 0) (ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager).setStreamVolume(AudioManager.STREAM_ALARM, oldVolume, 0)
      } catch (e: Exception) {}
      oldVolume = -1
      val was = ringing
      ringing = false
      if (was) LinkService.refresh(ctx)
    }
  }
}

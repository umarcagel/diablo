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
        try {
          val v = ctx.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
          v.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 600, 400), 0))
        } catch (e: Exception) {}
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
      try { (ctx.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator).cancel() } catch (e: Exception) {}
      try {
        if (oldVolume >= 0) (ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager).setStreamVolume(AudioManager.STREAM_ALARM, oldVolume, 0)
      } catch (e: Exception) {}
      oldVolume = -1
      handler.removeCallbacksAndMessages(null)
      val was = ringing
      ringing = false
      if (was) LinkService.refresh(ctx)
    }
  }
}

package expo.modules.diabloalarm

import android.app.AlarmManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

class DiabloAlarmModule : Module() {
  private val mutedStreams = mutableSetOf<Int>()

  private fun ctx(): Context = appContext.reactContext ?: throw IllegalStateException("The app is not ready yet.")

  private fun openSettings(action: String, withPackage: Boolean) {
    val c = ctx()
    val intent = Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (withPackage) intent.data = Uri.parse("package:" + c.packageName)
    try {
      c.startActivity(intent)
    } catch (e: Exception) {
      val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      c.startActivity(fallback)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("DiabloAlarm")

    Function("canScheduleExact") {
      val am = ctx().getSystemService(Context.ALARM_SERVICE) as AlarmManager
      return@Function Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
    }

    Function("canUseFullScreen") {
      if (Build.VERSION.SDK_INT < 34) return@Function true
      val nm = ctx().getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      return@Function nm.canUseFullScreenIntent()
    }

    Function("openExactAlarmSettings") {
      openSettings("android.settings.REQUEST_SCHEDULE_EXACT_ALARM", true)
    }

    Function("openFullScreenSettings") {
      openSettings("android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT", true)
    }

    Function("openBatterySettings") {
      openSettings("android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS", true)
    }

    // json: {id, at, hour, minute, repeat, label, lines[]}
    AsyncFunction("schedule") { json: String ->
      val c = ctx()
      val alarm = JSONObject(json)
      try {
        AlarmStore.upsert(c, alarm)
        AlarmScheduler.set(c, alarm)
      } catch (e: SecurityException) {
        AlarmStore.remove(c, alarm.optString("id"))
        throw Exception("EXACT_ALARM_NOT_ALLOWED")
      }
      return@AsyncFunction true
    }

    AsyncFunction("cancel") { id: String ->
      val c = ctx()
      AlarmScheduler.cancel(c, id)
      AlarmStore.remove(c, id)
      return@AsyncFunction true
    }

    AsyncFunction("updateLines") { id: String, linesJson: String ->
      val c = ctx()
      val alarm = AlarmStore.get(c, id)
      if (alarm != null) {
        val parsed = org.json.JSONTokener(linesJson).nextValue()
        if (parsed is org.json.JSONObject) {
          alarm.put("lines", parsed.optJSONArray("lines") ?: JSONArray())
          alarm.put("briefing", parsed.optString("briefing", ""))
        } else {
          alarm.put("lines", JSONArray(linesJson))
        }
        AlarmStore.upsert(c, alarm)
      }
      return@AsyncFunction alarm != null
    }

    Function("stopRinging") {
      val c = ctx()
      c.startService(Intent(c, AlarmService::class.java).setAction(AlarmService.ACTION_STOP_QUIET))
    }

    // Android's speech recogniser plays "ding" sounds when it starts and stops. Silence those streams
    // while listening, and give them back afterwards (only the ones we muted).
    Function("muteBeeps") {
      val am = ctx().getSystemService(Context.AUDIO_SERVICE) as AudioManager
      for (stream in intArrayOf(AudioManager.STREAM_MUSIC, AudioManager.STREAM_NOTIFICATION, AudioManager.STREAM_SYSTEM)) {
        try {
          if (!am.isStreamMute(stream) && !mutedStreams.contains(stream)) {
            am.adjustStreamVolume(stream, AudioManager.ADJUST_MUTE, 0)
            mutedStreams.add(stream)
          }
        } catch (e: Exception) {
          // some phones refuse (Do Not Disturb rules); the beep is then simply left alone
        }
      }
    }

    Function("unmuteBeeps") {
      val am = ctx().getSystemService(Context.AUDIO_SERVICE) as AudioManager
      for (stream in mutedStreams.toList()) {
        try {
          am.adjustStreamVolume(stream, AudioManager.ADJUST_UNMUTE, 0)
        } catch (e: Exception) {
          // ignore
        }
      }
      mutedStreams.clear()
    }

    Function("isRinging") {
      return@Function AlarmState.ringing
    }
  }
}

package expo.modules.diabloalarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/** Alarms live in SharedPreferences so they survive the app being closed or the phone rebooting. */
object AlarmStore {
  private const val PREFS = "diablo_ai_alarms"
  private const val KEY = "list"

  private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun all(c: Context): MutableList<JSONObject> {
    val out = mutableListOf<JSONObject>()
    try {
      val arr = JSONArray(prefs(c).getString(KEY, "[]"))
      for (i in 0 until arr.length()) out.add(arr.getJSONObject(i))
    } catch (e: Exception) {
      // corrupted data: start empty
    }
    return out
  }

  private fun saveAll(c: Context, list: List<JSONObject>) {
    val arr = JSONArray()
    list.forEach { arr.put(it) }
    prefs(c).edit().putString(KEY, arr.toString()).apply()
  }

  fun get(c: Context, id: String): JSONObject? = all(c).firstOrNull { it.optString("id") == id }

  fun upsert(c: Context, alarm: JSONObject) {
    val list = all(c).filter { it.optString("id") != alarm.optString("id") }.toMutableList()
    list.add(alarm)
    saveAll(c, list)
  }

  fun remove(c: Context, id: String) {
    saveAll(c, all(c).filter { it.optString("id") != id })
  }
}

object AlarmScheduler {
  /** Next local time at hour:minute after `from`, skipping weekends for "weekdays". */
  fun nextTrigger(hour: Int, minute: Int, repeat: String, from: Long): Long {
    if (repeat.startsWith("monthly-")) return nextMonthly(hour, minute, repeat, from)
    val cal = Calendar.getInstance()
    cal.timeInMillis = from
    cal.set(Calendar.HOUR_OF_DAY, hour)
    cal.set(Calendar.MINUTE, minute)
    cal.set(Calendar.SECOND, 0)
    cal.set(Calendar.MILLISECOND, 0)
    if (cal.timeInMillis <= from) cal.add(Calendar.DAY_OF_YEAR, 1)
    if (repeat == "weekdays") {
      while (cal.get(Calendar.DAY_OF_WEEK) == Calendar.SATURDAY || cal.get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY) {
        cal.add(Calendar.DAY_OF_YEAR, 1)
      }
    }
    return cal.timeInMillis
  }

  /**
   * Monthly rules, the same as shared/repeat-rules.ts:
   * monthly-last-<dow>, monthly-nth-<n>-<dow> (dow 0 = Sunday ... 6 = Saturday), monthly-day-<d>, monthly-lastday.
   */
  private fun dayInMonth(parts: List<String>, year: Int, month: Int): Int {
    val first = Calendar.getInstance()
    first.clear()
    first.set(year, month, 1)
    val last = first.getActualMaximum(Calendar.DAY_OF_MONTH)
    val firstDow = first.get(Calendar.DAY_OF_WEEK) - 1
    val lastDow = (firstDow + last - 1) % 7
    return when (parts[1]) {
      "lastday" -> last
      "day" -> minOf(parts[2].toInt(), last)
      "last" -> last - ((lastDow - parts[2].toInt() + 7) % 7)
      "nth" -> 1 + ((parts[3].toInt() - firstDow + 7) % 7) + 7 * (parts[2].toInt() - 1)
      else -> last
    }
  }

  fun nextMonthly(hour: Int, minute: Int, repeat: String, from: Long): Long {
    val parts = repeat.split("-")
    val base = Calendar.getInstance()
    base.timeInMillis = from
    for (i in 0..13) {
      val m = Calendar.getInstance()
      m.clear()
      m.set(base.get(Calendar.YEAR), base.get(Calendar.MONTH) + i, 1)
      val year = m.get(Calendar.YEAR)
      val month = m.get(Calendar.MONTH)
      val cal = Calendar.getInstance()
      cal.clear()
      cal.set(year, month, dayInMonth(parts, year, month), hour, minute, 0)
      if (cal.timeInMillis > from) return cal.timeInMillis
    }
    return from + 24 * 3600 * 1000L
  }

  private fun firePending(c: Context, id: String): PendingIntent {
    val intent = Intent(c, AlarmReceiver::class.java).setAction("diablo.ai.alarm.FIRE").putExtra("id", id)
    return PendingIntent.getBroadcast(c, id.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  /** Schedule with the system alarm clock (exact, works in Doze, shows the alarm icon). */
  fun set(c: Context, alarm: JSONObject) {
    val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val id = alarm.getString("id")
    val at = alarm.getLong("at")
    val launch = c.packageManager.getLaunchIntentForPackage(c.packageName)
    val show = PendingIntent.getActivity(c, 0, launch ?: Intent(), PendingIntent.FLAG_IMMUTABLE)
    am.setAlarmClock(AlarmManager.AlarmClockInfo(at, show), firePending(c, id))
  }

  fun cancel(c: Context, id: String) {
    val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    am.cancel(firePending(c, id))
  }

  /** Re-arm everything after a reboot or app update. */
  fun rearmAll(c: Context) {
    val now = System.currentTimeMillis()
    for (alarm in AlarmStore.all(c)) {
      try {
        val repeat = alarm.optString("repeat", "none")
        if (repeat != "none") {
          alarm.put("at", nextTrigger(alarm.optInt("hour"), alarm.optInt("minute"), repeat, now))
          AlarmStore.upsert(c, alarm)
          set(c, alarm)
        } else if (alarm.optLong("at") > now) {
          set(c, alarm)
        } else {
          AlarmStore.remove(c, alarm.optString("id"))
        }
      } catch (e: Exception) {
        // skip this alarm; do not break the others
      }
    }
  }
}

/** How hard the alarm rings (0 calm, 1 firm, 2 aggressive) and which melody (0 = a changing mix, 1..12 = that one). */
object AlarmStyle {
  private fun prefs(c: Context) = c.getSharedPreferences("diablo_ai_alarm_style", Context.MODE_PRIVATE)
  fun intensity(c: Context): Int = prefs(c).getInt("intensity", 1).coerceIn(0, 2)
  fun melody(c: Context): Int = prefs(c).getInt("melody", 0).coerceIn(0, 12)
  fun set(c: Context, intensity: Int, melody: Int) {
    prefs(c).edit().putInt("intensity", intensity.coerceIn(0, 2)).putInt("melody", melody.coerceIn(0, 12)).apply()
  }
}

/** Snooze length in minutes and the most snoozes one alarm may use (0 = no limit). */
object SnoozeRules {
  private fun prefs(c: Context) = c.getSharedPreferences("diablo_ai_alarm_style", Context.MODE_PRIVATE)
  fun minutes(c: Context): Int = prefs(c).getInt("snooze_min", 10).let { if (it in intArrayOf(5, 10, 15, 20)) it else 10 }
  fun max(c: Context): Int = prefs(c).getInt("snooze_max", 0).coerceIn(0, 10)
  fun set(c: Context, minutes: Int, max: Int) {
    prefs(c).edit().putInt("snooze_min", minutes).putInt("snooze_max", max.coerceIn(0, 10)).apply()
  }
  /** True when this alarm may still be snoozed. */
  fun left(c: Context, id: String): Boolean {
    val max = max(c)
    if (max <= 0) return true
    val used = try { AlarmStore.get(c, id)?.optInt("snoozed", 0) ?: 0 } catch (e: Exception) { 0 }
    return used < max
  }
}

/** Plays one melody once so the user can choose, at a moderate volume. Not used while an alarm is ringing. */
object AlarmPreview {
  private var player: android.media.MediaPlayer? = null

  fun play(c: Context, n: Int): Boolean {
    stop()
    if (AlarmState.ringing) return false
    return try {
      val id = c.resources.getIdentifier("wake_melody_$n", "raw", c.packageName)
      if (id == 0) return false
      val afd = c.resources.openRawResourceFd(id)
      player = android.media.MediaPlayer().apply {
        setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_MEDIA).setContentType(android.media.AudioAttributes.CONTENT_TYPE_MUSIC).build())
        setDataSource(afd.fileDescriptor, afd.startOffset, afd.length)
        afd.close()
        setVolume(0.7f, 0.7f)
        setOnCompletionListener { stop() }
        prepare()
        start()
      }
      true
    } catch (e: Exception) { false }
  }

  fun stop() {
    try { player?.release() } catch (e: Exception) { /* ignore */ }
    player = null
  }
}

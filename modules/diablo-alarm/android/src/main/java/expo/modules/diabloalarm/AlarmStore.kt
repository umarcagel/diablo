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

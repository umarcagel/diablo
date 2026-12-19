package expo.modules.diabloalarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class AlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra("id") ?: return
    val alarm = AlarmStore.get(context, id) ?: return
    try {
      val repeat = alarm.optString("repeat", "none")
      if (repeat != "none") {
        // Arm tomorrow's ring first, so a repeating alarm never depends on the app being opened.
        alarm.put("at", AlarmScheduler.nextTrigger(alarm.optInt("hour"), alarm.optInt("minute"), repeat, System.currentTimeMillis() + 60_000))
        AlarmStore.upsert(context, alarm)
        AlarmScheduler.set(context, alarm)
      }
    } catch (e: Exception) {
      // still ring now
    }
    val svc = Intent(context, AlarmService::class.java).setAction(AlarmService.ACTION_START).putExtra("id", id)
    ContextCompat.startForegroundService(context, svc)
  }
}

class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    AlarmScheduler.rearmAll(context)
    KeepAliveService.startIfEnabled(context)
    Scout.rearm(context)
    Study.rearm(context)
    IndexJob.ensure(context)
  }
}

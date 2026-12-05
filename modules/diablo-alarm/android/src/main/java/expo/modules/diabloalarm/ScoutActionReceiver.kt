package expo.modules.diabloalarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat

/** Buttons and the daily alarm for Scout: "Not useful", the morning briefing, and its "Listen" button. */
class ScoutActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action ?: return
    // The spoken ones run as a foreground service so Android lets the speech finish.
    val spoken = action == Scout.ACTION_BRIEF || action == Scout.ACTION_EVENING || action == Scout.ACTION_LISTEN
    if (spoken) {
      Scout.scheduleBrief(context.applicationContext) // tomorrow first, so one bad run never breaks the chain
      val kind = when (action) { Scout.ACTION_BRIEF -> "brief"; Scout.ACTION_EVENING -> "evening"; else -> "listen" }
      if (BriefService.start(context.applicationContext, kind, intent.getStringExtra("text") ?: "")) return
    }
    val pending = goAsync()
    Thread {
      try {
        when (action) {
          Scout.ACTION_NOT_USEFUL -> {
            Scout.feedback(context, intent.getStringExtra("cat") ?: "", "no")
            NotificationManagerCompat.from(context).cancel(intent.getIntExtra("nid", 0))
          }
          Scout.ACTION_BRIEF -> Scout.brief(context)
          Scout.ACTION_EVENING -> Scout.evening(context)
          Scout.ACTION_LISTEN -> Scout.speakBlocking(context, intent.getStringExtra("text") ?: "")
        }
      } catch (e: Throwable) {
      } finally {
        pending.finish()
      }
    }.start()
  }
}

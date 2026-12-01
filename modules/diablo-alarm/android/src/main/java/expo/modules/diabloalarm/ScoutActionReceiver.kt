package expo.modules.diabloalarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat

/** Buttons and the daily alarm for Scout: "Not useful", the morning briefing, and its "Listen" button. */
class ScoutActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action ?: return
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

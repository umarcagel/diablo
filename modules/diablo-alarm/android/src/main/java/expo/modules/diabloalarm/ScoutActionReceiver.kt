package expo.modules.diabloalarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat

/** The "Not useful" button on a Scout notification: remember it (three in a row mutes that kind) and dismiss. */
class ScoutActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Scout.ACTION_NOT_USEFUL) return
    try {
      Scout.feedback(context, intent.getStringExtra("cat") ?: "", "no")
      NotificationManagerCompat.from(context).cancel(intent.getIntExtra("nid", 0))
    } catch (e: Throwable) { }
  }
}

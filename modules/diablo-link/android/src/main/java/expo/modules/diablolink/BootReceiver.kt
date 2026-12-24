package expo.modules.diablolink

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

/** After the phone restarts, comes back online if the user has paired a phone or PC. */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    val a = intent?.action ?: return
    if (a != Intent.ACTION_BOOT_COMPLETED && a != Intent.ACTION_MY_PACKAGE_REPLACED) return
    try {
      NativeLog.add(context, "boot", "phone", true, if (a == Intent.ACTION_BOOT_COMPLETED) "The phone restarted. Data meter has ${Meter.dayCount(context)} days saved." else "Diablo was updated. Data meter has ${Meter.dayCount(context)} days saved.")
    } catch (e: Exception) {}
    try {
      LinkConfig.init(context)
      if (Meter.on(context)) MeterService.start(context)
      if (LinkConfig.on()) ContextCompat.startForegroundService(context, Intent(context, LinkService::class.java).setAction(LinkService.ACTION_START))
    } catch (e: Exception) {}
  }
}

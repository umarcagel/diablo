package expo.modules.diabloalarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Scores apps that are installed or updated, when the Device Guardian is switched on. */
class PackageWatchReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val pkg = intent.data?.schemeSpecificPart ?: return
    if (pkg == context.packageName) return
    when (intent.action) {
      Intent.ACTION_PACKAGE_ADDED -> if (!intent.getBooleanExtra(Intent.EXTRA_REPLACING, false)) Guardian.onPackageEvent(context.applicationContext, pkg, false)
      Intent.ACTION_PACKAGE_REPLACED -> Guardian.onPackageEvent(context.applicationContext, pkg, true)
    }
  }
}

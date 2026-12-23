package expo.modules.diablolink

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/** Invisible: remembers that the speed notification was tapped, then opens the app. */
class MeterTapActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    try {
      Meter.setTapped(this)
      val launch = packageManager.getLaunchIntentForPackage(packageName)
      if (launch != null) { launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP); startActivity(launch) }
    } catch (e: Throwable) {}
    finish()
  }
}

package expo.modules.diablolink

import android.content.Context
import android.net.wifi.WifiManager
import android.os.Build
import android.os.PowerManager

/** While anything is being sent or received, keep the phone's processor and Wi-Fi from dozing off (best effort; Android has the last word). */
object Locks {
  private var count = 0
  private var wifi: WifiManager.WifiLock? = null
  private var cpu: PowerManager.WakeLock? = null

  @Synchronized @Suppress("DEPRECATION") fun acquire(ctx: Context) {
    try {
      count++
      if (count > 1) return
      val app = ctx.applicationContext
      if (cpu == null) cpu = (app.getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "diablo:link").also { it.setReferenceCounted(false) }
      if (wifi == null) {
        val mode = if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF
        wifi = (app.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager).createWifiLock(mode, "diablo:link").also { it.setReferenceCounted(false) }
      }
      cpu?.acquire(2L * 3600 * 1000)
      wifi?.acquire()
    } catch (e: Exception) {}
  }

  @Synchronized fun release() {
    try {
      if (count > 0) count--
      if (count > 0) return
      if (cpu?.isHeld == true) cpu?.release()
      if (wifi?.isHeld == true) wifi?.release()
    } catch (e: Exception) {}
  }
}

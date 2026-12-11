package expo.modules.diablolink

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/** Quick Settings tile: "Send to my phone". Opens Diablo, which then shows the send sheet for the other phone. */
class PhoneTile : TileService() {
  override fun onStartListening() {
    qsTile?.let { it.state = Tile.STATE_INACTIVE; it.updateTile() }
  }

  override fun onClick() {
    getSharedPreferences("diablo-tile", MODE_PRIVATE).edit().putLong("asked", System.currentTimeMillis()).apply()
    val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return
    launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    if (Build.VERSION.SDK_INT >= 34) {
      val pi = PendingIntent.getActivity(this, 7, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      startActivityAndCollapse(pi)
    } else {
      @Suppress("DEPRECATION")
      startActivityAndCollapse(launch)
    }
  }
}

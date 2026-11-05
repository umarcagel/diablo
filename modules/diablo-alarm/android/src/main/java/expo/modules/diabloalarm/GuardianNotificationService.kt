package expo.modules.diabloalarm

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/** Counts notifications per app for the notification audit. It never reads or stores what a notification says. */
class GuardianNotificationService : NotificationListenerService() {
  override fun onNotificationPosted(sbn: StatusBarNotification) {
    try {
      if (sbn.packageName == packageName || sbn.isOngoing) return
      if (sbn.notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
      Guardian.countNotification(applicationContext, sbn.packageName)
    } catch (e: Throwable) {
      // counting is best effort
    }
  }
}

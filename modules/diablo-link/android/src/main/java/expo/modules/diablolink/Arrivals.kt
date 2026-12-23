package expo.modules.diablolink

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import java.io.File

/** What happens when something arrives: tell the Gallery and music apps about the file, and show a short notification that opens its folder. */
object Arrivals {
  private const val CHANNEL = "diablo-arrivals-q"
  private const val ID = 7202
  private var lastAt = 0L
  private var count = 0

  val IMAGES = setOf("jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp", "dng")
  val VIDEOS = setOf("mp4", "mkv", "mov", "avi", "webm", "3gp", "m4v")
  val AUDIO = setOf("mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "amr")

  fun scan(ctx: Context, f: File) {
    try { MediaScannerConnection.scanFile(ctx.applicationContext, arrayOf(f.absolutePath), null, null) } catch (e: Exception) {}
  }

  /** The folder in a file manager, when one can open it; otherwise Diablo itself. */
  private fun openIntent(ctx: Context, folder: File?): PendingIntent? {
    var intent: Intent? = null
    if (folder != null) {
      val rel = folder.absolutePath.removePrefix("/storage/emulated/0/")
      val i = Intent(Intent.ACTION_VIEW).setDataAndType(Uri.parse("content://com.android.externalstorage.documents/document/primary%3A" + Uri.encode(rel)), "vnd.android.document/directory").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      if (i.resolveActivity(ctx.packageManager) != null) intent = i
    }
    if (intent == null) intent = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)
    return intent?.let { PendingIntent.getActivity(ctx, 1, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
  }

  /** A send that had to wait (the other phone was away) has now gone. */
  @Synchronized fun sentLater(ctx: Context, to: String, what: String) {
    try {
      val app = ctx.applicationContext
      val nm = app.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel(CHANNEL, "Things sent to this phone", NotificationManager.IMPORTANCE_MIN))
      val b = NotificationCompat.Builder(app, CHANNEL)
        .setSmallIcon(app.applicationInfo.icon)
        .setContentTitle("Sent to ${to.ifBlank { "your other phone" }}")
        .setContentText(what.take(80))
        .setAutoCancel(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
      openIntent(app, null)?.let { b.setContentIntent(it) }
      nm.notify(ID + 1, b.build())
    } catch (e: Exception) {}
  }

  @Synchronized fun notify(ctx: Context, from: String, what: String, folder: File?) {
    try {
      val app = ctx.applicationContext
      val nm = app.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel(CHANNEL, "Things sent to this phone", NotificationManager.IMPORTANCE_MIN))
      val now = System.currentTimeMillis()
      count = if (now - lastAt < 60000) count + 1 else 1
      lastAt = now
      val who = from.ifBlank { "your other device" }
      val b = NotificationCompat.Builder(app, CHANNEL)
        .setSmallIcon(app.applicationInfo.icon)
        .setContentTitle(if (count > 1) "$count new things from $who" else "New from $who")
        .setContentText(if (count > 1) "Tap to open the folder" else what)
        .setAutoCancel(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
      openIntent(app, folder)?.let { b.setContentIntent(it) }
      nm.notify(ID, b.build())
    } catch (e: Exception) {}
  }

  /** A short notification that opens Diablo (a request that needs the user's answer). */
  @Synchronized fun alert(ctx: Context, title: String, text: String) {
    try {
      val app = ctx.applicationContext
      val nm = app.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel("diablo-prompts", "Questions from your other phone", NotificationManager.IMPORTANCE_DEFAULT))
      val b = NotificationCompat.Builder(app, "diablo-prompts")
        .setSmallIcon(app.applicationInfo.icon)
        .setContentTitle(title)
        .setContentText(text)
        .setAutoCancel(true)
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
      openIntent(app, null)?.let { b.setContentIntent(it) }
      nm.notify(ID + 2, b.build())
    } catch (e: Exception) {}
  }
}

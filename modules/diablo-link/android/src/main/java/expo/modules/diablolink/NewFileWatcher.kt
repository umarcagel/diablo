package expo.modules.diablolink

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.database.ContentObserver
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.core.app.NotificationCompat
import java.io.File

/** Notices a new screenshot, install file or PDF and offers, in a quiet notification, to send it to the other phone. Off when the user switched offers off or no phone is paired. */
object NewFileWatcher {
  private const val CHANNEL = "diablo-offers-q"
  private var obs: ContentObserver? = null
  private val handler = Handler(Looper.getMainLooper())
  private var app: Context? = null

  fun enabled(ctx: Context) = ctx.getSharedPreferences("diablo-offers", Context.MODE_PRIVATE).getBoolean("on", true)
  fun setEnabled(ctx: Context, on: Boolean) { ctx.getSharedPreferences("diablo-offers", Context.MODE_PRIVATE).edit().putBoolean("on", on).apply() }

  /** "off", "shots" (new screenshots go across by themselves) or "all" (camera photos too). */
  fun autoMode(ctx: Context): String = ctx.getSharedPreferences("diablo-offers", Context.MODE_PRIVATE).getString("auto", "off") ?: "off"
  fun setAutoMode(ctx: Context, mode: String) {
    val m = if (mode == "shots" || mode == "all") mode else "off"
    ctx.getSharedPreferences("diablo-offers", Context.MODE_PRIVATE).edit().putString("auto", m).apply()
  }

  /** Which paired devices get automatic screenshots: "*" until the person chose, then a comma list of ids (empty = none). */
  fun autoTargets(ctx: Context): String = ctx.getSharedPreferences("diablo-offers", Context.MODE_PRIVATE).getString("targets", null) ?: "*"
  fun setAutoTargets(ctx: Context, csv: String) { ctx.getSharedPreferences("diablo-offers", Context.MODE_PRIVATE).edit().putString("targets", csv).apply() }

  private val check = Runnable { val c = app; if (c != null) Thread { try { scan(c) } catch (e: Exception) {} }.start() }

  fun start(ctx: Context) {
    if (obs != null) return
    app = ctx.applicationContext
    try {
      val o = object : ContentObserver(handler) {
        override fun onChange(selfChange: Boolean) { handler.removeCallbacks(check); handler.postDelayed(check, 4000) }
      }
      ctx.contentResolver.registerContentObserver(MediaStore.Files.getContentUri("external"), true, o)
      obs = o
    } catch (e: Exception) {}
  }

  fun stop(ctx: Context) {
    try { obs?.let { ctx.contentResolver.unregisterContentObserver(it) } } catch (e: Exception) {}
    obs = null
  }

  @Suppress("DEPRECATION")
  private fun scan(c: Context) {
    val mode = autoMode(c)
    if (!enabled(c) && mode == "off") return
    val pid = LinkConfig.peerIds().firstOrNull() ?: return
    val since = System.currentTimeMillis() / 1000 - 120
    val prefs = c.getSharedPreferences("diablo-offers", Context.MODE_PRIVATE)
    val seen = prefs.getString("seen", "")!!.split("\n").filter { it.isNotBlank() }.toMutableList()
    val cur = c.contentResolver.query(
      MediaStore.Files.getContentUri("external"),
      arrayOf(MediaStore.MediaColumns.DATA, MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.MIME_TYPE),
      "${MediaStore.MediaColumns.DATE_ADDED} >= ? AND ${MediaStore.MediaColumns.SIZE} > 0 AND is_pending = 0",
      arrayOf(since.toString()), null,
    ) ?: return
    var shown = 0
    cur.use {
      while (it.moveToNext() && shown < 3) {
        val path = it.getString(0) ?: continue
        val name = it.getString(1) ?: continue
        val mime = it.getString(3) ?: ""
        val low = path.lowercase()
        if ("/diablo link/" in low || "/android/" in low || name.startsWith(".") || low.endsWith(".part")) continue
        val kind = when {
          low.endsWith(".apk") -> "install file"
          low.endsWith(".pdf") -> "PDF"
          mime.startsWith("image/") && "/screenshots/" in low -> "screenshot"
          mode == "all" && mime.startsWith("image/") && "/dcim/camera/" in low -> "photo"
          else -> continue
        }
        val f = File(path)
        if (!f.isFile) continue
        val key = path + ":" + f.length()
        if (key in seen) continue
        seen.add(key)
        if (mode != "off" && (kind == "screenshot" || kind == "photo")) {
          // The person chose automatic sending: put it on the send list for the devices that were chosen (all of them until a choice is made).
          val chosen = prefs.getString("targets", null)?.split(",")?.filter { it.isNotBlank() }?.toSet()
          for (p in LinkConfig.peerIds().filter { chosen == null || it in chosen }) {
            LinkQueue.addFile(c, p, path, f.name, f.length(), "", f.lastModified(), "u" + LinkConfig.randomHex(15))
            LinkLog.add("queued", f.name, LinkConfig.peerName(p))
          }
          LinkQueue.checkSoon()
        } else if (enabled(c) && kind != "photo") {
          notify(c, pid, f, kind)
          shown++
        }
      }
    }
    prefs.edit().putString("seen", seen.takeLast(80).joinToString("\n")).apply()
  }

  private fun notify(c: Context, pid: String, f: File, kind: String) {
    val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel(CHANNEL, "Offers to send new files", NotificationManager.IMPORTANCE_MIN))
    val id = (f.absolutePath.hashCode() and 0x3fffffff) + 5000
    val send = Intent(c, LinkService::class.java).setAction(LinkService.ACTION_SEND_OFFER).putExtra("pid", pid).putExtra("path", f.absolutePath).putExtra("nid", id)
    val sendPi = PendingIntent.getService(c, id, send, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val launch = c.packageManager.getLaunchIntentForPackage(c.packageName)
    val b = NotificationCompat.Builder(c, CHANNEL)
      .setSmallIcon(c.applicationInfo.icon)
      .setContentTitle("New $kind")
      .setContentText("${f.name} · Send to ${LinkConfig.peerName(pid).ifBlank { "your other phone" }}?")
      .setAutoCancel(true)
      .setTimeoutAfter(10 * 60 * 1000L)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .addAction(0, "Send", sendPi)
    if (launch != null) b.setContentIntent(PendingIntent.getActivity(c, id, launch, PendingIntent.FLAG_IMMUTABLE))
    try { nm.notify(id, b.build()) } catch (e: Exception) {}
  }
}

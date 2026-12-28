package expo.modules.diablomedia

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder

/** Lets the service tell the app which notification button was pressed. */
object MusicBridge {
  @Volatile var emit: ((String) -> Unit)? = null
}

/**
 * The music notification: previous, play or pause, next and close, built with Android's own media style.
 * It also keeps the music alive while the screen is off. Nothing here plays sound; the app does that.
 */
class MusicService : Service() {
  private var session: MediaSession? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val action = intent?.action
    when (action) {
      "show" -> show(intent)
      "prev", "toggle", "next", "stop" -> {
        val send = MusicBridge.emit
        if (send != null) send(action) else stopSelf()
      }
    }
    return START_NOT_STICKY
  }

  private fun button(code: String, icon: Int, label: String): Notification.Action {
    val i = Intent(this, MusicService::class.java).setAction(code)
    val pi = PendingIntent.getService(this, code.hashCode(), i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    return Notification.Action.Builder(Icon.createWithResource(this, icon), label, pi).build()
  }

  private fun show(i: Intent) {
    val title = i.getStringExtra("title") ?: ""
    val artist = i.getStringExtra("artist") ?: ""
    val playing = i.getBooleanExtra("playing", true)
    val channel = "diablo_music"
    val nm = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(channel) == null) {
      nm.createNotificationChannel(NotificationChannel(channel, "Music", NotificationManager.IMPORTANCE_LOW))
    }
    val s = session ?: MediaSession(this, "Diablo").also { made ->
      made.setCallback(object : MediaSession.Callback() {
        override fun onPlay() { MusicBridge.emit?.invoke("play") }
        override fun onPause() { MusicBridge.emit?.invoke("pause") }
        override fun onSkipToNext() { MusicBridge.emit?.invoke("next") }
        override fun onSkipToPrevious() { MusicBridge.emit?.invoke("prev") }
      })
      made.isActive = true
      session = made
    }
    s.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title).putString(MediaMetadata.METADATA_KEY_ARTIST, artist).build())
    s.setPlaybackState(
      PlaybackState.Builder()
        .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS)
        .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
        .build(),
    )
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, channel) else Notification.Builder(this)
    val open = packageManager.getLaunchIntentForPackage(packageName)
    if (open != null) builder.setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    val n = builder
      .setSmallIcon(android.R.drawable.stat_sys_headset)
      .setContentTitle(title)
      .setContentText(artist)
      .setOngoing(true)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .addAction(button("prev", android.R.drawable.ic_media_previous, "Previous"))
      .addAction(button("toggle", if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play, if (playing) "Pause" else "Play"))
      .addAction(button("next", android.R.drawable.ic_media_next, "Next"))
      .addAction(button("stop", android.R.drawable.ic_menu_close_clear_cancel, "Close"))
      .setStyle(Notification.MediaStyle().setMediaSession(s.sessionToken).setShowActionsInCompactView(0, 1, 2))
      .build()
    if (Build.VERSION.SDK_INT >= 29) startForeground(7410, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK) else startForeground(7410, n)
  }

  override fun onDestroy() {
    try { session?.release() } catch (_: Exception) {}
    session = null
    stopForeground(true)
    super.onDestroy()
  }
}

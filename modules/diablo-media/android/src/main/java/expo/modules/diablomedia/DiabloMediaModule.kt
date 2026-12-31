package expo.modules.diablomedia

import android.content.ContentValues
import android.content.Intent
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream

/**
 * Reads a video on the phone with Android's own decoder (no extra library):
 * its length and size, and a few still pictures spread through it. Nothing leaves the phone here.
 */
class DiabloMediaModule : Module() {
  private fun open(uri: String): MediaMetadataRetriever {
    val context = appContext.reactContext ?: throw IllegalStateException("The app is not ready yet.")
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(context, Uri.parse(uri))
    } catch (e: Exception) {
      retriever.release()
      throw IllegalStateException("That video could not be opened.")
    }
    return retriever
  }

  override fun definition() = ModuleDefinition {
    Name("DiabloMedia")

    AsyncFunction("videoInfo") { uri: String ->
      val retriever = open(uri)
      try {
        val duration = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L
        val width = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 0
        val height = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 0
        mapOf("durationMs" to duration, "width" to width, "height" to height)
      } finally {
        retriever.release()
      }
    }

    // ---- Reports: made, saved to the phone's Downloads folder (no permission needed), shared and opened ----

    // Lays out a report as a PDF and returns it as base64.
    AsyncFunction("renderReportPdf") { json: String ->
      Base64.encodeToString(ReportPdf.render(json), Base64.NO_WRAP)
    }

    // Copies one of Diablo's own files (file:// or content://) into Downloads/<folder>. Android renames it if the name is taken.
    AsyncFunction("copyToDownloads") { src: String, name: String, mime: String, folder: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("The app is not ready yet.")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw IllegalStateException("Saving needs Android 10 or newer.")
      val resolver = context.contentResolver
      val values = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, name)
        put(MediaStore.Downloads.MIME_TYPE, mime)
        put(MediaStore.Downloads.RELATIVE_PATH, "Download/$folder")
        put(MediaStore.Downloads.IS_PENDING, 1)
      }
      val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IllegalStateException("The file could not be saved.")
      try {
        val input = resolver.openInputStream(Uri.parse(src)) ?: throw IllegalStateException("The file could not be read.")
        val output = resolver.openOutputStream(uri) ?: throw IllegalStateException("The file could not be saved.")
        input.use { i -> output.use { o -> i.copyTo(o) } }
        values.clear()
        values.put(MediaStore.Downloads.IS_PENDING, 0)
        resolver.update(uri, values, null, null)
      } catch (e: Exception) {
        resolver.delete(uri, null, null)
        throw IllegalStateException("The file could not be saved.")
      }
      mapOf("uri" to uri.toString(), "path" to "Download/$folder/$name")
    }

    // Saves a file into Downloads/Diablo Reports. Android renames it if the name is taken.
    AsyncFunction("saveFile") { name: String, mime: String, base64: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("The app is not ready yet.")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw IllegalStateException("Saving reports needs Android 10 or newer.")
      val bytes = Base64.decode(base64, Base64.DEFAULT)
      val resolver = context.contentResolver
      val values = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, name)
        put(MediaStore.Downloads.MIME_TYPE, mime)
        put(MediaStore.Downloads.RELATIVE_PATH, "Download/Diablo Reports")
        put(MediaStore.Downloads.IS_PENDING, 1)
      }
      val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IllegalStateException("The file could not be saved.")
      try {
        val stream = resolver.openOutputStream(uri) ?: throw IllegalStateException("The file could not be saved.")
        stream.use { it.write(bytes) }
        values.clear()
        values.put(MediaStore.Downloads.IS_PENDING, 0)
        resolver.update(uri, values, null, null)
      } catch (e: Exception) {
        resolver.delete(uri, null, null)
        throw IllegalStateException("The file could not be saved.")
      }
      mapOf("uri" to uri.toString(), "path" to "Download/Diablo Reports/$name")
    }

    Events("pdfProgress", "sharedReceived", "musicButton")

    // The music notification (previous, play or pause, next, close). The app plays the sound; this only shows the buttons.
    Function("musicShow") { title: String, artist: String, playing: Boolean ->
      val context = appContext.reactContext ?: return@Function false
      MusicBridge.emit = { action -> sendEvent("musicButton", mapOf("action" to action)) }
      val intent = Intent(context, MusicService::class.java).setAction("show").putExtra("title", title).putExtra("artist", artist).putExtra("playing", playing)
      try {
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
        true
      } catch (e: Exception) {
        false
      }
    }

    // Full screen for video: hides the phone's own buttons (a swipe from the edge brings them back) and lets the picture go under a camera notch.
    Function("immersive") { on: Boolean ->
      val activity = appContext.currentActivity ?: return@Function false
      activity.runOnUiThread {
        try {
          val window = activity.window
          if (Build.VERSION.SDK_INT >= 30) {
            val controller = window.insetsController
            if (controller != null) {
              if (on) {
                controller.systemBarsBehavior = android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(android.view.WindowInsets.Type.systemBars())
              } else {
                controller.show(android.view.WindowInsets.Type.systemBars())
              }
            }
          } else {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility = if (on) {
              android.view.View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or android.view.View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or android.view.View.SYSTEM_UI_FLAG_FULLSCREEN or android.view.View.SYSTEM_UI_FLAG_LAYOUT_STABLE or android.view.View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or android.view.View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            } else {
              android.view.View.SYSTEM_UI_FLAG_VISIBLE
            }
          }
          if (Build.VERSION.SDK_INT >= 28) {
            val attrs = window.attributes
            attrs.layoutInDisplayCutoutMode = if (on) (if (Build.VERSION.SDK_INT >= 30) android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS else android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES) else android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT
            window.attributes = attrs
          }
        } catch (e: Exception) {
        }
      }
      true
    }

    // Reads one stored value in small pieces, for values too big for Android to read in one go (the 2 MB window limit).
    AsyncFunction("readStorage") { key: String ->
      val context = appContext.reactContext ?: return@AsyncFunction null
      val file = context.getDatabasePath("RKStorage")
      if (!file.exists()) return@AsyncFunction null
      val db = android.database.sqlite.SQLiteDatabase.openDatabase(file.path, null, android.database.sqlite.SQLiteDatabase.OPEN_READONLY)
      try {
        var total = 0L
        db.rawQuery("SELECT length(value) FROM catalystLocalStorage WHERE key = ?", arrayOf(key)).use { c -> if (c.moveToFirst()) total = c.getLong(0) else return@AsyncFunction null }
        val out = StringBuilder()
        var from = 1L
        val step = 300000L
        while (from <= total) {
          db.rawQuery("SELECT substr(value, ?, ?) FROM catalystLocalStorage WHERE key = ?", arrayOf(from.toString(), step.toString(), key)).use { c -> if (c.moveToFirst()) out.append(c.getString(0)) }
          from += step
        }
        out.toString()
      } finally {
        db.close()
      }
    }

    // How big the app's stored-data file is, for the storage health report.
    Function("dbBytes") {
      val context = appContext.reactContext ?: return@Function 0.0
      context.getDatabasePath("RKStorage").length().toDouble()
    }

    Function("musicHide") {
      val context = appContext.reactContext ?: return@Function false
      try { context.stopService(Intent(context, MusicService::class.java)) } catch (e: Exception) { }
      true
    }

    // Another app shared something to Diablo while it was already open.
    OnNewIntent { intent ->
      val opened = intent.action == android.content.Intent.ACTION_VIEW && (intent.data?.scheme == "content" || intent.data?.scheme == "file")
      if (intent.action == android.content.Intent.ACTION_SEND || intent.action == android.content.Intent.ACTION_SEND_MULTIPLE || opened) {
        SharedIntent.pending = intent
        sendEvent("sharedReceived", mapOf("at" to System.currentTimeMillis()))
      }
    }

    // What was shared to Diablo, if anything. Taken once: asking again returns nothing until the next share.
    AsyncFunction("takeShared") {
      val context = appContext.reactContext ?: return@AsyncFunction "{}"
      val activity = appContext.currentActivity
      val intent = SharedIntent.pending ?: activity?.intent
      SharedIntent.pending = null
      val result = SharedIntent.take(context, intent)
      if (result != "{}") {
        try { activity?.intent = android.content.Intent(android.content.Intent.ACTION_MAIN) } catch (e: Exception) {}
      }
      result
    }

    // One PDF from many pictures (content:// or file:// addresses, in page order). Runs one picture at a time.
    AsyncFunction("picturesToPdf") { urisJson: String, name: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("The app is not ready yet.")
      val arr = org.json.JSONArray(urisJson)
      val uris = (0 until arr.length()).map { arr.getString(it) }
      if (uris.size > 300) throw IllegalStateException("Please use 300 pictures or fewer.")
      PicturesPdf.make(context, uris, name) { done, total -> sendEvent("pdfProgress", mapOf("done" to done, "total" to total)) }
    }

    Function("cancelPicturesPdf") { PicturesPdf.cancelled = true }

    // Opens Android's share sheet for a saved file.
    Function("shareUri") { uri: String, mime: String, title: String ->
      val context = appContext.reactContext ?: return@Function false
      try {
        val u = Uri.parse(uri)
        val send = Intent(Intent.ACTION_SEND).apply {
          type = mime
          putExtra(Intent.EXTRA_STREAM, u)
          putExtra(Intent.EXTRA_SUBJECT, title)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(send, title).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(chooser)
        true
      } catch (e: Exception) {
        false
      }
    }

    // Opens a saved file in whatever app can show it.
    Function("openUri") { uri: String, mime: String ->
      val context = appContext.reactContext ?: return@Function false
      try {
        val view = Intent(Intent.ACTION_VIEW).apply {
          setDataAndType(Uri.parse(uri), mime)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(view)
        true
      } catch (e: Exception) {
        false
      }
    }

    // Returns one JPEG (base64) per requested time. Times that cannot be read are skipped.
    AsyncFunction("extractFrames") { uri: String, timesMs: List<Int>, maxWidth: Int ->
      val retriever = open(uri)
      try {
        val frames = ArrayList<Map<String, Any>>()
        for (t in timesMs) {
          val bitmap = retriever.getFrameAtTime(t.toLong() * 1000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC) ?: continue
          val scaled: Bitmap = if (maxWidth > 0 && bitmap.width > maxWidth) {
            Bitmap.createScaledBitmap(bitmap, maxWidth, bitmap.height * maxWidth / bitmap.width, true)
          } else {
            bitmap
          }
          val out = ByteArrayOutputStream()
          scaled.compress(Bitmap.CompressFormat.JPEG, 72, out)
          val data = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
          if (scaled !== bitmap) scaled.recycle()
          bitmap.recycle()
          frames.add(mapOf("atMs" to t, "data" to data))
        }
        frames
      } finally {
        retriever.release()
      }
    }
  }
}

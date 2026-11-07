package expo.modules.diablomedia

import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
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

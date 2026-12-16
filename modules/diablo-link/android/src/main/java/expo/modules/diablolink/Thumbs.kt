package expo.modules.diablolink

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.media.ThumbnailUtils
import android.os.Build
import android.util.Size
import java.io.ByteArrayOutputStream
import java.io.File

/** Makes the small preview pictures the computer shows in its grid. Nothing is saved; each one is made when asked for. */
object Thumbs {
  private val VIDEO = setOf("mp4", "mkv", "mov", "avi", "webm", "3gp", "m4v")
  private val IMAGE = setOf("jpg", "jpeg", "png", "gif", "webp", "bmp", "heic", "heif")

  fun make(f: File, px: Int): ByteArray? {
    return try {
      val ext = f.extension.lowercase()
      val video = ext in VIDEO
      if (!video && ext !in IMAGE) return null
      var bmp: Bitmap? = null
      if (Build.VERSION.SDK_INT >= 29) {
        bmp = try { if (video) ThumbnailUtils.createVideoThumbnail(f, Size(px, px), null) else ThumbnailUtils.createImageThumbnail(f, Size(px, px), null) } catch (e: Throwable) { null }
      }
      if (bmp == null) bmp = if (video) videoFrame(f) else imageSmall(f, px)
      if (bmp == null) return null
      val scale = px.toFloat() / maxOf(bmp.width, bmp.height)
      val out = if (scale < 1f) Bitmap.createScaledBitmap(bmp, maxOf(1, (bmp.width * scale).toInt()), maxOf(1, (bmp.height * scale).toInt()), true) else bmp
      val bos = ByteArrayOutputStream()
      out.compress(Bitmap.CompressFormat.JPEG, 72, bos)
      if (out !== bmp) out.recycle()
      bmp.recycle()
      bos.toByteArray()
    } catch (e: Throwable) { null }
  }

  private fun imageSmall(f: File, px: Int): Bitmap? {
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(f.absolutePath, o)
    if (o.outWidth <= 0) return null
    var sample = 1
    while (o.outWidth / (sample * 2) >= px && o.outHeight / (sample * 2) >= px) sample *= 2
    return BitmapFactory.decodeFile(f.absolutePath, BitmapFactory.Options().apply { inSampleSize = sample })
  }

  private fun videoFrame(f: File): Bitmap? {
    val m = MediaMetadataRetriever()
    return try { m.setDataSource(f.absolutePath); m.getFrameAtTime(1_000_000) ?: m.getFrameAtTime(0) } catch (e: Throwable) { null } finally { try { m.release() } catch (e: Throwable) { } }
  }
}

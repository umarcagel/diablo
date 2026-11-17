package expo.modules.diablomedia

import android.content.ContentResolver
import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.pdf.PdfDocument
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.provider.MediaStore

/** Makes one PDF from many pictures, one at a time so memory stays small, and saves it in Downloads/Diablo PDFs. */
object PicturesPdf {
  @Volatile var cancelled = false

  private fun orientation(cr: ContentResolver, uri: Uri): Float {
    return try {
      cr.openInputStream(uri)?.use { ins ->
        when (ExifInterface(ins).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
          ExifInterface.ORIENTATION_ROTATE_90 -> 90f
          ExifInterface.ORIENTATION_ROTATE_180 -> 180f
          ExifInterface.ORIENTATION_ROTATE_270 -> 270f
          else -> 0f
        }
      } ?: 0f
    } catch (e: Exception) { 0f }
  }

  /** The picture, upright, no larger than about 1800 pixels on its long side. */
  private fun decode(cr: ContentResolver, uri: Uri): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    cr.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var s = 1
    while (bounds.outWidth / (s * 2) >= 1800 || bounds.outHeight / (s * 2) >= 1800) s *= 2
    val bmp = cr.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = s }) } ?: return null
    val deg = orientation(cr, uri)
    if (deg == 0f) return bmp
    val r = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, Matrix().apply { postRotate(deg) }, true)
    if (r !== bmp) bmp.recycle()
    return r
  }

  private fun cleanName(s: String): String {
    val n = s.replace(Regex("[\\\\/:*?\"<>|\\n\\r]"), " ").trim().take(60)
    return if (n.isEmpty()) "Pictures" else n
  }

  /** Returns uri, saved path, pages and how many pictures were skipped. */
  fun make(context: Context, uris: List<String>, name: String, progress: (Int, Int) -> Unit): Map<String, Any> {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw IllegalStateException("Making PDFs needs Android 10 or newer.")
    if (uris.isEmpty()) throw IllegalStateException("No pictures were given.")
    cancelled = false
    val cr = context.contentResolver
    val doc = PdfDocument()
    var pages = 0
    var skipped = 0
    try {
      for ((i, u) in uris.withIndex()) {
        if (cancelled) throw IllegalStateException("Stopped.")
        progress(i, uris.size)
        val bmp = try { decode(cr, Uri.parse(u)) } catch (e: Throwable) { null }
        if (bmp == null) { skipped++; continue }
        val landscape = bmp.width > bmp.height
        val pw = if (landscape) 842 else 595
        val ph = if (landscape) 595 else 842
        val page = doc.startPage(PdfDocument.PageInfo.Builder(pw, ph, pages + 1).create())
        val margin = 24f
        val scale = minOf((pw - 2 * margin) / bmp.width, (ph - 2 * margin) / bmp.height)
        val w = bmp.width * scale
        val h = bmp.height * scale
        val left = (pw - w) / 2f
        val top = (ph - h) / 2f
        page.canvas.drawBitmap(bmp, null, RectF(left, top, left + w, top + h), Paint(Paint.FILTER_BITMAP_FLAG))
        doc.finishPage(page)
        bmp.recycle()
        pages++
      }
      if (pages == 0) throw IllegalStateException("None of those pictures could be read.")
      progress(uris.size, uris.size)
      val file = cleanName(name) + ".pdf"
      val values = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, file)
        put(MediaStore.Downloads.MIME_TYPE, "application/pdf")
        put(MediaStore.Downloads.RELATIVE_PATH, "Download/Diablo PDFs")
        put(MediaStore.Downloads.IS_PENDING, 1)
      }
      val out = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IllegalStateException("The PDF could not be saved.")
      try {
        val stream = cr.openOutputStream(out) ?: throw IllegalStateException("The PDF could not be saved.")
        stream.use { doc.writeTo(it) }
        values.clear()
        values.put(MediaStore.Downloads.IS_PENDING, 0)
        cr.update(out, values, null, null)
      } catch (e: Exception) {
        cr.delete(out, null, null)
        throw IllegalStateException("The PDF could not be saved (is the phone's storage full?).")
      }
      return mapOf("uri" to out.toString(), "path" to "Download/Diablo PDFs/$file", "pages" to pages, "skipped" to skipped)
    } finally {
      doc.close()
    }
  }
}

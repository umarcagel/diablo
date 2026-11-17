package expo.modules.diabloalarm

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.media.ExifInterface
import android.os.ParcelFileDescriptor
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPageContentStream
import com.tom_roush.pdfbox.pdmodel.font.PDType1Font
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/** Offline PDF tools. New files are always created next to the source or in "Documents/Diablo PDFs"; nothing is overwritten. */
object PdfTools {
  private fun err(msg: String) = JSONObject().put("error", msg).toString()
  private fun rel(f: File) = f.path.removePrefix(PhoneControl.root.path + "/")
  private fun access(): String? = if (PhoneControl.hasAllFiles()) null else err("needs_all_files")

  private fun outDir(): File {
    val d = File(PhoneControl.root, "Documents/Diablo PDFs")
    d.mkdirs()
    return d
  }

  private fun cleanName(s: String, fallback: String): String {
    val n = s.replace(Regex("[\\\\/:*?\"<>|\\n\\r]"), " ").trim().take(60)
    return if (n.isEmpty()) fallback else n
  }

  // ---------- page numbers ----------
  fun addPageNumbers(c: Context, path: String, position: String, start: Int, style: String): String {
    access()?.let { return it }
    val src = PhoneControl.safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!src.isFile || !src.name.lowercase().endsWith(".pdf")) return err("That is not a PDF file.")
    if (src.length() > 40L * 1024 * 1024) return err("That PDF is too large to number on this phone (over 40 MB).")
    return try {
      PDFBoxResourceLoader.init(c.applicationContext)
      val doc = PDDocument.load(src)
      try {
        if (doc.isEncrypted) return err("That PDF is protected with a password, so it cannot be changed.")
        val total = doc.numberOfPages
        var n = start
        for (page in doc.pages) {
          val box = page.mediaBox
          val label = if (style == "page_of") "Page $n of ${start + total - 1}" else "$n"
          val font = PDType1Font.HELVETICA
          val size = 10f
          val textWidth = font.getStringWidth(label) / 1000f * size
          val margin = 24f
          val x = when {
            position.endsWith("left") -> box.lowerLeftX + margin
            position.endsWith("right") -> box.upperRightX - margin - textWidth
            else -> box.lowerLeftX + (box.width - textWidth) / 2f
          }
          val y = if (position.startsWith("top")) box.upperRightY - margin else box.lowerLeftY + margin
          PDPageContentStream(doc, page, PDPageContentStream.AppendMode.APPEND, true, true).use { cs ->
            cs.beginText()
            cs.setFont(font, size)
            cs.setNonStrokingColor(0, 0, 0)
            cs.newLineAtOffset(x, y)
            cs.showText(label)
            cs.endText()
          }
          n++
        }
        val out = PhoneControl.uniqueTarget(src.parentFile ?: PhoneControl.root, src.nameWithoutExtension + " (numbered).pdf")
        doc.save(out)
        JSONObject().put("ok", true).put("path", rel(out)).put("pages", total).toString()
      } finally {
        doc.close()
      }
    } catch (e: Throwable) {
      err("That PDF could not be numbered. It may be damaged or use an unusual format.")
    }
  }

  // ---------- images to pdf ----------
  private fun decodeUpright(f: File): Bitmap? {
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(f.path, o)
    var s = 1
    while (o.outWidth / s > 2400 || o.outHeight / s > 2400) s *= 2
    val bmp = BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = s }) ?: return null
    val deg = try {
      when (ExifInterface(f.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
        ExifInterface.ORIENTATION_ROTATE_90 -> 90f
        ExifInterface.ORIENTATION_ROTATE_180 -> 180f
        ExifInterface.ORIENTATION_ROTATE_270 -> 270f
        else -> 0f
      }
    } catch (e: Exception) { 0f }
    if (deg == 0f) return bmp
    val m = Matrix().apply { postRotate(deg) }
    val r = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
    if (r !== bmp) bmp.recycle()
    return r
  }

  fun imagesToPdf(pathsJson: String, name: String): String {
    access()?.let { return it }
    val paths = try {
      val a = JSONArray(pathsJson)
      (0 until a.length()).map { a.getString(it) }
    } catch (e: Exception) { return err("The list of pictures was not understood.") }
    if (paths.isEmpty()) return err("No pictures were given.")
    if (paths.size > 200) return err("Please use 200 pictures or fewer at a time.")
    val doc = PdfDocument()
    var pages = 0
    try {
      for (p in paths) {
        val f = PhoneControl.safe(p) ?: continue
        if (!f.isFile) continue
        val bmp = decodeUpright(f) ?: continue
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
      if (pages == 0) return err("None of those pictures could be read.")
      val out = PhoneControl.uniqueTarget(outDir(), cleanName(name, "Pictures") + ".pdf")
      FileOutputStream(out).use { doc.writeTo(it) }
      return JSONObject().put("ok", true).put("path", rel(out)).put("pages", pages).toString()
    } catch (e: Throwable) {
      return err("The PDF could not be created.")
    } finally {
      doc.close()
    }
  }

  // ---------- text to pdf ----------
  fun textToPdf(text: String, title: String): String {
    access()?.let { return it }
    val body = text.trim()
    if (body.isEmpty()) return err("There is no text to put in the PDF.")
    val pw = 595
    val ph = 842
    val margin = 56
    val doc = PdfDocument()
    try {
      val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { textSize = 12f; color = Color.BLACK }
      val full = if (title.isNotBlank()) title.trim() + "\n\n" + body else body
      val layout = StaticLayout.Builder.obtain(full, 0, full.length, paint, pw - 2 * margin)
        .setAlignment(Layout.Alignment.ALIGN_NORMAL).setLineSpacing(3f, 1f).build()
      val usable = ph - 2 * margin
      var line = 0
      var pageNo = 1
      while (line < layout.lineCount) {
        val top = layout.getLineTop(line)
        var end = line
        while (end + 1 < layout.lineCount && layout.getLineBottom(end + 1) - top <= usable) end++
        val page = doc.startPage(PdfDocument.PageInfo.Builder(pw, ph, pageNo).create())
        val cv: Canvas = page.canvas
        cv.save()
        cv.translate(margin.toFloat(), (margin - top).toFloat())
        cv.clipRect(0, top, pw - 2 * margin, layout.getLineBottom(end))
        layout.draw(cv)
        cv.restore()
        doc.finishPage(page)
        line = end + 1
        pageNo++
        if (pageNo > 300) break
      }
      val out = PhoneControl.uniqueTarget(outDir(), cleanName(title, "Diablo note") + ".pdf")
      FileOutputStream(out).use { doc.writeTo(it) }
      return JSONObject().put("ok", true).put("path", rel(out)).put("pages", pageNo - 1).toString()
    } catch (e: Throwable) {
      return err("The PDF could not be created.")
    } finally {
      doc.close()
    }
  }

  // ---------- pdf to images ----------
  fun pdfToImages(path: String, format: String): String {
    access()?.let { return it }
    val src = PhoneControl.safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!src.isFile || !src.name.lowercase().endsWith(".pdf")) return err("That is not a PDF file.")
    return try {
      val dir = PhoneControl.uniqueTarget(src.parentFile ?: PhoneControl.root, src.nameWithoutExtension + " (pages)")
      dir.mkdirs()
      val png = format != "jpg"
      var count = 0
      ParcelFileDescriptor.open(src, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
        val r = PdfRenderer(fd)
        try {
          val n = minOf(r.pageCount, 100)
          for (i in 0 until n) {
            val page = r.openPage(i)
            try {
              val w = 1600
              val h = maxOf(1, page.height * w / maxOf(1, page.width))
              val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
              Canvas(bmp).drawColor(Color.WHITE)
              page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              val f = File(dir, "page-" + (i + 1).toString().padStart(3, '0') + if (png) ".png" else ".jpg")
              FileOutputStream(f).use { bmp.compress(if (png) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, 90, it) }
              bmp.recycle()
              count++
            } finally {
              page.close()
            }
          }
        } finally {
          r.close()
        }
      }
      JSONObject().put("ok", true).put("path", rel(dir)).put("pages", count).toString()
    } catch (e: Throwable) {
      err("That PDF could not be converted. It may be protected or damaged.")
    }
  }
}

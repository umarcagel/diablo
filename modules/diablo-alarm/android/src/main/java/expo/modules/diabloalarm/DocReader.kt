package expo.modules.diabloalarm

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.util.Xml
import org.json.JSONArray
import org.json.JSONObject
import org.xmlpull.v1.XmlPullParser
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.util.zip.ZipFile

/**
 * Reads PDF, Word, Excel and PowerPoint files for the in-app viewer without any extra library:
 * PDFs are drawn by Android's own renderer, and the Office formats are plain zipped XML that is read here.
 * The result is a simplified view (text, headings, lists, tables), not an exact copy of the page layout.
 */
object DocReader {
  private fun err(msg: String) = JSONObject().put("error", msg).toString()
  private const val MAX_ENTRY = 30L * 1024 * 1024
  private const val MAX_CHARS = 500_000
  private val pdfLock = Any()

  private fun file(path: String): Pair<File?, String?> {
    if (!PhoneControl.hasAllFiles()) return Pair(null, "needs_all_files")
    val f = PhoneControl.safe(path) ?: return Pair(null, "That file is not available to Diablo AI.")
    if (!f.isFile) return Pair(null, "That is not a file.")
    return Pair(f, null)
  }

  // ---------- PDF ----------

  /** Page sizes (in points) so the viewer can reserve the right space before a page is drawn. */
  fun pdfInfo(path: String): String {
    val (f, e) = file(path)
    if (f == null) return err(e ?: "That file could not be opened.")
    return try {
      synchronized(pdfLock) {
        ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
          val r = PdfRenderer(fd)
          try {
            val n = r.pageCount
            val sizes = JSONArray()
            var first: Pair<Int, Int>? = null
            for (i in 0 until n) {
              if (i < 400) {
                val p = r.openPage(i)
                try { first = Pair(p.width, p.height) } finally { p.close() }
              }
              sizes.put(JSONArray().put(first?.first ?: 595).put(first?.second ?: 842))
            }
            JSONObject().put("ok", true).put("pages", n).put("sizes", sizes).toString()
          } finally {
            r.close()
          }
        }
      }
    } catch (x: SecurityException) {
      err("This PDF is protected with a password, so Diablo cannot show it.")
    } catch (x: Throwable) {
      err("This PDF could not be opened. It may be damaged.")
    }
  }

  /** Draws one page to a picture in the cache and returns its path. */
  fun pdfPage(c: Context, path: String, page: Int, width: Int): String {
    val (f, e) = file(path)
    if (f == null) return err(e ?: "That file could not be opened.")
    val w = width.coerceIn(200, 2600)
    val dir = File(c.cacheDir, "docview")
    dir.mkdirs()
    val key = Integer.toHexString((f.path + f.lastModified() + f.length()).hashCode())
    val out = File(dir, "${key}_${page}_$w.jpg")
    return try {
      synchronized(pdfLock) {
        // The check happens inside the lock, and pages are written under a temporary name, so a half-drawn page is never handed out.
        if (out.exists() && out.length() > 0) return JSONObject().put("ok", true).put("path", out.path).toString()
        ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
          val r = PdfRenderer(fd)
          try {
            if (page < 0 || page >= r.pageCount) return err("That page does not exist.")
            val p = r.openPage(page)
            try {
              val h = maxOf(1, p.height * w / maxOf(1, p.width))
              val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
              Canvas(bmp).drawColor(Color.WHITE)
              p.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              val tmp = File(dir, out.name + ".part")
              FileOutputStream(tmp).use { bmp.compress(Bitmap.CompressFormat.JPEG, 85, it) }
              bmp.recycle()
              if (!tmp.renameTo(out)) { tmp.delete(); return err("That page could not be drawn.") }
            } finally {
              p.close()
            }
          } finally {
            r.close()
          }
        }
      }
      trimCache(dir)
      JSONObject().put("ok", true).put("path", out.path).toString()
    } catch (x: OutOfMemoryError) {
      err("This page is too large to show at this zoom.")
    } catch (x: Throwable) {
      err("That page could not be drawn.")
    }
  }

  private fun trimCache(dir: File) {
    val all = dir.listFiles() ?: return
    if (all.size <= 80) return
    all.sortedBy { it.lastModified() }.take(all.size - 50).forEach { it.delete() }
  }

  // ---------- Office files ----------

  private fun entry(z: ZipFile, name: String): InputStream? {
    val e = z.getEntry(name) ?: return null
    if (e.size > MAX_ENTRY) throw IllegalStateException("too big")
    return z.getInputStream(e)
  }

  private fun parser(ins: InputStream): XmlPullParser {
    val p = Xml.newPullParser()
    p.setInput(ins, "UTF-8")
    return p
  }

  fun read(path: String): String {
    val (f, e) = file(path)
    if (f == null) return err(e ?: "That file could not be opened.")
    val ext = f.extension.lowercase()
    return try {
      ZipFile(f).use { z ->
        when (ext) {
          "docx" -> docx(z)
          "xlsx" -> xlsx(z)
          "pptx" -> pptx(z)
          else -> err("This kind of file cannot be shown inside Diablo.")
        }
      }
    } catch (x: java.util.zip.ZipException) {
      err(if (ext == "docx" || ext == "xlsx" || ext == "pptx") "This file is damaged, or it is password-protected." else "This kind of file cannot be shown inside Diablo.")
    } catch (x: IllegalStateException) {
      err("This file is too large to show inside Diablo.")
    } catch (x: Throwable) {
      err("This file could not be read.")
    }
  }

  private fun docx(z: ZipFile): String {
    val ins = entry(z, "word/document.xml") ?: return err("This is not a Word document.")
    val p = parser(ins)
    val blocks = JSONArray()
    var chars = 0
    var truncated = false
    var inTbl = 0
    var rows: JSONArray? = null
    var row: JSONArray? = null
    var cell: StringBuilder? = null
    var para = StringBuilder()
    var level = 0
    var list = false
    var inText = false
    var ev = p.eventType
    while (ev != XmlPullParser.END_DOCUMENT) {
      when (ev) {
        XmlPullParser.START_TAG -> when (p.name) {
          "w:tbl" -> { inTbl++; if (inTbl == 1) rows = JSONArray() }
          "w:tr" -> if (inTbl == 1) row = JSONArray()
          "w:tc" -> if (inTbl == 1) cell = StringBuilder()
          "w:p" -> { para = StringBuilder(); level = 0; list = false }
          "w:pStyle" -> {
            val v = p.getAttributeValue(null, "w:val") ?: ""
            if (v.startsWith("Heading")) level = (v.removePrefix("Heading").toIntOrNull() ?: 1).coerceIn(1, 6) else if (v == "Title") level = 1
          }
          "w:numPr" -> list = true
          "w:t" -> inText = true
          "w:tab" -> para.append('\t')
          "w:br" -> para.append('\n')
        }
        XmlPullParser.TEXT -> if (inText) para.append(p.text)
        XmlPullParser.END_TAG -> when (p.name) {
          "w:t" -> inText = false
          "w:p" -> {
            val t = para.toString().trim()
            if (t.isNotEmpty()) {
              chars += t.length
              if (inTbl > 0) {
                cell?.let { if (it.isNotEmpty()) it.append('\n'); it.append(t) }
              } else {
                blocks.put(JSONObject().put("t", if (level > 0) "h" else if (list) "li" else "p").put("l", level).put("x", t))
              }
            }
          }
          "w:tc" -> if (inTbl == 1) { row?.put(cell?.toString() ?: ""); cell = null }
          "w:tr" -> if (inTbl == 1) { row?.let { rows?.put(it) }; row = null }
          "w:tbl" -> {
            if (inTbl == 1) rows?.let { blocks.put(JSONObject().put("t", "tbl").put("rows", it)) }
            inTbl--
          }
        }
      }
      if (chars > MAX_CHARS || blocks.length() > 8000) { truncated = true; break }
      ev = p.next()
    }
    var pictures = 0
    val names = z.entries()
    while (names.hasMoreElements()) if (names.nextElement().name.startsWith("word/media/")) pictures++
    return JSONObject().put("ok", true).put("kind", "docx").put("blocks", blocks).put("truncated", truncated).put("pictures", pictures).toString()
  }

  private fun colIndex(ref: String): Int {
    var n = 0
    for (ch in ref) {
      if (ch in 'A'..'Z') n = n * 26 + (ch - 'A' + 1) else break
    }
    return n - 1
  }

  private fun number(v: String): String {
    val d = v.toDoubleOrNull() ?: return v
    if (d == Math.rint(d) && Math.abs(d) < 1e15) return d.toLong().toString()
    return java.math.BigDecimal(d).round(java.math.MathContext(10)).stripTrailingZeros().toPlainString()
  }

  private fun xlsx(z: ZipFile): String {
    val shared = ArrayList<String>()
    entry(z, "xl/sharedStrings.xml")?.let { ins ->
      val p = parser(ins)
      var sb: StringBuilder? = null
      var inT = false
      var inPh = false
      var ev = p.eventType
      while (ev != XmlPullParser.END_DOCUMENT && shared.size < 300000) {
        when (ev) {
          XmlPullParser.START_TAG -> when (p.name) { "si" -> sb = StringBuilder(); "rPh" -> inPh = true; "t" -> inT = true }
          XmlPullParser.TEXT -> if (inT && !inPh) sb?.append(p.text)
          XmlPullParser.END_TAG -> when (p.name) { "t" -> inT = false; "rPh" -> inPh = false; "si" -> { shared.add(sb?.toString() ?: ""); sb = null } }
        }
        ev = p.next()
      }
    }
    // sheet names and where each one is stored
    val names = ArrayList<Pair<String, String>>()
    val targets = HashMap<String, String>()
    entry(z, "xl/_rels/workbook.xml.rels")?.let { ins ->
      val p = parser(ins)
      var ev = p.eventType
      while (ev != XmlPullParser.END_DOCUMENT) {
        if (ev == XmlPullParser.START_TAG && p.name == "Relationship") {
          val id = p.getAttributeValue(null, "Id") ?: ""
          val t = p.getAttributeValue(null, "Target") ?: ""
          targets[id] = if (t.startsWith("/")) t.removePrefix("/") else "xl/$t"
        }
        ev = p.next()
      }
    }
    val wb = entry(z, "xl/workbook.xml") ?: return err("This is not an Excel workbook.")
    run {
      val p = parser(wb)
      var ev = p.eventType
      while (ev != XmlPullParser.END_DOCUMENT) {
        if (ev == XmlPullParser.START_TAG && p.name == "sheet") {
          val n = p.getAttributeValue(null, "name") ?: "Sheet"
          val rid = p.getAttributeValue(null, "r:id") ?: ""
          targets[rid]?.let { names.add(Pair(n, it)) }
        }
        ev = p.next()
      }
    }
    val sheets = JSONArray()
    var truncated = false
    for ((n, target) in names.take(12)) {
      val ins = entry(z, target) ?: continue
      val p = parser(ins)
      val rows = JSONArray()
      var cur = ArrayList<String>()
      var rowNo = -1
      var colNo = 0
      var type = ""
      var inV = false
      var inT = false
      var text = StringBuilder()
      var rowCount = 0
      var ev = p.eventType
      while (ev != XmlPullParser.END_DOCUMENT) {
        when (ev) {
          XmlPullParser.START_TAG -> when (p.name) {
            "row" -> { cur = ArrayList(); rowNo = (p.getAttributeValue(null, "r") ?: "0").toIntOrNull() ?: 0 }
            "c" -> { type = p.getAttributeValue(null, "t") ?: ""; colNo = colIndex(p.getAttributeValue(null, "r") ?: "A1").coerceAtLeast(0); text = StringBuilder() }
            "v" -> inV = true
            "t" -> inT = true
          }
          XmlPullParser.TEXT -> if (inV || inT) text.append(p.text)
          XmlPullParser.END_TAG -> when (p.name) {
            "v" -> inV = false
            "t" -> inT = false
            "c" -> {
              if (colNo < 30) {
                while (cur.size < colNo) cur.add("")
                val raw = text.toString()
                cur.add(
                  when (type) {
                    "s" -> shared.getOrNull(raw.trim().toIntOrNull() ?: -1) ?: ""
                    "b" -> if (raw.trim() == "1") "TRUE" else "FALSE"
                    "inlineStr", "str", "e" -> raw
                    else -> number(raw.trim())
                  }
                )
              }
            }
            "row" -> {
              if (cur.any { it.isNotEmpty() }) {
                if (rowCount < 500) rows.put(JSONArray(cur)) else truncated = true
                rowCount++
              }
            }
          }
        }
        ev = p.next()
      }
      sheets.put(JSONObject().put("name", n).put("rows", rows).put("totalRows", rowCount))
    }
    return JSONObject().put("ok", true).put("kind", "xlsx").put("sheets", sheets).put("truncated", truncated).toString()
  }

  private fun pptx(z: ZipFile): String {
    val slides = ArrayList<Pair<Int, String>>()
    val all = z.entries()
    val re = Regex("^ppt/slides/slide(\\d+)\\.xml$")
    while (all.hasMoreElements()) {
      val n = all.nextElement().name
      re.find(n)?.let { slides.add(Pair(it.groupValues[1].toInt(), n)) }
    }
    if (slides.isEmpty()) return err("This is not a PowerPoint file.")
    slides.sortBy { it.first }
    val out = JSONArray()
    var chars = 0
    for ((no, name) in slides.take(300)) {
      val ins = entry(z, name) ?: continue
      val p = parser(ins)
      val lines = JSONArray()
      var para = StringBuilder()
      var inT = false
      var ev = p.eventType
      while (ev != XmlPullParser.END_DOCUMENT) {
        when (ev) {
          XmlPullParser.START_TAG -> when (p.name) { "a:p" -> para = StringBuilder(); "a:t" -> inT = true; "a:br" -> para.append('\n') }
          XmlPullParser.TEXT -> if (inT) para.append(p.text)
          XmlPullParser.END_TAG -> when (p.name) {
            "a:t" -> inT = false
            "a:p" -> { val t = para.toString().trim(); if (t.isNotEmpty()) { lines.put(t); chars += t.length } }
          }
        }
        ev = p.next()
      }
      out.put(JSONObject().put("n", no).put("lines", lines))
      if (chars > MAX_CHARS) break
    }
    return JSONObject().put("ok", true).put("kind", "pptx").put("slides", out).toString()
  }
}

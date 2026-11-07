package expo.modules.diablomedia

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/**
 * Lays out a report as a PDF: title, written parts, tables (wrapping cells, header repeated on every page),
 * a numbered source list and page numbers. Uses Android's own text engine, so ₦ and other symbols draw correctly.
 */
object ReportPdf {
  private const val ACCENT = 0xFFA31621.toInt()
  private const val GRID = 0xFFD9CFCF.toInt()
  private const val HEADER_FILL = 0xFFF3E4E4.toInt()
  private const val STRIPE = 0xFFFAF6F6.toInt()

  private fun paint(size: Float, bold: Boolean = false, color: Int = Color.BLACK, italic: Boolean = false): TextPaint =
    TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      textSize = size
      this.color = color
      typeface = Typeface.create(Typeface.SANS_SERIF, if (bold && italic) Typeface.BOLD_ITALIC else if (bold) Typeface.BOLD else if (italic) Typeface.ITALIC else Typeface.NORMAL)
    }

  private fun layout(text: String, p: TextPaint, width: Int, align: Layout.Alignment = Layout.Alignment.ALIGN_NORMAL): StaticLayout =
    StaticLayout.Builder.obtain(text, 0, text.length, p, maxOf(8, width))
      .setAlignment(align).setLineSpacing(2f, 1f).setIncludePad(false).build()

  private class Pager(val doc: PdfDocument, val pw: Int, val ph: Int, val margin: Float) {
    var pageNo = 0
    var page: PdfDocument.Page? = null
    var canvas: Canvas? = null
    var y = 0f
    val bottom: Float get() = ph - margin - 14f
    val width: Int get() = (pw - 2 * margin).toInt()
    private val footerPaint = paint(8f, color = 0xFF8A7E7E.toInt())

    fun newPage() {
      finish()
      pageNo++
      val p = doc.startPage(PdfDocument.PageInfo.Builder(pw, ph, pageNo).create())
      page = p
      canvas = p.canvas
      y = margin
    }

    fun finish() {
      val p = page ?: return
      canvas?.drawText("Page $pageNo  ·  Diablo AI", margin, ph - margin + 8f, footerPaint)
      doc.finishPage(p)
      page = null
      canvas = null
    }

    /** True when a new page had to be started. */
    fun ensure(h: Float): Boolean {
      if (page == null) {
        newPage()
        return true
      }
      if (y + h > bottom) {
        newPage()
        return true
      }
      return false
    }
  }

  private fun drawBlock(pg: Pager, text: String, p: TextPaint, gapAfter: Float) {
    if (text.isEmpty()) return
    val lay = layout(text, p, pg.width)
    var line = 0
    var guard = 0
    while (line < lay.lineCount && guard++ < 2000) {
      if (pg.page == null) pg.newPage()
      var space = pg.bottom - pg.y
      if (space < lay.getLineBottom(line) - lay.getLineTop(line)) {
        pg.newPage()
        space = pg.bottom - pg.y
      }
      val top = lay.getLineTop(line)
      var end = line
      while (end + 1 < lay.lineCount && lay.getLineBottom(end + 1) - top <= space) end++
      val cv = pg.canvas!!
      cv.save()
      cv.translate(pg.margin, pg.y - top)
      cv.clipRect(0f, top.toFloat(), pg.width.toFloat(), lay.getLineBottom(end).toFloat())
      lay.draw(cv)
      cv.restore()
      pg.y += (lay.getLineBottom(end) - top).toFloat()
      line = end + 1
    }
    pg.y += gapAfter
  }

  private fun drawTable(pg: Pager, cols: JSONArray, rows: JSONArray) {
    val n = cols.length()
    if (n == 0) return
    var sum = 0.0
    for (i in 0 until n) sum += cols.getJSONObject(i).optDouble("weight", 1.0)
    val widths = FloatArray(n) { i -> (pg.width * (cols.getJSONObject(i).optDouble("weight", 1.0) / sum)).toFloat() }
    val pad = 4f
    val head = paint(9.5f, bold = true)
    val body = paint(9.5f)
    val aligns = Array(n) { i -> if (cols.getJSONObject(i).optString("align") == "right") Layout.Alignment.ALIGN_OPPOSITE else Layout.Alignment.ALIGN_NORMAL }

    fun rowHeight(layouts: List<StaticLayout>): Float = (layouts.maxOfOrNull { it.height } ?: 0) + 2 * pad

    fun drawRow(layouts: List<StaticLayout>, h: Float, fill: Int?, gridColor: Int) {
      val cv = pg.canvas!!
      if (fill != null) {
        val f = Paint().apply { color = fill }
        cv.drawRect(pg.margin, pg.y, pg.margin + pg.width, pg.y + h, f)
      }
      var x = pg.margin
      for (i in 0 until n) {
        cv.save()
        cv.translate(x + pad, pg.y + pad)
        layouts[i].draw(cv)
        cv.restore()
        x += widths[i]
      }
      val line = Paint().apply { color = gridColor; strokeWidth = 0.6f }
      cv.drawLine(pg.margin, pg.y + h, pg.margin + pg.width, pg.y + h, line)
      pg.y += h
    }

    val headerLayouts = (0 until n).map { i -> layout(cols.getJSONObject(i).optString("title"), head, (widths[i] - 2 * pad).toInt(), aligns[i]) }
    val headerH = rowHeight(headerLayouts)
    pg.ensure(headerH + 30f)
    drawRow(headerLayouts, headerH, HEADER_FILL, GRID)

    for (r in 0 until rows.length()) {
      val row = rows.getJSONArray(r)
      val layouts = (0 until n).map { i -> layout(if (i < row.length()) row.optString(i) else "", body, (widths[i] - 2 * pad).toInt(), aligns[i]) }
      val h = minOf(rowHeight(layouts), pg.bottom - pg.margin - headerH)
      if (pg.ensure(h)) drawRow(headerLayouts, headerH, HEADER_FILL, GRID)
      drawRow(layouts, h, if (r % 2 == 1) STRIPE else null, GRID)
    }
    pg.y += 12f
  }

  fun render(json: String): ByteArray {
    val spec = JSONObject(json)
    val landscape = spec.optBoolean("landscape", false)
    val doc = PdfDocument()
    try {
      val pg = Pager(doc, if (landscape) 842 else 595, if (landscape) 595 else 842, 40f)
      pg.newPage()
      drawBlock(pg, spec.optString("title"), paint(20f, bold = true), 4f)
      val cv = pg.canvas!!
      cv.drawRect(pg.margin, pg.y, pg.margin + 60f, pg.y + 2.5f, Paint().apply { color = ACCENT })
      pg.y += 10f
      drawBlock(pg, spec.optString("subtitle"), paint(11f, color = 0xFF6B5E5E.toInt()), 14f)

      val sections = spec.optJSONArray("sections") ?: JSONArray()
      for (s in 0 until sections.length()) {
        val sec = sections.getJSONObject(s)
        val heading = sec.optString("heading")
        if (heading.isNotEmpty()) {
          pg.ensure(40f)
          drawBlock(pg, heading, paint(14f, bold = true), 6f)
        }
        val paras = sec.optJSONArray("paragraphs") ?: JSONArray()
        for (i in 0 until paras.length()) drawBlock(pg, paras.optString(i), paint(11f), 8f)
        val table = sec.optJSONObject("table")
        if (table != null) drawTable(pg, table.getJSONArray("columns"), table.getJSONArray("rows"))
      }

      val sources = spec.optJSONArray("sources") ?: JSONArray()
      if (sources.length() > 0) {
        pg.ensure(40f)
        drawBlock(pg, "Sources", paint(12f, bold = true), 4f)
        for (i in 0 until sources.length()) {
          val s = sources.getJSONObject(i)
          drawBlock(pg, "[" + s.optInt("n") + "] " + s.optString("url"), paint(8.5f, color = 0xFF4A4040.toInt()), 3f)
        }
      }
      val footer = spec.optString("footer")
      if (footer.isNotEmpty()) {
        pg.y += 8f
        drawBlock(pg, footer, paint(9f, color = 0xFF6B5E5E.toInt(), italic = true), 0f)
      }
      pg.finish()
      val out = ByteArrayOutputStream()
      doc.writeTo(out)
      return out.toByteArray()
    } finally {
      doc.close()
    }
  }
}

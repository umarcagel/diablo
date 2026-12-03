package expo.modules.diabloreader

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.ContextCompat
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.text.PDFTextStripper
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/** JS side of reading aloud. The speaking itself happens in ReaderService, with or without the app open. */
class DiabloReaderModule : Module() {
  private fun ctx(): Context = appContext.reactContext ?: throw IllegalStateException("The app is not ready yet.")

  private fun send(action: String) {
    val c = ctx()
    val i = Intent(c, ReaderService::class.java).setAction(action)
    ContextCompat.startForegroundService(c, i)
  }

  private fun load(id: String, title: String, text: String, startChunk: Int): Boolean {
    val chunks = Chunker.split(text)
    if (chunks.isEmpty()) return false
    ReaderState.docId = id
    ReaderState.title = title
    ReaderState.chunks = chunks
    ReaderState.index = startChunk.coerceIn(0, chunks.size - 1)
    ReaderState.loadRate(ctx())
    ReaderState.savePosition(ctx())
    return true
  }

  override fun definition() = ModuleDefinition {
    Name("DiabloReader")

    /** The text of a PDF with a form-feed character between pages, so questions can point to a page. */
    AsyncFunction("extractPdfPages") { uri: String ->
      val c = ctx()
      PDFBoxResourceLoader.init(c.applicationContext)
      val tmp = File(c.cacheDir, "reader-pages-${System.currentTimeMillis()}.pdf")
      try {
        val input = c.contentResolver.openInputStream(Uri.parse(uri)) ?: throw IllegalStateException("That PDF could not be opened.")
        input.use { ins -> tmp.outputStream().use { ins.copyTo(it) } }
        val doc = PDDocument.load(tmp)
        try {
          val pages = minOf(doc.numberOfPages, 600)
          val stripper = PDFTextStripper()
          val sb = StringBuilder()
          for (p in 1..pages) {
            stripper.startPage = p
            stripper.endPage = p
            sb.append(stripper.getText(doc).trim()).append('\u000c')
          }
          sb.toString()
        } finally {
          doc.close()
        }
      } catch (e: IllegalStateException) {
        throw e
      } catch (e: Exception) {
        throw IllegalStateException("That PDF could not be read (it may be protected or damaged).")
      } finally {
        tmp.delete()
      }
    }

    /** All the text of a PDF (embedded text only; scanned pages give nothing). */
    AsyncFunction("extractPdfText") { uri: String ->
      val c = ctx()
      PDFBoxResourceLoader.init(c.applicationContext)
      val tmp = File(c.cacheDir, "reader-src-${System.currentTimeMillis()}.pdf")
      try {
        val input = c.contentResolver.openInputStream(Uri.parse(uri)) ?: throw IllegalStateException("That PDF could not be opened.")
        input.use { ins -> tmp.outputStream().use { ins.copyTo(it) } }
        val doc = PDDocument.load(tmp)
        try {
          val pages = doc.numberOfPages
          val stripper = PDFTextStripper()
          val sb = StringBuilder()
          var p = 1
          while (p <= pages) {
            stripper.startPage = p
            stripper.endPage = minOf(pages, p + 19)
            sb.append(stripper.getText(doc)).append("\n\n")
            p += 20
          }
          sb.toString()
        } finally {
          doc.close()
        }
      } catch (e: IllegalStateException) {
        throw e
      } catch (e: Exception) {
        throw IllegalStateException("That PDF could not be read (it may be protected or damaged).")
      } finally {
        tmp.delete()
      }
    }

    /** The XML parts of a .docx or .xlsx file (name -> text), for reading on the phone. */
    AsyncFunction("readZipText") { uri: String, patterns: List<String> ->
      try {
        ZipText.read(ctx(), uri, patterns.map { Regex(it) })
      } catch (e: IllegalStateException) {
        throw e
      } catch (e: Exception) {
        throw IllegalStateException("That file could not be read (it may be protected or damaged).")
      }
    }

    /** Start reading new text. Returns false if there was nothing to read. */
    Function("start") { id: String, title: String, text: String, startChunk: Int ->
      val c = ctx()
      if (!load(id, title, text, startChunk)) return@Function false
      ReaderState.saveText(c, id, text)
      send(ReaderService.ACTION_START)
      true
    }

    /** Continue a document that was read before, from where it stopped. */
    Function("resumeDoc") { id: String ->
      val c = ctx()
      val text = ReaderState.loadText(c, id) ?: return@Function false
      if (!load(id, ReaderState.savedTitle(c, id), text, ReaderState.savedChunk(c, id))) return@Function false
      send(ReaderService.ACTION_START)
      true
    }

    Function("control") { cmd: String ->
      val action = when (cmd) {
        "pause" -> ReaderService.ACTION_PAUSE
        "resume" -> ReaderService.ACTION_RESUME
        "stop" -> ReaderService.ACTION_STOP
        "back" -> ReaderService.ACTION_BACK
        "forward" -> ReaderService.ACTION_FORWARD
        "faster" -> ReaderService.ACTION_FASTER
        "slower" -> ReaderService.ACTION_SLOWER
        else -> null
      }
      // Pause/stop/back/forward need an active session; resume also works for the last document.
      if (action != null && (ReaderState.active || ReaderState.chunks.isNotEmpty())) send(action)
      ReaderState.statusJson()
    }

    Function("status") { ReaderState.statusJson() }
    Function("library") { ReaderState.library(ctx()).toString() }
    Function("removeDoc") { id: String -> ReaderState.remove(ctx(), id) }
  }
}

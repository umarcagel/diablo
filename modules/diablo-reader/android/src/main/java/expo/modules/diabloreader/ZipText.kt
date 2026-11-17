package expo.modules.diabloreader

import android.content.Context
import android.net.Uri
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.zip.ZipInputStream

/** Reads the XML parts of an Office file (.docx, .xlsx), which are zip files. Size limits protect against "zip bombs". */
object ZipText {
  private const val MAX_ENTRY = 25L * 1024 * 1024
  private const val MAX_TOTAL = 60L * 1024 * 1024
  private const val MAX_ENTRIES = 400

  fun read(context: Context, uri: String, wanted: List<Regex>): String {
    val input = context.contentResolver.openInputStream(Uri.parse(uri)) ?: throw IllegalStateException("That file could not be opened.")
    val out = JSONObject()
    var total = 0L
    var seen = 0
    ZipInputStream(input.buffered()).use { zip ->
      while (true) {
        val e = zip.nextEntry ?: break
        if (++seen > MAX_ENTRIES) break
        if (e.isDirectory || wanted.none { it.matches(e.name) }) continue
        val buf = ByteArray(64 * 1024)
        val bos = ByteArrayOutputStream()
        var n: Int
        var size = 0L
        while (zip.read(buf).also { n = it } > 0) {
          size += n
          total += n
          if (size > MAX_ENTRY || total > MAX_TOTAL) throw IllegalStateException("That document is too large to read.")
          bos.write(buf, 0, n)
        }
        out.put(e.name, bos.toString("UTF-8"))
      }
    }
    if (out.length() == 0) throw IllegalStateException("That doesn't look like a Word or Excel file (it may be protected or damaged).")
    return out.toString()
  }
}

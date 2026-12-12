package expo.modules.diablolink

import android.os.Environment
import java.io.File
import java.io.IOException

/**
 * Saves a small file so that a crash, a killed app or a full disk in the middle of saving can never leave it half written:
 * the new text goes to a temporary file first, the last good copy is kept as ".bak", and only then does the new file take its place.
 * Reading falls back to the backup when the main file is missing or unreadable.
 */
object SafeFile {
  fun write(f: File, text: String) {
    val tmp = File(f.path + ".tmp")
    val bak = File(f.path + ".bak")
    tmp.writeText(text)
    if (tmp.length() == 0L && text.isNotEmpty()) { tmp.delete(); throw IOException("nothing was written") }
    if (f.exists() && f.length() > 0) { try { f.copyTo(bak, overwrite = true) } catch (e: Exception) { LinkLog.problem("backup of ${f.name}", e) } }
    if (!tmp.renameTo(f)) {
      f.delete()
      if (!tmp.renameTo(f)) throw IOException("could not replace ${f.name}")
    }
  }

  /** Returns what the parser makes of the main file, or of the backup if the main one cannot be read. */
  fun <T> read(f: File, parse: (String) -> T): T? {
    for (c in listOf(f, File(f.path + ".bak"))) {
      try {
        if (!c.exists()) continue
        val t = c.readText()
        if (t.isBlank()) continue
        return parse(t)
      } catch (e: Exception) {
        LinkLog.problem("reading ${c.name}", e)
      }
    }
    return null
  }
}

/** The one place that turns where a file is said to be into where it really is, and says why it cannot be used. */
object LinkPaths {
  /** The Files page names things from the storage root ("Download/a.apk"); everything else needs the full path. */
  fun resolve(p: String): String {
    val t = p.trim()
    if (t.isEmpty() || t.startsWith("/") || t.startsWith("content:")) return t
    if (t.startsWith("file://")) return android.net.Uri.parse(t).path ?: t
    return File(Environment.getExternalStorageDirectory(), t).path
  }

  /** null when the file can be read, otherwise a plain-words reason. */
  fun problem(p: String): String? {
    val path = resolve(p)
    if (path.isEmpty()) return "No file was given."
    if (path.startsWith("content:")) return null
    val f = File(path)
    if (!f.exists()) return "The file was moved, renamed or deleted on this phone."
    if (!f.isFile) return "That is a folder, not a file."
    if (!f.canRead()) return "Diablo is not allowed to read that file. Give Diablo all-files access in Settings."
    return null
  }
}

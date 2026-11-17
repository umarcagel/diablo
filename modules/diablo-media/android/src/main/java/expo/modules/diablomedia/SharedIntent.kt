package expo.modules.diablomedia

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** Reads what another app shared to Diablo (text, links, pictures, PDFs). Files are copied into the app's cache at once because Android only lets us open them for a short time. */
object SharedIntent {
  @Volatile var pending: Intent? = null
  private const val MAX_FILES = 30
  private const val MAX_BYTES = 40L * 1024 * 1024

  private fun streamsOf(intent: Intent): List<Uri> {
    val out = ArrayList<Uri>()
    try {
      if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
        val list = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else @Suppress("DEPRECATION") intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
        if (list != null) out.addAll(list)
      } else {
        val one = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        else @Suppress("DEPRECATION") intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
        if (one != null) out.add(one)
      }
      val clip = intent.clipData
      if (out.isEmpty() && clip != null) for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let { out.add(it) }
    } catch (e: Exception) {
      // a malformed share just gives no files
    }
    return out.take(MAX_FILES)
  }

  private fun displayName(cr: ContentResolver, uri: Uri, fallback: String): String {
    try {
      cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst()) { val n = c.getString(0); if (!n.isNullOrBlank()) return n }
      }
    } catch (e: Exception) {}
    return fallback
  }

  /** JSON: { text, subject, files: [{ path, name, mime, size }] } or {} when there is nothing to take. */
  fun take(context: Context, intent: Intent?): String {
    if (intent == null) return "{}"
    if (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE) return "{}"
    val cr = context.contentResolver
    val dir = File(context.cacheDir, "shared").apply { mkdirs() }
    // clear leftovers from earlier shares
    dir.listFiles()?.filter { System.currentTimeMillis() - it.lastModified() > 24 * 3600 * 1000L }?.forEach { it.delete() }
    val files = JSONArray()
    val stamp = System.currentTimeMillis()
    for ((i, uri) in streamsOf(intent).withIndex()) {
      try {
        val mime = cr.getType(uri) ?: intent.type ?: "application/octet-stream"
        val name = displayName(cr, uri, "shared-$i")
        val safe = name.replace(Regex("[^A-Za-z0-9._ -]"), "_").take(80)
        val out = File(dir, "$stamp-$i-$safe")
        var total = 0L
        cr.openInputStream(uri)?.use { ins ->
          out.outputStream().use { os ->
            val buf = ByteArray(64 * 1024)
            while (true) {
              val n = ins.read(buf)
              if (n < 0) break
              total += n
              if (total > MAX_BYTES) throw IllegalStateException("too big")
              os.write(buf, 0, n)
            }
          }
        } ?: continue
        files.put(JSONObject().put("path", "file://" + out.absolutePath).put("name", name).put("mime", mime).put("size", total))
      } catch (e: Exception) {
        // skip this file, keep the others
      }
    }
    val text = intent.getStringExtra(Intent.EXTRA_TEXT) ?: ""
    val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: ""
    if (text.isEmpty() && files.length() == 0) return "{}"
    return JSONObject().put("text", text.take(200_000)).put("subject", subject.take(200)).put("files", files).toString()
  }
}

package expo.modules.diabloreader

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** What is being read, shared by the service and the module (same process). Position is saved on the phone after every piece. */
object ReaderState {
  @Volatile var docId: String = ""
  @Volatile var title: String = ""
  @Volatile var chunks: List<String> = emptyList()
  @Volatile var index: Int = 0
  @Volatile var playing: Boolean = false
  @Volatile var active: Boolean = false
  @Volatile var rate: Float = 1.0f

  private const val PREFS = "diablo_reader"

  fun dir(c: Context): File = File(c.filesDir, "reader").apply { mkdirs() }
  private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun loadRate(c: Context) {
    rate = prefs(c).getFloat("rate", 1.0f).coerceIn(0.5f, 2.0f)
  }
  fun saveRate(c: Context) = prefs(c).edit().putFloat("rate", rate).apply()

  fun saveText(c: Context, id: String, text: String) {
    File(dir(c), safe(id) + ".txt").writeText(text, Charsets.UTF_8)
  }
  fun loadText(c: Context, id: String): String? {
    val f = File(dir(c), safe(id) + ".txt")
    return if (f.exists()) f.readText(Charsets.UTF_8) else null
  }
  private fun safe(id: String) = id.replace(Regex("[^A-Za-z0-9_-]"), "_").take(80)

  fun library(c: Context): JSONArray {
    return try { JSONArray(prefs(c).getString("library", "[]")) } catch (e: Exception) { JSONArray() }
  }

  /** Remember title, position and length of a document. */
  fun savePosition(c: Context) {
    if (docId.isEmpty()) return
    val old = library(c)
    val arr = JSONArray()
    val entry = JSONObject().put("id", docId).put("title", title).put("chunk", index).put("total", chunks.size).put("updatedAt", System.currentTimeMillis())
    arr.put(entry)
    for (i in 0 until old.length()) {
      val o = old.optJSONObject(i) ?: continue
      if (o.optString("id") != docId && arr.length() < 20) arr.put(o)
    }
    prefs(c).edit().putString("library", arr.toString()).apply()
  }

  fun remove(c: Context, id: String) {
    val old = library(c)
    val arr = JSONArray()
    for (i in 0 until old.length()) {
      val o = old.optJSONObject(i) ?: continue
      if (o.optString("id") != id) arr.put(o)
    }
    prefs(c).edit().putString("library", arr.toString()).apply()
    File(dir(c), safe(id) + ".txt").delete()
  }

  fun savedChunk(c: Context, id: String): Int {
    val lib = library(c)
    for (i in 0 until lib.length()) {
      val o = lib.optJSONObject(i) ?: continue
      if (o.optString("id") == id) return o.optInt("chunk", 0)
    }
    return 0
  }
  fun savedTitle(c: Context, id: String): String {
    val lib = library(c)
    for (i in 0 until lib.length()) {
      val o = lib.optJSONObject(i) ?: continue
      if (o.optString("id") == id) return o.optString("title", "Reading")
    }
    return "Reading"
  }

  fun statusJson(): String {
    val state = if (!active) "idle" else if (playing) "playing" else "paused"
    return JSONObject().put("state", state).put("docId", docId).put("title", title)
      .put("chunk", index).put("total", chunks.size).put("rate", rate.toDouble()).toString()
  }
}

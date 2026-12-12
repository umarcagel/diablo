package expo.modules.diablolink

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** What the phone has put out for the user's PC to pick up: text and files (a file is read from where it already is, never copied). */
object PcOutbox {
  private const val MAX = 100

  private fun file(ctx: Context) = File(ctx.filesDir, "pc-outbox.json")
  private fun load(ctx: Context): JSONArray = SafeFile.read(file(ctx)) { JSONArray(it) } ?: JSONArray()

  @Synchronized fun add(ctx: Context, item: JSONObject) {
    val old = load(ctx)
    val out = JSONArray()
    item.put("id", LinkConfig.randomHex(6)).put("ts", System.currentTimeMillis())
    out.put(item)
    for (i in 0 until minOf(old.length(), MAX - 1)) out.put(old.getJSONObject(i))
    try { SafeFile.write(file(ctx), out.toString()) } catch (e: Exception) { LinkLog.problem("saving PC outbox", e) }
  }

  @Synchronized fun list(ctx: Context): JSONArray {
    val a = load(ctx)
    val out = JSONArray()
    for (i in 0 until a.length()) {
      val o = JSONObject(a.getJSONObject(i).toString())
      o.remove("uri")
      out.put(o)
    }
    return out
  }

  @Synchronized fun uriOf(ctx: Context, id: String): Pair<String, String>? {
    val a = load(ctx)
    for (i in 0 until a.length()) {
      val o = a.getJSONObject(i)
      if (o.optString("id") == id && o.optString("uri").isNotBlank()) return Pair(o.getString("uri"), o.optString("title", "file"))
    }
    return null
  }

  @Synchronized fun clear(ctx: Context) { try { file(ctx).delete() } catch (e: Exception) {} }
}

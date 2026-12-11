package expo.modules.diablolink

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.atomic.AtomicLong

/** What is being sent or received right now, for the progress bar. */
object Xfer {
  @Volatile var name = ""
  @Volatile var total = 0L
  @Volatile var active = false
  @Volatile var dir = ""
  @Volatile var who = ""
  val done = AtomicLong(0)
  fun begin(n: String, t: Long, d: String = "send", w: String = "") { name = n; total = t; dir = d; who = w; done.set(0); active = true }
  fun add(n: Int) { done.addAndGet(n.toLong()) }
  fun finish() { active = false }
  fun json(): String = JSONObject().put("name", name).put("total", total).put("done", done.get()).put("active", active).put("dir", dir).put("who", who).toString()
}

/** Things other phones have sent that the app has not picked up yet (notes, links, files, rings). Survives the app being closed. */
object Inbox {
  @Synchronized fun add(o: JSONObject) {
    val ctx = LinkConfig.ctxApp ?: return
    try {
      o.put("ts", System.currentTimeMillis())
      File(ctx.filesDir, "link-inbox.jsonl").appendText(o.toString() + "\n")
    } catch (e: Exception) {}
  }

  @Synchronized fun take(ctx: Context): String {
    val f = File(ctx.filesDir, "link-inbox.jsonl")
    val out = JSONArray()
    try {
      if (f.exists()) {
        f.readLines().forEach { l -> try { if (l.isNotBlank()) out.put(JSONObject(l)) } catch (e: Exception) {} }
        f.delete()
      }
    } catch (e: Exception) {}
    return out.toString()
  }
}

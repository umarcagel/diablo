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
  fun finish() {
    val was = active
    active = false
    if (!was) return
    try {
      val n = name; val t = total; val d = done.get(); val w = who; val send = dir != "receive"
      val peer = if (w.isBlank()) "the PC" else w
      val whole = t <= 0 || d >= t
      val text = if (whole) (if (send) "Sent $n (${Fmt.size(d)}) to $peer" else "Received $n (${Fmt.size(d)}) from $peer")
        else (if (send) "Sending $n to $peer stopped after ${Fmt.size(d)} of ${Fmt.size(t)}" else "Receiving $n from $peer stopped after ${Fmt.size(d)} of ${Fmt.size(t)}")
      NativeLog.add(LinkConfig.ctxApp, if (send) "send" else "receive", "file", whole, text, d, w)
    } catch (e: Exception) {}
  }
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

/** A short history of what was sent, received or failed, kept on this phone only. */
object LinkLog {
  @Synchronized fun add(kind: String, name: String, peer: String, note: String = "") {
    val ctx = LinkConfig.ctxApp ?: return
    try {
      val f = File(ctx.filesDir, "link-log.jsonl")
      f.appendText(JSONObject().put("ts", System.currentTimeMillis()).put("kind", kind).put("name", name.take(120)).put("peer", peer.take(60)).put("note", note.take(160)).toString() + "\n")
      if (f.length() > 120_000) { val keep = f.readLines().takeLast(250); f.writeText(keep.joinToString("\n") + "\n") }
    } catch (e: Exception) {}
  }
  /** Something went wrong that nobody asked about (a notification, a backup copy…): keep a short note so it can be seen in the Send log. */
  fun problem(where: String, e: Throwable) {
    try { add("problem", where, "", (e.javaClass.simpleName + (e.message?.let { ": $it" } ?: "")).take(150)) } catch (x: Exception) {}
  }
  @Synchronized fun tail(n: Int): String {
    val ctx = LinkConfig.ctxApp ?: return "[]"
    val out = JSONArray()
    try {
      val f = File(ctx.filesDir, "link-log.jsonl")
      if (f.exists()) f.readLines().takeLast(n).reversed().forEach { try { out.put(JSONObject(it)) } catch (e: Exception) {} }
    } catch (e: Exception) {}
    return out.toString()
  }
  @Synchronized fun clear() { try { LinkConfig.ctxApp?.let { File(it.filesDir, "link-log.jsonl").delete() } } catch (e: Exception) {} }
}

package expo.modules.diablolink

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Activity log for the parts of Diablo that work without the app's screens: every entry is one line in a file that survives the app
 * being closed. The app merges the lines into the activity log the next time it runs. Nothing here ever stores keys, audio or private text.
 */
object NativeLog {
  private val lock = Any()
  private fun file(c: Context) = File(c.applicationContext.filesDir, "native-activity.jsonl")
  private fun taken(c: Context) = File(c.applicationContext.filesDir, "native-activity.taken")

  /** cat: file | note | task | alarm | backup | sync | device | ai | phone | other */
  fun add(c: Context?, tool: String, cat: String, ok: Boolean, summary: String, size: Long = -1, who: String = "") {
    if (c == null) return
    try {
      val o = JSONObject().put("at", java.time.Instant.now().toString()).put("tool", tool).put("cat", cat).put("ok", ok).put("summary", summary.take(280)).put("where", "device")
      if (size >= 0) o.put("size", size)
      if (who.isNotBlank()) o.put("who", who.take(60))
      synchronized(lock) { FileOutputStream(file(c), true).use { it.write((o.toString() + "\n").toByteArray()) } }
    } catch (e: Throwable) {}
  }

  // Streaming a video from the phone makes hundreds of small requests: they are added up and written as one line.
  private class Rng(var bytes: Long, var first: Long, var last: Long)
  private val ranges = HashMap<String, Rng>()
  fun range(c: Context?, name: String, who: String, bytes: Long) {
    val now = System.currentTimeMillis()
    synchronized(ranges) {
      val k = "$who|$name"; val r = ranges.getOrPut(k) { Rng(0, now, now) }
      r.bytes += bytes; r.last = now
    }
    flushRanges(c, false)
  }
  /** Writes finished streams (quiet for a minute, or when force is true). Called now and then by the connection service. */
  fun flushRanges(c: Context?, force: Boolean) {
    if (c == null) return
    val done = ArrayList<Pair<String, Rng>>()
    synchronized(ranges) {
      val now = System.currentTimeMillis()
      val it = ranges.entries.iterator()
      while (it.hasNext()) { val e = it.next(); if (force || now - e.value.last > 60_000) { done.add(Pair(e.key, e.value)); it.remove() } }
    }
    for ((k, r) in done) { val who = k.substringBefore("|"); val name = k.substringAfter("|"); add(c, "stream", "file", true, "Streamed $name (${Fmt.size(r.bytes)}) to ${if (who.isBlank()) "the PC" else who}", r.bytes, who) }
  }

  /** Hands the waiting lines to the app. They stay in a second file until the app confirms it saved them, so a crash loses nothing. */
  fun take(c: Context): String {
    synchronized(lock) {
      val out = org.json.JSONArray()
      try {
        val t = taken(c); val f = file(c)
        if (f.exists()) { if (t.exists()) t.appendText(f.readText()) else f.renameTo(t); f.delete() }
        if (t.exists()) t.readLines().forEach { l -> try { if (l.isNotBlank()) out.put(JSONObject(l)) } catch (e: Throwable) {} }
      } catch (e: Throwable) {}
      return out.toString()
    }
  }
  fun confirm(c: Context): Boolean { synchronized(lock) { try { taken(c).delete() } catch (e: Throwable) {} }; return true }
}

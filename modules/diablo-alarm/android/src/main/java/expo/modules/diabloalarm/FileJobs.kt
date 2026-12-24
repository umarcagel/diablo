package expo.modules.diabloalarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import android.os.PowerManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Copy, move and zip as background jobs: they report progress, can be cancelled, and never block the screen.
 * The screen starts a job, then asks for its status every moment until it is finished.
 * A name clash is settled by the screen's choice: "keep" (a "(1)" name), "skip" or "replace"
 * (the old file goes to the recycle folder first, so it can be brought back).
 */
object FileJobs {
  class Job(val id: String, val kind: String) {
    @Volatile var total = 0L
    @Volatile var done = 0L
    @Volatile var files = 0
    @Volatile var current = ""
    @Volatile var state = "running"
    @Volatile var cancel = false
    @Volatile var result = ""
    @Volatile var startedAt = System.currentTimeMillis()
    @Volatile var finishedAt = 0L
  }

  private class Cancelled : Exception()

  private val jobs = ConcurrentHashMap<String, Job>()
  private const val CHANNEL = "diablo_files_q"

  private fun err(msg: String) = JSONObject().put("error", msg).toString()

  private fun sizeOf(f: File): Long {
    if (f.isFile) return f.length()
    var n = 0L
    for (k in f.listFiles() ?: emptyArray()) n += sizeOf(k)
    return n
  }

  private fun sameFolder(a: File?, b: File): Boolean = try { a != null && a.canonicalPath == b.canonicalPath } catch (e: Exception) { false }

  private fun insideSelf(src: File, dest: File): Boolean = try {
    val p = src.canonicalPath
    val c = dest.canonicalPath
    c == p || c.startsWith("$p/")
  } catch (e: Exception) { false }

  /** Names in `paths` that already exist in the destination folder (items that are already in it are not clashes). */
  fun conflicts(pathsJson: String, toFolder: String, move: Boolean): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    val dest = PhoneControl.safe(toFolder) ?: return err("That destination is not available to Diablo AI.")
    val list = try { JSONArray(pathsJson) } catch (e: Exception) { return err("The list of files was not understood.") }
    val names = JSONArray()
    for (i in 0 until list.length()) {
      val src = PhoneControl.safe(list.optString(i)) ?: continue
      if (sameFolder(src.parentFile, dest)) continue
      if (File(dest, src.name).exists()) names.put(src.name)
    }
    return JSONObject().put("ok", true).put("names", names).toString()
  }

  fun start(c: Context, kind: String, pathsJson: String, toFolder: String, policy: String, name: String): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    if (kind != "copy" && kind != "move" && kind != "zip") return err("That kind of job is not known.")
    val list = try { JSONArray(pathsJson) } catch (e: Exception) { return err("The list of files was not understood.") }
    val srcs = ArrayList<String>()
    for (i in 0 until list.length()) srcs.add(list.optString(i))
    if (srcs.isEmpty()) return err("There is nothing to do.")
    var dest: File? = null
    if (kind != "zip") {
      dest = PhoneControl.safe(toFolder) ?: return err("That destination is not available to Diablo AI.")
      if (!dest.exists()) dest.mkdirs()
      if (!dest.isDirectory) return err("The destination is not a folder.")
    }
    // Forget finished jobs older than ten minutes.
    val now = System.currentTimeMillis()
    for ((k, j) in jobs) if (j.state != "running" && now - j.finishedAt > 600_000) jobs.remove(k)

    val job = Job(java.util.UUID.randomUUID().toString().take(8), kind)
    jobs[job.id] = job
    val app = c.applicationContext
    Thread({
      var lock: PowerManager.WakeLock? = null
      try {
        lock = (app.getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "diablo:filejob")
        lock.acquire(30 * 60 * 1000L)
      } catch (e: Exception) { }
      try {
        val out = if (kind == "zip") runZip(app, job, srcs, name) else runTransfer(app, job, srcs, dest!!, kind == "copy", policy)
        job.result = out
        job.state = if (job.cancel) "cancelled" else "done"
        NativeLog.add(app, "Files", "file", !job.cancel, (if (job.cancel) "A file " else "A file ") + kind + (if (job.cancel) " was cancelled." else " finished."))
      } catch (e: Exception) {
        NativeLog.add(app, "Files", "file", false, "A file " + kind + " did not finish: " + (e.message ?: "unknown problem"))
        job.result = JSONObject().put("error", "It did not finish: " + (e.message ?: "unknown problem")).toString()
        job.state = "failed"
      } finally {
        job.finishedAt = System.currentTimeMillis()
        try { lock?.release() } catch (e: Exception) { }
        clearNotice(app, job)
      }
    }, "diablo-filejob").start()
    return JSONObject().put("ok", true).put("id", job.id).toString()
  }

  fun status(id: String): String {
    val j = jobs[id] ?: return err("That job is not known.")
    val o = JSONObject().put("ok", true).put("state", j.state).put("kind", j.kind).put("total", j.total).put("done", j.done).put("files", j.files).put("current", j.current)
    if (j.state != "running") {
      o.put("result", try { JSONObject(j.result) } catch (e: Exception) { JSONObject() })
    }
    return o.toString()
  }

  fun cancel(id: String): String {
    jobs[id]?.cancel = true
    return JSONObject().put("ok", true).toString()
  }

  fun clear(id: String): String {
    jobs.remove(id)
    return JSONObject().put("ok", true).toString()
  }

  // ---- notification: shown only for jobs that take more than a few seconds ----

  private fun notice(c: Context, j: Job) {
    try {
      if (System.currentTimeMillis() - j.startedAt < 3000) return
      val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(NotificationChannel(CHANNEL, "File jobs", NotificationManager.IMPORTANCE_MIN))
      val b = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(c, CHANNEL) else Notification.Builder(c)
      val pct = if (j.total > 0) ((j.done * 100) / j.total).toInt().coerceIn(0, 100) else 0
      b.setSmallIcon(android.R.drawable.stat_sys_download)
        .setContentTitle(when (j.kind) { "zip" -> "Zipping"; "move" -> "Moving"; else -> "Copying" })
        .setContentText(j.current)
        .setProgress(100, pct, j.total <= 0)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
      nm.notify(j.id.hashCode(), b.build())
    } catch (e: Exception) { }
  }

  private fun clearNotice(c: Context, j: Job) {
    try { (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(j.id.hashCode()) } catch (e: Exception) { }
  }

  private var lastNotice = 0L
  private fun tick(c: Context, j: Job) {
    val now = System.currentTimeMillis()
    if (now - lastNotice > 800) { lastNotice = now; notice(c, j) }
  }

  // ---- copy and move ----

  private fun copyFile(c: Context, job: Job, src: File, dst: File) {
    dst.parentFile?.mkdirs()
    try {
      FileInputStream(src).use { i ->
        FileOutputStream(dst).use { o ->
          val buf = ByteArray(256 * 1024)
          while (true) {
            if (job.cancel) throw Cancelled()
            val n = i.read(buf)
            if (n < 0) break
            o.write(buf, 0, n)
            job.done += n
            tick(c, job)
          }
        }
      }
    } catch (e: Exception) {
      try { dst.delete() } catch (x: Exception) { }
      throw e
    }
    try { dst.setLastModified(src.lastModified()) } catch (e: Exception) { }
    job.files++
  }

  private fun copyTree(c: Context, job: Job, src: File, dst: File) {
    if (src.isDirectory) {
      dst.mkdirs()
      for (k in src.listFiles() ?: emptyArray()) copyTree(c, job, k, File(dst, k.name))
    } else copyFile(c, job, src, dst)
  }

  private fun runTransfer(c: Context, job: Job, raws: List<String>, dest: File, copy: Boolean, policy: String): String {
    val srcs = raws.map { PhoneControl.safe(it) }
    for (s in srcs) if (s != null && s.exists()) job.total += sizeOf(s)
    val done = JSONArray()
    val failed = JSONArray()
    var skipped = 0
    for ((idx, src) in srcs.withIndex()) {
      if (job.cancel) break
      val raw = raws[idx]
      if (src == null) { failed.put(JSONObject().put("path", raw).put("why", "Not available to Diablo AI.")); continue }
      val from = PhoneControl.relOf(src)
      if (!src.exists()) { failed.put(JSONObject().put("path", from).put("why", "That file does not exist.")); continue }
      if (src.isDirectory && insideSelf(src, dest)) { failed.put(JSONObject().put("path", from).put("why", "A folder cannot go inside itself.")); continue }
      val same = sameFolder(src.parentFile, dest)
      if (!copy && same) { failed.put(JSONObject().put("path", from).put("why", "It is already in that folder.")); continue }
      val size = sizeOf(src)
      var target = File(dest, src.name)
      if (target.exists()) {
        if (same) target = PhoneControl.uniqueTarget(dest, src.name)
        else when (policy) {
          "skip" -> { skipped++; job.done += size; continue }
          "replace" -> {
            // The old file goes to the recycle folder, so Undo can bring it back.
            val moved = try { JSONObject(PhoneControl.trash(PhoneControl.relOf(target))) } catch (e: Exception) { null }
            if (moved == null || moved.has("error")) { failed.put(JSONObject().put("path", from).put("why", "The old file could not be replaced.")); job.done += size; continue }
          }
          else -> target = PhoneControl.uniqueTarget(dest, src.name)
        }
      }
      job.current = src.name
      try {
        if (copy) {
          copyTree(c, job, src, target)
        } else if (src.renameTo(target)) {
          job.done += size
          job.files++
        } else {
          copyTree(c, job, src, target)
          if (!src.deleteRecursively()) {
            done.put(JSONArray().put(from).put(PhoneControl.relOf(target)))
            failed.put(JSONObject().put("path", from).put("why", "Copied, but the original could not be removed."))
            continue
          }
        }
        done.put(JSONArray().put(from).put(PhoneControl.relOf(target)))
      } catch (e: Cancelled) {
        try { target.deleteRecursively() } catch (x: Exception) { }
        break
      } catch (e: Exception) {
        try { if (target.exists() && copy) target.deleteRecursively() } catch (x: Exception) { }
        failed.put(JSONObject().put("path", from).put("why", "It could not be " + (if (copy) "copied." else "moved.") + " There may not be enough space."))
      }
    }
    return JSONObject().put("ok", true).put("done", done).put("failed", failed).put("skipped", skipped).put("cancelled", job.cancel).put("bytes", job.done).toString()
  }

  // ---- zip ----

  private fun runZip(c: Context, job: Job, raws: List<String>, name: String): String {
    val srcs = ArrayList<File>()
    for (r in raws) { val f = PhoneControl.safe(r) ?: continue; if (f.exists()) srcs.add(f) }
    if (srcs.isEmpty()) return err("There is nothing to zip.")
    for (s in srcs) job.total += sizeOf(s)
    val base = name.trim().ifEmpty { if (srcs.size == 1) srcs[0].name else "Archive" }.removeSuffix(".zip").replace("/", "_")
    val out = PhoneControl.uniqueTarget(srcs[0].parentFile ?: srcs[0], "$base.zip")
    val used = HashSet<String>()
    fun entryName(n: String): String {
      if (used.add(n)) return n
      val dot = n.lastIndexOf('.').let { if (it > n.lastIndexOf('/')) it else -1 }
      var i = 2
      while (true) {
        val cand = if (dot > 0) n.substring(0, dot) + " ($i)" + n.substring(dot) else "$n ($i)"
        if (used.add(cand)) return cand
        i++
      }
    }
    try {
      ZipOutputStream(FileOutputStream(out).buffered()).use { z ->
        fun add(f: File, prefix: String) {
          if (job.cancel) throw Cancelled()
          if (f.isDirectory) {
            for (k in f.listFiles() ?: emptyArray()) add(k, prefix + f.name + "/")
          } else {
            if (f.canonicalPath == out.canonicalPath) return
            job.current = f.name
            z.putNextEntry(ZipEntry(entryName(prefix + f.name)))
            FileInputStream(f).use { i ->
              val buf = ByteArray(128 * 1024)
              while (true) {
                if (job.cancel) throw Cancelled()
                val n = i.read(buf)
                if (n < 0) break
                z.write(buf, 0, n)
                job.done += n
                tick(c, job)
              }
            }
            z.closeEntry()
            job.files++
          }
        }
        for (f in srcs) add(f, "")
      }
    } catch (e: Cancelled) {
      try { out.delete() } catch (x: Exception) { }
      return JSONObject().put("ok", true).put("cancelled", true).put("files", job.files).toString()
    } catch (e: Exception) {
      try { out.delete() } catch (x: Exception) { }
      return err("The zip could not be made. There may not be enough space.")
    }
    return JSONObject().put("ok", true).put("path", PhoneControl.relOf(out)).put("files", job.files).toString()
  }
}

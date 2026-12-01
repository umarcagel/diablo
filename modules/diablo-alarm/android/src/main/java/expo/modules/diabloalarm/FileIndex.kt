package expo.modules.diabloalarm

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.database.sqlite.SQLiteDatabase
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.pdf.PdfRenderer
import android.os.BatteryManager
import android.os.Environment
import android.os.ParcelFileDescriptor
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * A private index of the phone's files, kept in this app's own database.
 * Pass 1 lists every file (fast). Pass 2 reads inside files in small batches: text files, Word documents,
 * photos (text in the picture plus what it shows) and the first pages of PDFs. All reading happens on the phone.
 */
object FileIndex {
  private val root: File get() = Environment.getExternalStorageDirectory()

  /** Real file for an index path; memory-card files start with the card's name. */
  private fun abs(rel: String): File = PhoneControl.safe(rel, true) ?: File(root, rel)
  @Volatile private var running = false
  @Volatile private var phase = "idle"
  @Volatile private var lastRun = 0L

  private fun open(c: Context): SQLiteDatabase {
    val db = SQLiteDatabase.openOrCreateDatabase(File(c.filesDir, "diablo_index.db"), null)
    // Readers (search, storage numbers) must not be locked out while the long scan writes.
    try { db.enableWriteAheadLogging() } catch (e: Exception) { }
    db.execSQL("CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, name TEXT, kind TEXT, size INTEGER, modified INTEGER, label TEXT, text TEXT, deep INTEGER DEFAULT 0)")
    db.execSQL("CREATE INDEX IF NOT EXISTS idx_files_kind ON files(kind)")
    return db
  }

  private fun kindOf(name: String): String {
    return when (name.substringAfterLast('.', "").lowercase()) {
      "jpg", "jpeg", "png", "gif", "webp", "heic", "bmp" -> "image"
      "mp4", "mkv", "3gp", "mov", "avi", "webm" -> "video"
      "mp3", "m4a", "wav", "ogg", "aac", "flac", "opus" -> "audio"
      "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "odt", "csv", "rtf" -> "document"
      "zip", "rar", "7z", "tar", "gz" -> "archive"
      "apk" -> "apk"
      else -> "other"
    }
  }

  /** Simple, explainable rules. The more text we have read, the better the label. */
  fun labelFor(rel: String, name: String, kind: String, text: String): String {
    val p = rel.lowercase()
    val n = name.lowercase()
    val t = text.take(4000).lowercase()
    if (kind == "apk") return "installer"
    if (p.contains("screenshots") || n.startsWith("screenshot")) return "screenshot"
    if (Regex("passport|national identity|identity card|driver'?s licen[cs]e|voter'?s card").containsMatchIn(t)) return "id"
    if (Regex("boarding pass|e-ticket|itinerary").containsMatchIn(t)) return "ticket"
    if (Regex("bank statement|account statement|statement of account").containsMatchIn(t)) return "statement"
    if (t.contains("receipt")) return "receipt"
    if (Regex("invoice|amount due|subtotal|vat ").containsMatchIn(t) || n.contains("invoice")) return "invoice"
    if (Regex("curriculum vitae|\\bresume\\b|work experience").containsMatchIn(t) || Regex("(^|[^a-z])cv([^a-z]|$)").containsMatchIn(n)) return "cv"
    if (p.contains("whatsapp")) return "whatsapp"
    return kind
  }

  private fun charging(c: Context): Boolean {
    val b = c.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return false
    val st = b.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
    return st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL
  }

  private fun batteryPct(c: Context): Int {
    val b = c.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return 100
    val l = b.getIntExtra(BatteryManager.EXTRA_LEVEL, 100)
    val s = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
    return if (s > 0) l * 100 / s else 100
  }

  private fun pass(c: Context, deep: Boolean) {
    try {
      val app = c.applicationContext
      PhoneControl.refreshVolumes(app)
      val db = open(app)
      try {
        scan(db)
        if (deep && (charging(app) || batteryPct(app) >= 30)) deepPass(app, db)
      } finally {
        db.close()
      }
    } catch (e: Throwable) {
      // best effort: the next run continues where this one stopped
    } finally {
      phase = "idle"
      lastRun = System.currentTimeMillis()
      running = false
    }
  }

  fun refresh(c: Context, deep: Boolean): String {
    if (running) return JSONObject().put("started", false).put("running", true).toString()
    running = true
    Thread { pass(c, deep) }.start()
    return JSONObject().put("started", true).toString()
  }

  /** For background jobs: does the whole pass on the calling thread and returns how many files still wait to be read (-1 if another pass was already running). */
  fun refreshBlocking(c: Context, deep: Boolean): Int {
    if (running) return -1
    running = true
    pass(c, deep)
    val db = open(c.applicationContext)
    try {
      db.rawQuery("SELECT COUNT(*) FROM files WHERE deep = 0", null).use { return if (it.moveToFirst()) it.getInt(0) else 0 }
    } catch (e: Throwable) {
      return 0
    } finally {
      db.close()
    }
  }

  private fun scan(db: SQLiteDatabase) {
    phase = "listing"
    val known = HashMap<String, Pair<Long, Long>>()
    db.rawQuery("SELECT path, size, modified FROM files", null).use { cur ->
      while (cur.moveToNext()) known[cur.getString(0)] = Pair(cur.getLong(1), cur.getLong(2))
    }
    val seen = HashSet<String>()
    val roots = ArrayList<Pair<String, File>>()
    roots.add(Pair("", root))
    for ((n, d) in PhoneControl.volumeDirs()) roots.add(Pair(n, d))
    val unreadable = ArrayList<String>()
    db.beginTransaction()
    try {
      for ((prefix, base) in roots) {
        var visited = 0
        if (prefix.isNotEmpty() && (base.listFiles() == null)) { unreadable.add("$prefix/"); continue }
        val basePath = base.path + "/"
        val stack = ArrayDeque<File>()
        stack.add(base)
        while (stack.isNotEmpty() && visited < 400000) {
          val d = stack.removeLast()
          for (f in d.listFiles() ?: continue) {
            visited++
            if (f.name.startsWith(".")) continue
            val sub = f.path.removePrefix(basePath)
            val rel = if (prefix.isEmpty()) sub else "$prefix/$sub"
            if (f.isDirectory) {
              if (sub == "Android/data" || sub == "Android/obb" || rel == "Diablo recycle") continue
              stack.add(f)
              continue
            }
            seen.add(rel)
            val old = known[rel]
            if (old != null && old.first == f.length() && old.second == f.lastModified()) continue
            val kind = kindOf(f.name)
            db.execSQL(
              "INSERT OR REPLACE INTO files (path, name, kind, size, modified, label, text, deep) VALUES (?,?,?,?,?,?,?,0)",
              arrayOf<Any>(rel, f.name, kind, f.length(), f.lastModified(), labelFor(rel, f.name, kind, ""), "")
            )
          }
        }
      }
      // A memory card that is briefly unreadable keeps its rows instead of having them wiped.
      for (p in known.keys) if (p !in seen && unreadable.none { p.startsWith(it) }) db.execSQL("DELETE FROM files WHERE path = ?", arrayOf<Any>(p))
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
  }

  private val textExts = setOf("txt", "md", "csv", "json", "log", "html", "xml", "rtf", "vcf", "ics", "docx")

  private fun deepPass(c: Context, db: SQLiteDatabase) {
    phase = "reading"
    val deadline = System.currentTimeMillis() + 4 * 60 * 1000L
    val pending = ArrayList<Triple<String, String, String>>() // path, name, kind
    db.rawQuery("SELECT path, name, kind FROM files WHERE deep = 0 ORDER BY (CASE WHEN lower(name) LIKE '%.txt' OR lower(name) LIKE '%.md' OR lower(name) LIKE '%.docx' THEN 0 ELSE 1 END), modified DESC LIMIT 600", null).use { cur ->
      while (cur.moveToNext()) pending.add(Triple(cur.getString(0), cur.getString(1), cur.getString(2)))
    }
    val ocr = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    val labeler = ImageLabeling.getClient(ImageLabelerOptions.Builder().setConfidenceThreshold(0.7f).build())
    try {
      for ((rel, name, kind) in pending) {
        if (System.currentTimeMillis() > deadline) break
        val f = abs(rel)
        val ext = name.substringAfterLast('.', "").lowercase()
        var text = ""
        var done = 1
        try {
          if (!f.exists()) {
            db.execSQL("DELETE FROM files WHERE path = ?", arrayOf<Any>(rel))
            continue
          }
          if (ext in textExts && f.length() <= 5L * 1024 * 1024) {
            text = if (ext == "docx") readDocx(f) else f.readText()
          } else if (kind == "image" && f.length() <= 15L * 1024 * 1024) {
            val bmp = decode(f)
            if (bmp != null) {
              val img = InputImage.fromBitmap(bmp, 0)
              val words = Tasks.await(ocr.process(img), 20, java.util.concurrent.TimeUnit.SECONDS).text
              val tags = Tasks.await(labeler.process(img), 20, java.util.concurrent.TimeUnit.SECONDS).joinToString(" ") { it.text }
              text = (if (tags.isNotBlank()) "shows: $tags\n" else "") + words
              bmp.recycle()
            }
          } else if (ext == "pdf" && f.length() <= 30L * 1024 * 1024) {
            text = readPdf(f, ocr)
          } else {
            done = 1
          }
        } catch (e: Throwable) {
          done = 2 // could not be read; do not retry forever
        }
        text = text.replace(Regex("\\s+"), " ").trim().take(20000)
        db.execSQL(
          "UPDATE files SET text = ?, deep = ?, label = ? WHERE path = ?",
          arrayOf<Any>(text, done, labelFor(rel, name, kind, text), rel)
        )
      }
    } finally {
      ocr.close()
      labeler.close()
    }
  }

  private fun decode(f: File): Bitmap? {
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(f.path, o)
    var s = 1
    while (o.outWidth / s > 1800 || o.outHeight / s > 1800) s *= 2
    return BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = s })
  }

  private fun readPdf(f: File, ocr: com.google.mlkit.vision.text.TextRecognizer): String {
    val sb = StringBuilder()
    ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
      val r = PdfRenderer(fd)
      try {
        for (i in 0 until minOf(3, r.pageCount)) {
          val page = r.openPage(i)
          try {
            val w = 1400
            val h = maxOf(1, page.height * w / maxOf(1, page.width))
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            Canvas(bmp).drawColor(-1)
            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            sb.append(Tasks.await(ocr.process(InputImage.fromBitmap(bmp, 0)), 20, java.util.concurrent.TimeUnit.SECONDS).text).append(' ')
            bmp.recycle()
          } finally {
            page.close()
          }
        }
      } finally {
        r.close()
      }
    }
    return sb.toString()
  }

  private fun readDocx(f: File): String {
    java.util.zip.ZipFile(f).use { z ->
      val e = z.getEntry("word/document.xml") ?: return ""
      return z.getInputStream(e).bufferedReader().readText().replace("</w:p>", "\n").replace("<w:tab/>", " ").replace(Regex("<[^>]+>"), "").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'")
    }
  }

  fun status(c: Context): String {
    val db = open(c)
    try {
      var total = 0L
      var read = 0L
      db.rawQuery("SELECT COUNT(*), SUM(CASE WHEN deep > 0 THEN 1 ELSE 0 END) FROM files", null).use { cur ->
        if (cur.moveToFirst()) {
          total = cur.getLong(0)
          read = cur.getLong(1)
        }
      }
      return JSONObject().put("files", total).put("read", read).put("running", running).put("phase", phase).put("lastRun", lastRun).toString()
    } finally {
      db.close()
    }
  }

  /** Every word must appear in the name, label or the text read from inside the file. */
  fun search(c: Context, query: String, kind: String, label: String, minBytes: Long, sinceDays: Int, limit: Int): String {
    val words = query.trim().lowercase().split(Regex("\\s+")).filter { it.length >= 2 }.take(6)
    val db = open(c)
    try {
      val where = StringBuilder("1=1")
      val args = ArrayList<String>()
      for (w in words) {
        where.append(" AND (lower(name) LIKE ? OR lower(label) LIKE ? OR lower(text) LIKE ?)")
        val like = "%" + w.replace("%", "").replace("_", "") + "%"
        args.add(like); args.add(like); args.add(like)
      }
      if (kind.isNotEmpty() && kind != "any") { where.append(" AND kind = ?"); args.add(kind) }
      if (label.isNotEmpty()) { where.append(" AND label = ?"); args.add(label.lowercase()) }
      if (minBytes > 0) where.append(" AND size >= $minBytes")
      if (sinceDays > 0) where.append(" AND modified >= ${System.currentTimeMillis() - sinceDays * 86400000L}")
      val first = if (words.isNotEmpty()) "(lower(name) LIKE '%" + words[0].replace("'", "") + "%') DESC, " else ""
      val order = if (minBytes > 0) "size DESC" else "modified DESC"
      val items = JSONArray()
      var total = 0
      val stale = ArrayList<String>()
      db.rawQuery("SELECT path, name, kind, size, modified, label, text FROM files WHERE $where ORDER BY $first$order LIMIT ${limit.coerceIn(1, 60) * 2}", args.toTypedArray()).use { cur ->
        while (cur.moveToNext()) {
          val path = cur.getString(0)
          if (!abs(path).exists()) { stale.add(path); continue }
          total++
          if (items.length() >= limit.coerceIn(1, 60)) continue
          val text = cur.getString(6) ?: ""
          var snippet = ""
          if (words.isNotEmpty() && text.isNotEmpty()) {
            val idx = text.lowercase().indexOf(words[0])
            if (idx >= 0) snippet = text.substring(maxOf(0, idx - 40), minOf(text.length, idx + words[0].length + 60))
          }
          items.put(JSONObject().put("path", path).put("name", cur.getString(1)).put("dir", false).put("size", cur.getLong(3)).put("modified", cur.getLong(4)).put("label", cur.getString(5) ?: "").put("snippet", snippet))
        }
      }
      for (p in stale) db.execSQL("DELETE FROM files WHERE path = ?", arrayOf<Any>(p))
      return JSONObject().put("items", items).put("totalMatches", total).toString()
    } finally {
      db.close()
    }
  }

  /** Text read from recent pictures with the given label (screenshots), newest first. Used to spot dates and tasks; read-only. */
  fun recentTexts(c: Context, label: String, sinceMs: Long, limit: Int): String {
    val db = open(c)
    try {
      val items = JSONArray()
      db.rawQuery(
        "SELECT path, modified, text FROM files WHERE label = ? AND kind = 'image' AND modified > ? AND text IS NOT NULL AND length(text) > 10 ORDER BY modified DESC LIMIT ?",
        arrayOf(label.lowercase(), sinceMs.toString(), limit.coerceIn(1, 60).toString())
      ).use { cur ->
        while (cur.moveToNext()) {
          items.put(JSONObject().put("path", cur.getString(0)).put("modified", cur.getLong(1)).put("text", (cur.getString(2) ?: "").take(2000)))
        }
      }
      return JSONObject().put("items", items).toString()
    } finally {
      db.close()
    }
  }


  private val noteWhere = "(lower(name) LIKE '%.txt' OR lower(name) LIKE '%.md' OR lower(name) LIKE '%.docx') AND path NOT LIKE 'Documents/Diablo Notes by topic/%' AND path NOT LIKE 'Android/media/%/cache/%'"

  /** Text, Markdown and Word files anywhere on the phone, newest first, with the start of what was read inside (for the Notes on this phone screen). */
  fun noteFiles(c: Context, offset: Int, limit: Int, excerptChars: Int): String {
    val db = open(c)
    try {
      val items = JSONArray()
      var total = 0L
      var read = 0L
      db.rawQuery("SELECT COUNT(*), SUM(CASE WHEN deep > 0 THEN 1 ELSE 0 END) FROM files WHERE $noteWhere", null).use { cur ->
        if (cur.moveToFirst()) { total = cur.getLong(0); read = cur.getLong(1) }
      }
      db.rawQuery(
        "SELECT path, name, size, modified, text, deep FROM files WHERE $noteWhere ORDER BY modified DESC LIMIT ? OFFSET ?",
        arrayOf(limit.coerceIn(1, 400).toString(), maxOf(0, offset).toString())
      ).use { cur ->
        while (cur.moveToNext()) {
          items.put(
            JSONObject().put("path", cur.getString(0)).put("name", cur.getString(1)).put("size", cur.getLong(2)).put("modified", cur.getLong(3))
              .put("text", (cur.getString(4) ?: "").take(excerptChars.coerceIn(0, 3000))).put("read", cur.getInt(5) == 1)
          )
        }
      }
      return JSONObject().put("items", items).put("total", total).put("read", read).toString()
    } finally {
      db.close()
    }
  }

  /** The whole text of one text or Word file, with line breaks kept (up to 60,000 characters), read from the file itself. */
  fun noteText(path: String): String {
    val f = PhoneControl.safe(path) ?: return JSONObject().put("error", "That file is not available.").toString()
    if (!f.isFile) return JSONObject().put("error", "That file is not available.").toString()
    val ext = f.extension.lowercase()
    if (ext != "txt" && ext != "md" && ext != "docx") return JSONObject().put("error", "Only text, Markdown and Word files can be read here.").toString()
    if (f.length() > 8L * 1024 * 1024) return JSONObject().put("error", "That file is too big to read here.").toString()
    return try {
      val raw = if (ext == "docx") readDocx(f) else f.readText()
      val text = raw.replace("\r\n", "\n").replace(Regex("[ \\t]+"), " ").replace(Regex("\n{3,}"), "\n\n").trim()
      JSONObject().put("text", text.take(60000)).put("truncated", text.length > 60000).toString()
    } catch (e: Throwable) {
      JSONObject().put("error", "That file could not be read.").toString()
    }
  }


  class ScoutRow(val path: String, val name: String, val kind: String, val modified: Long, val text: String)

  /** Files whose text has been read (screenshots, documents, notes) and that changed after sinceMs. For the background Scout. */
  fun scoutTexts(c: Context, sinceMs: Long, limit: Int): List<ScoutRow> {
    val db = open(c)
    try {
      val out = ArrayList<ScoutRow>()
      db.rawQuery(
        "SELECT path, name, kind, modified, text FROM files WHERE kind IN ('image','document') AND modified > ? AND text IS NOT NULL AND length(text) > 15 AND path NOT LIKE 'Android/%' ORDER BY modified DESC LIMIT ?",
        arrayOf(sinceMs.toString(), limit.coerceIn(1, 200).toString())
      ).use { cur ->
        while (cur.moveToNext()) out.add(ScoutRow(cur.getString(0), cur.getString(1) ?: "", cur.getString(2) ?: "", cur.getLong(3), (cur.getString(4) ?: "").take(4000)))
      }
      return out
    } catch (e: Throwable) {
      return emptyList()
    } finally {
      db.close()
    }
  }

  /** Note-like files (txt, md, docx) last changed between the two times, with the text that was read. For the Scout's "unfinished" check. */
  fun scoutNotes(c: Context, afterMs: Long, beforeMs: Long, limit: Int): List<ScoutRow> {
    val db = open(c)
    try {
      val out = ArrayList<ScoutRow>()
      db.rawQuery(
        "SELECT path, name, kind, modified, text FROM files WHERE $noteWhere AND modified > ? AND modified < ? AND text IS NOT NULL AND length(text) > 5 ORDER BY modified DESC LIMIT ?",
        arrayOf(afterMs.toString(), beforeMs.toString(), limit.coerceIn(1, 200).toString())
      ).use { cur ->
        while (cur.moveToNext()) out.add(ScoutRow(cur.getString(0), cur.getString(1) ?: "", cur.getString(2) ?: "", cur.getLong(3), (cur.getString(4) ?: "").take(4000)))
      }
      return out
    } catch (e: Throwable) {
      return emptyList()
    } finally {
      db.close()
    }
  }

  /** Count and total bytes of installer files (.apk) kept on the phone. */
  fun apkStats(c: Context): Pair<Long, Long> {
    val db = open(c)
    try {
      db.rawQuery("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM files WHERE kind = 'apk' AND path NOT LIKE 'Android/%'", null).use {
        return if (it.moveToFirst()) Pair(it.getLong(0), it.getLong(1)) else Pair(0L, 0L)
      }
    } catch (e: Throwable) {
      return Pair(0L, 0L)
    } finally {
      db.close()
    }
  }

  /** How many files and how many bytes there are of each type, from the index (same files Diablo can read). */
  fun categoryStats(c: Context): String {
    val db = open(c)
    try {
      val cats = JSONObject()
      // The storage bar is about the phone's own storage, so files on a memory card are left out of these totals.
      val skip = StringBuilder()
      val skipArgs = ArrayList<String>()
      for (n in PhoneControl.volumeDirs().keys) { skip.append(" AND substr(path, 1, ${n.length + 1}) != ?"); skipArgs.add("$n/") }
      db.rawQuery("SELECT kind, COUNT(*), COALESCE(SUM(size), 0) FROM files WHERE 1=1$skip GROUP BY kind", skipArgs.toTypedArray()).use { cur ->
        while (cur.moveToNext()) cats.put(cur.getString(0), JSONObject().put("count", cur.getLong(1)).put("bytes", cur.getLong(2)))
      }
      return JSONObject().put("categories", cats).put("running", running).toString()
    } finally {
      db.close()
    }
  }

  /** Files of one type (or "any"), sorted by "date", "size" or "name", a page at a time. */
  fun categoryFiles(c: Context, kind: String, sort: String, offset: Int, limit: Int, minBytes: Long, sinceDays: Int, olderDays: Int, under: String): String {
    val db = open(c)
    try {
      val where = StringBuilder("1=1")
      val args = ArrayList<String>()
      if (kind.isNotEmpty() && kind != "any") { where.append(" AND kind = ?"); args.add(kind) }
      if (minBytes > 0) where.append(" AND size >= $minBytes")
      if (sinceDays > 0) where.append(" AND modified >= ${System.currentTimeMillis() - sinceDays * 86400000L}")
      if (olderDays > 0) where.append(" AND modified > 0 AND modified <= ${System.currentTimeMillis() - olderDays * 86400000L}")
      val folder = under.trim().trim('/')
      if (folder.isNotEmpty() && !folder.contains('%') && !folder.contains('_')) { where.append(" AND path LIKE ?"); args.add("$folder/%") }
      val order = when (sort) { "size" -> "size DESC"; "name" -> "lower(name) ASC"; else -> "modified DESC" }
      val items = JSONArray()
      var total = 0L
      db.rawQuery("SELECT COUNT(*) FROM files WHERE $where", args.toTypedArray()).use { cur -> if (cur.moveToFirst()) total = cur.getLong(0) }
      db.rawQuery("SELECT path, name, size, modified FROM files WHERE $where ORDER BY $order LIMIT ${limit.coerceIn(1, 300)} OFFSET ${maxOf(0, offset)}", args.toTypedArray()).use { cur ->
        while (cur.moveToNext()) {
          items.put(JSONObject().put("path", cur.getString(0)).put("name", cur.getString(1)).put("dir", false).put("size", cur.getLong(2)).put("modified", cur.getLong(3)))
        }
      }
      return JSONObject().put("items", items).put("total", total).toString()
    } finally {
      db.close()
    }
  }

  fun clear(c: Context) {
    val db = open(c)
    try { db.execSQL("DELETE FROM files") } finally { db.close() }
  }
}

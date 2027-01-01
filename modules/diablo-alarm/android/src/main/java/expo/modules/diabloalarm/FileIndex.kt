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
    // Pictures and videos are listed newest first: this keeps every batch as quick as the first, however deep the list goes.
    db.execSQL("CREATE INDEX IF NOT EXISTS idx_files_kind_mod ON files(kind, modified)")
    try {
      db.execSQL("CREATE VIRTUAL TABLE IF NOT EXISTS fts USING fts4(name, label, text, tokenize=unicode61)")
    } catch (e: Throwable) {
      // fast word search is not available on this phone; the simple search is used instead
    }
    return db
  }

  // ---------- fast word search (keeps a second table in step with the files table) ----------
  private fun rowidOf(db: SQLiteDatabase, path: String): Long? =
    try { db.rawQuery("SELECT rowid FROM files WHERE path = ?", arrayOf(path)).use { if (it.moveToFirst()) it.getLong(0) else null } } catch (e: Throwable) { null }

  private fun ftsDel(db: SQLiteDatabase, path: String) {
    try { rowidOf(db, path)?.let { db.execSQL("DELETE FROM fts WHERE docid = ?", arrayOf<Any>(it)) } } catch (e: Throwable) { }
  }

  private fun ftsPut(db: SQLiteDatabase, path: String, name: String, label: String, text: String) {
    try {
      val id = rowidOf(db, path) ?: return
      db.execSQL("DELETE FROM fts WHERE docid = ?", arrayOf<Any>(id))
      db.execSQL("INSERT INTO fts(docid, name, label, text) VALUES (?,?,?,?)", arrayOf<Any>(id, name, label, text))
    } catch (e: Throwable) { }
  }

  /** One-time: fill the word search from the files already known, and re-read office files that older versions skipped. */
  private fun ensureFts(db: SQLiteDatabase) {
    try {
      var v = 0
      db.rawQuery("PRAGMA user_version", null).use { if (it.moveToFirst()) v = it.getInt(0) }
      if (v >= 2) return
      db.beginTransaction()
      try {
        db.execSQL("DELETE FROM fts")
        db.execSQL("INSERT INTO fts(docid, name, label, text) SELECT rowid, name, COALESCE(label, ''), COALESCE(text, '') FROM files")
        db.execSQL("UPDATE files SET deep = 0 WHERE lower(name) LIKE '%.xlsx' OR lower(name) LIKE '%.pptx' OR lower(name) LIKE '%.odt' OR lower(name) LIKE '%.ods' OR lower(name) LIKE '%.odp'")
        db.setTransactionSuccessful()
      } finally {
        db.endTransaction()
      }
      db.execSQL("PRAGMA user_version = 2")
    } catch (e: Throwable) {
      // stays on the simple search until the next pass
    }
  }

  private fun ftsReady(db: SQLiteDatabase): Boolean = try {
    var v = 0
    db.rawQuery("PRAGMA user_version", null).use { if (it.moveToFirst()) v = it.getInt(0) }
    v >= 2
  } catch (e: Throwable) { false }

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
        ensureFts(db)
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

  /** Keeps the index in step right after a change: forgets the given paths (and anything inside them) and re-adds whatever still exists there. */
  fun resync(c: Context, json: String): Int {
    val db = open(c.applicationContext)
    var n = 0
    try {
      val arr = org.json.JSONArray(json)
      db.beginTransaction()
      try {
        for (i in 0 until arr.length()) {
          val rel = arr.optString(i).trim('/')
          if (rel.isEmpty()) continue
          val like = rel.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "/%"
          val gone = ArrayList<String>()
          db.rawQuery("SELECT path FROM files WHERE path = ? OR path LIKE ? ESCAPE '\\'", arrayOf(rel, like)).use { while (it.moveToNext()) gone.add(it.getString(0)) }
          for (g in gone) { ftsDel(db, g); db.execSQL("DELETE FROM files WHERE path = ?", arrayOf<Any>(g)); n++ }
          val f = abs(rel)
          if (!f.exists()) continue
          val stack = ArrayDeque<Pair<String, File>>()
          stack.add(Pair(rel, f))
          var seen = 0
          while (stack.isNotEmpty() && seen < 20000) {
            val (r, cur) = stack.removeLast()
            if (cur.name.startsWith(".")) continue
            if (cur.isDirectory) { for (k in cur.listFiles() ?: continue) stack.add(Pair("$r/${k.name}", k)); continue }
            seen++
            val kind = kindOf(cur.name)
            val lbl = labelFor(r, cur.name, kind, "")
            db.execSQL("INSERT OR REPLACE INTO files (path, name, kind, size, modified, label, text, deep) VALUES (?,?,?,?,?,?,?,0)", arrayOf<Any>(r, cur.name, kind, cur.length(), cur.lastModified(), lbl, ""))
            ftsPut(db, r, cur.name, lbl, "")
            n++
          }
        }
        db.setTransactionSuccessful()
      } finally { db.endTransaction() }
    } catch (e: Throwable) { } finally { db.close() }
    return n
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
            if (old != null) ftsDel(db, rel)
            val lbl = labelFor(rel, f.name, kind, "")
            db.execSQL(
              "INSERT OR REPLACE INTO files (path, name, kind, size, modified, label, text, deep) VALUES (?,?,?,?,?,?,?,0)",
              arrayOf<Any>(rel, f.name, kind, f.length(), f.lastModified(), lbl, "")
            )
            ftsPut(db, rel, f.name, lbl, "")
          }
        }
      }
      // A memory card that is briefly unreadable keeps its rows instead of having them wiped.
      for (p in known.keys) if (p !in seen && unreadable.none { p.startsWith(it) }) { ftsDel(db, p); db.execSQL("DELETE FROM files WHERE path = ?", arrayOf<Any>(p)) }
      db.setTransactionSuccessful()
    } finally {
      db.endTransaction()
    }
  }

  private val textExts = setOf("txt", "md", "csv", "json", "log", "html", "xml", "rtf", "vcf", "ics", "docx")
  private val officeExts = setOf("xlsx", "pptx", "odt", "ods", "odp")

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
            ftsDel(db, rel)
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
          } else if (ext in officeExts && f.length() <= 30L * 1024 * 1024) {
            text = readOffice(f, ext)
          } else if (ext == "pdf" && f.length() <= 30L * 1024 * 1024) {
            text = readPdf(f, ocr)
          } else {
            done = 1
          }
        } catch (e: Throwable) {
          done = 2 // could not be read; do not retry forever
        }
        text = text.replace(Regex("\\s+"), " ").trim().take(20000)
        val newLabel = labelFor(rel, name, kind, text)
        db.execSQL(
          "UPDATE files SET text = ?, deep = ?, label = ? WHERE path = ?",
          arrayOf<Any>(text, done, newLabel, rel)
        )
        ftsPut(db, rel, name, newLabel, text)
      }
    } finally {
      ocr.close()
      labeler.close()
    }
  }

  /** Reads the words in one picture that lives in Diablo's own storage (note attachments). */
  fun ocrOne(c: Context, path: String): String {
    return try {
      val f = File(path.removePrefix("file://")).canonicalFile
      val ok = f.path.startsWith(c.filesDir.canonicalPath) || f.path.startsWith(c.cacheDir.canonicalPath)
      if (!ok || !f.exists() || f.length() > 20L * 1024 * 1024) return JSONObject().put("ok", false).put("error", "That picture cannot be read.").toString()
      val bmp = decode(f) ?: return JSONObject().put("ok", false).put("error", "That picture cannot be read.").toString()
      val ocr = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      try {
        val words = Tasks.await(ocr.process(InputImage.fromBitmap(bmp, 0)), 25, java.util.concurrent.TimeUnit.SECONDS).text
        JSONObject().put("ok", true).put("text", words.replace(Regex("\\s+"), " ").trim().take(20000)).toString()
      } finally {
        ocr.close()
        bmp.recycle()
      }
    } catch (e: Throwable) {
      JSONObject().put("ok", false).put("error", "That picture could not be read.").toString()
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
        for (i in 0 until minOf(6, r.pageCount)) {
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

  private fun unxml(x: String): String =
    x.replace(Regex("<[^>]+>"), "").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'")

  /** Spreadsheets, slide decks and OpenDocument files are zip files of XML; read the words out of them. */
  private fun readOffice(f: File, ext: String): String {
    java.util.zip.ZipFile(f).use { z ->
      val sb = StringBuilder()
      fun add(entry: String, breakTag: String) {
        val e = z.getEntry(entry) ?: return
        sb.append(unxml(z.getInputStream(e).bufferedReader().readText().replace(breakTag, "\n"))).append('\n')
      }
      when (ext) {
        "xlsx" -> add("xl/sharedStrings.xml", "</si>")
        "pptx" -> {
          val names = z.entries().asSequence().map { it.name }.filter { it.startsWith("ppt/slides/slide") && it.endsWith(".xml") }.sorted().take(60).toList()
          for (n in names) add(n, "</a:p>")
        }
        else -> add("content.xml", "</text:p>")
      }
      return sb.toString().take(200000)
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

  /** The old simple entry point; now served by the stronger search below. */
  fun search(c: Context, query: String, kind: String, label: String, minBytes: Long, sinceDays: Int, limit: Int): String =
    searchAdvanced(c, JSONObject().put("q", query).put("kind", kind).put("label", label).put("minBytes", minBytes).put("sinceDays", sinceDays).put("limit", limit).toString())

  private class Query(val terms: List<String>, val phrases: List<String>, val excluded: List<String>)

  /** "red invoice" "solar panel" -draft  ->  words, exact phrases and words to leave out. */
  private fun parseQuery(q: String): Query {
    val phrases = ArrayList<String>()
    val rest = Regex("\"([^\"]+)\"").replace(q) { m -> clean(m.groupValues[1]).takeIf { it.isNotEmpty() }?.let { phrases.add(it) }; " " }
    val terms = ArrayList<String>(); val ex = ArrayList<String>()
    for (raw in rest.trim().split(Regex("\\s+"))) {
      if (raw.isEmpty()) continue
      val neg = raw.startsWith("-") && raw.length > 1
      val w = clean(raw)
      if (w.isEmpty()) continue
      if (neg) ex.add(w) else terms.add(w)
    }
    return Query(terms.distinct().take(8), phrases.take(3), ex.distinct().take(5))
  }

  /** Lower-case letters and digits only, words separated by single spaces. */
  private fun clean(s: String): String = s.lowercase().replace(Regex("[^\\p{L}\\p{N}]+"), " ").trim()

  private fun ftsExpr(qr: Query, where: String): String {
    val col = when (where) { "name" -> "name:"; "content" -> "text:"; else -> "" }
    val parts = ArrayList<String>()
    for (t in qr.terms) parts.add("$col$t*")
    for (p in qr.phrases) parts.add("$col\"$p\"")
    for (x in qr.excluded) parts.add("-$x")
    return parts.joinToString(" ")
  }

  private fun lev(a: String, b: String, max: Int): Int {
    if (kotlin.math.abs(a.length - b.length) > max) return max + 1
    var prev = IntArray(b.length + 1) { it }
    for (i in 1..a.length) {
      val cur = IntArray(b.length + 1); cur[0] = i
      for (j in 1..b.length) cur[j] = minOf(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
      prev = cur
    }
    return prev[b.length]
  }

  private fun scoreOf(qr: Query, name: String, label: String, text: String, modified: Long, now: Long, fuzzy: Boolean): Int {
    val n = clean(name); val nw = n.split(' '); val l = label.lowercase(); val t = text.lowercase()
    var s = 0
    for (term in qr.terms) {
      if (nw.any { it == term }) s += 30 else if (nw.any { it.startsWith(term) }) s += 22 else if (n.contains(term)) s += 12
      else if (fuzzy && nw.any { lev(it, term, if (term.length > 5) 2 else 1) <= (if (term.length > 5) 2 else 1) }) s += 10
      if (l.contains(term)) s += 8
      if (t.isNotEmpty()) { val idx = t.indexOf(term); if (idx >= 0) { s += 6; if (t.indexOf(term, idx + term.length) >= 0) s += 3 } }
    }
    for (p in qr.phrases) { if (n.contains(p)) s += 40; if (t.contains(p)) s += 20 }
    if (qr.terms.size > 1 && qr.terms.all { n.contains(it) }) s += 25
    val ageDays = ((now - modified) / 86400000L).coerceAtLeast(0)
    s += (10 - (ageDays / 36)).coerceIn(0, 10).toInt()
    return s
  }

  private fun snippetOf(qr: Query, text: String): String {
    if (text.isEmpty()) return ""
    val low = text.lowercase()
    val needles = qr.phrases + qr.terms
    for (w in needles) {
      val idx = low.indexOf(w)
      if (idx >= 0) return text.substring(maxOf(0, idx - 50), minOf(text.length, idx + w.length + 90))
    }
    return ""
  }

  /**
   * The strong search. Options (JSON): q (words, "exact phrases", -leave-out), kind, label, minBytes, maxBytes, sinceDays,
   * where ("all" | "name" | "content"), place ("any" | "phone" | "card"), under (folder prefix), sort ("best" | "new" | "big" | "name"), limit, offset.
   * Fast word search with prefix matching; a spelling-tolerant pass is added when few results come back.
   */
  fun searchAdvanced(c: Context, json: String): String {
    val o = try { JSONObject(json) } catch (e: Throwable) { JSONObject() }
    val qr = parseQuery(o.optString("q"))
    val kind = o.optString("kind", "any"); val label = o.optString("label")
    val minBytes = o.optLong("minBytes"); val maxBytes = o.optLong("maxBytes")
    val sinceDays = o.optInt("sinceDays")
    val where = o.optString("where", "all"); val place = o.optString("place", "any"); val under = o.optString("under")
    val sort = o.optString("sort", "best")
    val limit = o.optInt("limit", 30).coerceIn(1, 100000); val offset = o.optInt("offset").coerceAtLeast(0)
    val now = System.currentTimeMillis()
    val db = open(c)
    try {
      val filt = StringBuilder(); val fargs = ArrayList<String>()
      if (kind.isNotEmpty() && kind != "any") {
        val ks = kind.split(',').map { it.trim() }.filter { it.isNotEmpty() }
        filt.append(" AND f.kind IN (" + ks.joinToString(",") { "?" } + ")"); fargs.addAll(ks)
      }
      if (label.isNotEmpty()) { filt.append(" AND f.label = ?"); fargs.add(label.lowercase()) }
      if (minBytes > 0) filt.append(" AND f.size >= $minBytes")
      if (maxBytes > 0) filt.append(" AND f.size <= $maxBytes")
      if (sinceDays > 0) filt.append(" AND f.modified >= ${now - sinceDays * 86400000L}")
      if (under.isNotEmpty()) { filt.append(" AND f.path LIKE ? ESCAPE '\\'"); fargs.add(under.trimEnd('/').replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "/%") }
      if (place == "card" || place == "phone") {
        val vols: List<String> = try { PhoneControl.volumeDirs().keys.toList() } catch (e: Throwable) { emptyList<String>() }
        if (vols.isEmpty()) { if (place == "card") filt.append(" AND 0") }
        else {
          val cl = vols.joinToString(" OR ") { "f.path LIKE ?" }
          filt.append(if (place == "card") " AND ($cl)" else " AND NOT ($cl)")
          for (v in vols) fargs.add(v.replace("%", "").replace("_", "") + "/%")
        }
      }
      var total = 0L; var read = 0L
      db.rawQuery("SELECT COUNT(*), SUM(CASE WHEN deep > 0 THEN 1 ELSE 0 END) FROM files", null).use { if (it.moveToFirst()) { total = it.getLong(0); read = it.getLong(1) } }

      class Hit(val path: String, val name: String, val kind: String, val size: Long, val modified: Long, val label: String, val text: String, var score: Int, var fuzzy: Boolean)
      val hits = LinkedHashMap<String, Hit>()
      fun collect(cur: android.database.Cursor, fuzzy: Boolean) {
        while (cur.moveToNext()) {
          val path = cur.getString(0)
          if (hits.containsKey(path)) continue
          hits[path] = Hit(path, cur.getString(1) ?: "", cur.getString(2) ?: "", cur.getLong(3), cur.getLong(4), cur.getString(5) ?: "", cur.getString(6) ?: "", 0, fuzzy)
        }
      }
      val cols = "f.path, f.name, f.kind, f.size, f.modified, f.label, f.text"
      var mode = "basic"
      val hasQuery = qr.terms.isNotEmpty() || qr.phrases.isNotEmpty()
      if (hasQuery && ftsReady(db)) {
        mode = "words"
        try {
          db.rawQuery("SELECT $cols FROM fts JOIN files f ON f.rowid = fts.docid WHERE fts MATCH ? $filt ORDER BY f.modified DESC LIMIT 800", (listOf(ftsExpr(qr, where)) + fargs).toTypedArray()).use { collect(it, false) }
        } catch (e: Throwable) {
          mode = "basic"
        }
      }
      if (hasQuery && mode == "basic") {
        // simple search: every word somewhere in the name, label or text
        val w = StringBuilder(); val a = ArrayList<String>()
        for (t in qr.terms + qr.phrases) {
          val like = "%" + t.replace("%", "").replace("_", "") + "%"
          when (where) {
            "name" -> { w.append(" AND lower(f.name) LIKE ?"); a.add(like) }
            "content" -> { w.append(" AND lower(f.text) LIKE ?"); a.add(like) }
            else -> { w.append(" AND (lower(f.name) LIKE ? OR lower(f.label) LIKE ? OR lower(f.text) LIKE ?)"); a.add(like); a.add(like); a.add(like) }
          }
        }
        for (x in qr.excluded) { w.append(" AND lower(f.name) NOT LIKE ?"); a.add("%$x%") }
        db.rawQuery("SELECT $cols FROM files f WHERE 1=1 $w $filt ORDER BY f.modified DESC LIMIT 800", (a + fargs).toTypedArray()).use { collect(it, false) }
      }
      if (!hasQuery) {
        val order = if (sort == "big") "f.size DESC" else if (sort == "name") "lower(f.name) ASC" else "f.modified DESC"
        db.rawQuery("SELECT $cols FROM files f WHERE 1=1 $filt ORDER BY $order LIMIT 800", fargs.toTypedArray()).use { collect(it, false) }
      } else if (hits.size < 4 && where != "content" && qr.terms.isNotEmpty()) {
        // few results: allow small spelling slips in the file name
        val first = qr.terms[0]
        val like = "%" + first.take(2).replace("%", "").replace("_", "") + "%"
        db.rawQuery("SELECT $cols FROM files f WHERE lower(f.name) LIKE ? $filt ORDER BY f.modified DESC LIMIT 6000", (listOf(like) + fargs).toTypedArray()).use { cur ->
          while (cur.moveToNext()) {
            val path = cur.getString(0)
            if (hits.containsKey(path)) continue
            val nm = cur.getString(1) ?: ""
            val words = clean(nm).split(' ')
            val ok = qr.terms.all { t -> words.any { w -> w.startsWith(t) || lev(w, t, if (t.length > 5) 2 else 1) <= (if (t.length > 5) 2 else 1) } }
            if (ok && qr.excluded.none { clean(nm).contains(it) }) hits[path] = Hit(path, nm, cur.getString(2) ?: "", cur.getLong(3), cur.getLong(4), cur.getString(5) ?: "", cur.getString(6) ?: "", 0, true)
            if (hits.size >= 200) break
          }
        }
        if (hits.isNotEmpty() && mode != "words") mode = "fuzzy" else if (hits.any { it.value.fuzzy }) mode = "fuzzy"
      }
      val stale = ArrayList<String>()
      val ranked = ArrayList<Hit>()
      for (h in hits.values) {
        if (!abs(h.path).exists()) { stale.add(h.path); continue }
        h.score = if (hasQuery) scoreOf(qr, h.name, h.label, h.text, h.modified, now, h.fuzzy) else 0
        ranked.add(h)
      }
      for (p in stale) { ftsDel(db, p); db.execSQL("DELETE FROM files WHERE path = ?", arrayOf<Any>(p)) }
      when {
        sort == "new" -> ranked.sortByDescending { it.modified }
        sort == "big" -> ranked.sortByDescending { it.size }
        sort == "name" -> ranked.sortBy { it.name.lowercase() }
        hasQuery -> ranked.sortWith(compareByDescending<Hit> { it.score }.thenByDescending { it.modified })
        else -> ranked.sortByDescending { it.modified }
      }
      val items = JSONArray()
      for (h in ranked.drop(offset).take(limit)) {
        val inName = qr.terms.any { clean(h.name).contains(it) }
        val inText = h.text.isNotEmpty() && (qr.terms + qr.phrases).any { h.text.lowercase().contains(it) }
        items.put(JSONObject().put("path", h.path).put("name", h.name).put("dir", false).put("kind", h.kind).put("size", h.size).put("modified", h.modified).put("label", h.label)
          .put("snippet", if (inText) snippetOf(qr, h.text) else "").put("score", h.score).put("inName", inName).put("inText", inText).put("fuzzy", h.fuzzy))
      }
      return JSONObject().put("items", items).put("totalMatches", ranked.size).put("mode", mode).put("files", total).put("read", read)
        .put("terms", JSONArray(qr.terms + qr.phrases)).toString()
    } catch (e: Throwable) {
      return JSONObject().put("error", "Search did not work. Try again.").toString()
    } finally {
      db.close()
    }
  }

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

  private fun likeEsc(s: String): String = s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")

  /**
   * One kind of file (songs, say), newest or oldest first, leaving out folders the user hid. A rule starting with "~" hides every path
   * containing that word (any case); any other rule hides that folder and everything inside it. Nothing is deleted: it is only left out.
   */
  fun categoryFiltered(c: Context, kind: String, sort: String, offset: Int, limit: Int, excludeJson: String): String {
    val db = open(c)
    try {
      val where = StringBuilder("1=1")
      val args = ArrayList<String>()
      if (kind.isNotEmpty() && kind != "any") { where.append(" AND kind = ?"); args.add(kind) }
      var all = 0L
      db.rawQuery("SELECT COUNT(*) FROM files WHERE $where", args.toTypedArray()).use { cur -> if (cur.moveToFirst()) all = cur.getLong(0) }
      try {
        val ex = JSONArray(excludeJson)
        for (i in 0 until ex.length()) {
          val r = ex.optString(i).trim()
          if (r.isEmpty()) continue
          if (r.startsWith("~")) {
            val w = r.substring(1).trim().lowercase()
            if (w.isNotEmpty()) { where.append(" AND lower(path) NOT LIKE ? ESCAPE '\\'"); args.add("%" + likeEsc(w) + "%") }
          } else {
            val f = r.trim('/')
            if (f.isNotEmpty()) { where.append(" AND path NOT LIKE ? ESCAPE '\\'"); args.add(likeEsc(f) + "/%") }
          }
        }
      } catch (e: Throwable) { }
      val order = when (sort) { "old" -> "modified ASC"; "name" -> "lower(name) ASC"; "size" -> "size DESC"; else -> "modified DESC" }
      var total = 0L
      db.rawQuery("SELECT COUNT(*) FROM files WHERE $where", args.toTypedArray()).use { cur -> if (cur.moveToFirst()) total = cur.getLong(0) }
      val items = JSONArray()
      db.rawQuery("SELECT path, name, size, modified FROM files WHERE $where ORDER BY $order LIMIT ${limit.coerceIn(1, 5000)} OFFSET ${maxOf(0, offset)}", args.toTypedArray()).use { cur ->
        while (cur.moveToNext()) {
          items.put(JSONObject().put("path", cur.getString(0)).put("name", cur.getString(1)).put("dir", false).put("size", cur.getLong(2)).put("modified", cur.getLong(3)))
        }
      }
      return JSONObject().put("items", items).put("total", total).put("all", all).toString()
    } finally {
      db.close()
    }
  }

  /** Every folder that holds files of this kind, with how many, most first. */
  fun foldersOf(c: Context, kind: String): String {
    val db = open(c)
    try {
      val out = JSONArray()
      db.rawQuery("SELECT substr(path, 1, length(path) - length(name) - 1) AS d, COUNT(*) FROM files WHERE kind = ? GROUP BY d ORDER BY COUNT(*) DESC", arrayOf(kind)).use { cur ->
        while (cur.moveToNext()) out.put(JSONObject().put("dir", cur.getString(0) ?: "").put("count", cur.getLong(1)))
      }
      return JSONObject().put("folders", out).toString()
    } finally {
      db.close()
    }
  }

  /** Adds files that Android says arrived after `sinceSec` and that the index does not know yet. A quick look, not a walk through every folder. */
  fun newMedia(c: Context, sinceSec: Long): String {
    val fresh = JSONArray()
    try {
      val col = android.provider.MediaStore.MediaColumns.DATA
      val added = android.provider.MediaStore.MediaColumns.DATE_ADDED
      val vols = PhoneControl.volumeDirs()
      val db = open(c.applicationContext)
      try {
        c.contentResolver.query(android.provider.MediaStore.Files.getContentUri("external"), arrayOf(col), "$added > ?", arrayOf(sinceSec.toString()), "$added DESC")?.use { cur ->
          var n = 0
          while (cur.moveToNext() && n < 3000) {
            val p = cur.getString(0) ?: continue
            var rel: String? = null
            if (p.startsWith(root.path + "/")) rel = p.substring(root.path.length + 1)
            else for ((name, dir) in vols) if (p.startsWith(dir.path + "/")) { rel = name + "/" + p.substring(dir.path.length + 1); break }
            if (rel == null || rel.split("/").any { it.startsWith(".") }) continue
            var known = false
            db.rawQuery("SELECT 1 FROM files WHERE path = ?", arrayOf(rel)).use { k -> known = k.moveToFirst() }
            if (!known) { fresh.put(rel); n++ }
          }
        }
      } finally { db.close() }
    } catch (e: Throwable) { }
    val n = if (fresh.length() > 0) resync(c, fresh.toString()) else 0
    return JSONObject().put("added", n).put("seen", fresh.length()).toString()
  }

  fun clear(c: Context) {
    val db = open(c)
    try { db.execSQL("DELETE FROM files"); try { db.execSQL("DELETE FROM fts") } catch (e: Throwable) { } } finally { db.close() }
  }
}

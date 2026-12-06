package expo.modules.diabloalarm

import android.app.AlarmManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import java.net.HttpURLConnection
import java.net.URL
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.StatFs
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/**
 * Scout: Diablo looks through the phone in the background (even with the app closed) and posts a short notification
 * when something is worth the person's attention. Rules only here; nothing leaves the phone.
 * Everything returns JSON text; problems never crash the job.
 */
object Scout {
  private const val PREFS = "diablo_scout"
  private const val CHANNEL = "diablo_scout"
  const val JOB_ID = 7302
  const val ACTION_BRIEF = "expo.modules.diabloalarm.SCOUT_BRIEF"
  const val ACTION_EVENING = "expo.modules.diabloalarm.SCOUT_EVENING"
  const val ACTION_LISTEN = "expo.modules.diabloalarm.SCOUT_LISTEN"
  private const val BRIEF_ID = 7303
  private const val BRIEF_CHANNEL = "diablo_briefing"
  const val ACTION_NOT_USEFUL = "expo.modules.diabloalarm.SCOUT_NOT_USEFUL"
  private const val PER_CATEGORY = 5
  val CATEGORIES = listOf("deadlines", "money", "cleanup", "apps", "unfinished")

  private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  // ---------------- settings ----------------
  private fun defaults(): JSONObject {
    val cats = JSONObject(); CATEGORIES.forEach { cats.put(it, true) }
    return JSONObject().put("enabled", false).put("quietStart", 22).put("quietEnd", 7).put("speak", true).put("briefingHour", 11).put("digest", false).put("evening", true).put("cats", cats)
  }

  fun config(c: Context): JSONObject {
    val d = defaults()
    try {
      val saved = JSONObject(prefs(c).getString("config", "{}") ?: "{}")
      for (k in listOf("enabled", "quietStart", "quietEnd", "speak", "briefingHour", "digest", "evening")) if (saved.has(k)) d.put(k, saved.get(k))
      val sc = saved.optJSONObject("cats")
      if (sc != null) for (k in CATEGORIES) if (sc.has(k)) d.getJSONObject("cats").put(k, sc.optBoolean(k, true))
    } catch (e: Throwable) { }
    return d
  }

  fun configure(c: Context, json: String): String {
    return try {
      val cur = config(c)
      val inc = JSONObject(json)
      if (inc.has("enabled")) cur.put("enabled", inc.optBoolean("enabled"))
      for (k in listOf("quietStart", "quietEnd", "briefingHour")) if (inc.has(k)) cur.put(k, inc.optInt(k).coerceIn(0, 23))
      if (inc.has("speak")) cur.put("speak", inc.optBoolean("speak"))
      if (inc.has("evening")) cur.put("evening", inc.optBoolean("evening"))
      if (inc.has("digest")) { cur.put("digest", inc.optBoolean("digest")); if (!inc.optBoolean("digest")) clearAi(c) }
      val ic = inc.optJSONObject("cats")
      if (ic != null) for (k in CATEGORIES) if (ic.has(k)) cur.getJSONObject("cats").put(k, ic.optBoolean(k))
      prefs(c).edit().putString("config", cur.toString()).apply()
      if (cur.optBoolean("enabled")) { schedule(c); scheduleBrief(c) } else { cancel(c); cancelBrief(c) }
      status(c)
    } catch (e: Throwable) {
      JSONObject().put("error", "Those settings could not be saved.").toString()
    }
  }

  private fun js(c: Context) = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler

  fun schedule(c: Context) {
    try {
      val job = JobInfo.Builder(JOB_ID, ComponentName(c, ScoutJobService::class.java))
        .setPeriodic(2 * 3600 * 1000L).setPersisted(true).setRequiresBatteryNotLow(true).build()
      js(c).schedule(job)
    } catch (e: Throwable) { }
  }

  fun cancel(c: Context) {
    try { js(c).cancel(JOB_ID) } catch (e: Throwable) { }
  }

  /** Called after a reboot or app update, so the job is not lost. */
  fun rearm(c: Context) {
    if (config(c).optBoolean("enabled")) { schedule(c); scheduleBrief(c) }
  }

  fun status(c: Context): String {
    val p = prefs(c)
    val pm = c.getSystemService(Context.POWER_SERVICE) as PowerManager
    val pending = try { JSONArray(p.getString("pending", "[]")).length() } catch (e: Throwable) { 0 }
    return config(c).put("scheduled", try { js(c).allPendingJobs.any { it.id == JOB_ID } } catch (e: Throwable) { false })
      .put("lastRun", p.getLong("lastRun", 0L)).put("lastCount", p.getInt("lastCount", 0)).put("pending", pending)
      .put("batteryUnrestricted", try { pm.isIgnoringBatteryOptimizations(c.packageName) } catch (e: Throwable) { false })
      .put("notificationsOn", NotificationManagerCompat.from(c).areNotificationsEnabled())
      .put("muted", JSONArray((CATEGORIES + "ai").filter { muted(c, it) })).put("aiReady", prefs(c).getString("ai", null) != null).put("lastDigest", p.getLong("lastDigest", 0L)).toString()
  }

  fun muted(c: Context, cat: String): Boolean { val p = prefs(c); return p.getInt("no:$cat", 0) >= 3 && p.getInt("yes:$cat", 0) == 0 }

  private val WHY = mapOf(
    "deadlines" to "Why: a screenshot, document or note mentions a date soon.",
    "money" to "Why: a screenshot or document mentions an amount you may owe.",
    "cleanup" to "Why: storage or old files could be tidied.",
    "apps" to "Why: this app asks for powerful permissions.",
    "ai" to "Why: your AI read a few short snippets from recent files and picked this.",
    "unfinished" to "Why: a note has open to-do items you have not touched in days.",
  )

  // ---------------- pure helpers (kept simple so they are easy to reason about) ----------------
  fun inQuietHours(hour: Int, start: Int, end: Int): Boolean =
    if (start == end) false else if (start < end) hour in start until end else hour >= start || hour < end

  private val SENSITIVE = Regex("password|passcode|passphrase|\\bpin\\b|\\bcvv\\b|\\botp\\b|one.time code|\\b\\d{13,19}\\b|\\b(?:\\d{4}[ -]){3}\\d{4}\\b", RegexOption.IGNORE_CASE)
  private val CRYPTO = listOf(
    Regex("\\b0x[a-fA-F0-9]{40}\\b"), Regex("\\b(?:0x)?[a-fA-F0-9]{64}\\b"), Regex("\\b(?:bc1|tb1)[a-z0-9]{25,62}\\b", RegexOption.IGNORE_CASE),
    Regex("\\b[13][a-km-zA-HJ-NP-Z1-9]{25,34}\\b"), Regex("\\b[5KL][1-9A-HJ-NP-Za-km-z]{50,51}\\b"), Regex("\\b[xyzt](?:prv|pub)[1-9A-HJ-NP-Za-km-z]{100,112}\\b"),
    Regex("\\b[1-9A-HJ-NP-Za-km-z]{43,88}\\b"), Regex("\\b(?:cosmos|osmo|cro|bnb|ltc|addr|terra)1[a-z0-9]{30,70}\\b"),
    Regex("\\b(?:seed phrase|secret phrase|recovery phrase|secret recovery|mnemonic|private key|secret key|wallet address|crypto wallet|metamask|trust ?wallet|keystore|wallet backup|passphrase)\\b", RegexOption.IGNORE_CASE),
  )
  private val WORD = Regex("[A-Za-z]+")

  /** 12 words in a row where at least 11 are recovery-phrase words (covers 12, 15, 18, 21 and 24 word phrases). */
  fun hasSeedPhrase(text: String): Boolean {
    val flags = WORD.findAll(text).map { if (Bip39.WORDS.contains(it.value.lowercase())) 1 else 0 }.toList()
    if (flags.size < 12) return false
    var sum = flags.take(12).sum()
    if (sum >= 11) return true
    for (i in 12 until flags.size) {
      sum += flags[i] - flags[i - 12]
      if (sum >= 11) return true
    }
    return false
  }

  /** Text that should never leave the phone or become a notification. */
  fun looksPrivate(text: String) = SENSITIVE.containsMatchIn(text) || hasSeedPhrase(text) || CRYPTO.any { it.containsMatchIn(text) }

  private val MONTHS = listOf("jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec")
  private val NUM_DATE = Regex("\\b(\\d{1,2})[/.\\-](\\d{1,2})[/.\\-](\\d{2,4})\\b")
  private val WORD_DATE = Regex("\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?,?\\s*(\\d{4})?", RegexOption.IGNORE_CASE)
  private val DATE_CUES = Regex("due|deadline|expire|expiry|submit|payment|meeting|appointment|exam|interview|renew|closing|last day|register|registration|before|no later than|by ", RegexOption.IGNORE_CASE)
  private val MONEY_CUES = Regex("bill|invoice|\\bowe|outstanding|amount due|pay by|payment due|balance due|\\bdue\\b", RegexOption.IGNORE_CASE)
  private val AMOUNT = Regex("(?:₦|NGN\\s?|[$£€])\\s?\\d[\\d,]*(?:\\.\\d{1,2})?", RegexOption.IGNORE_CASE)

  /** A date found in text, as (epoch day, start index in the text), for dates from today up to maxDays ahead. */
  class Found(val dayMs: Long, val index: Int)

  fun datesIn(text: String, nowMs: Long, maxDays: Int): List<Found> {
    val out = ArrayList<Found>()
    val cal = Calendar.getInstance(); cal.timeInMillis = nowMs
    val year = cal.get(Calendar.YEAR)
    fun make(d: Int, m: Int, yIn: Int?, idx: Int) {
      if (d !in 1..31 || m !in 1..12) return
      var y = yIn ?: year
      if (y < 100) y += 2000
      val t = Calendar.getInstance()
      t.isLenient = false
      try {
        t.set(y, m - 1, d, 12, 0, 0)
        var ms = t.timeInMillis
        if (yIn == null && ms < nowMs - 86400000L) { t.set(y + 1, m - 1, d, 12, 0, 0); ms = t.timeInMillis }
        val days = (ms - nowMs) / 86400000L
        if (days in -1..maxDays) out.add(Found(ms, idx))
      } catch (e: Exception) { }
    }
    for (m in NUM_DATE.findAll(text)) {
      // Nigerian order: day first, then month.
      make(m.groupValues[1].toInt(), m.groupValues[2].toInt(), m.groupValues[3].toInt(), m.range.first)
    }
    for (m in WORD_DATE.findAll(text)) {
      val mon = MONTHS.indexOf(m.groupValues[2].lowercase().take(3)) + 1
      make(m.groupValues[1].toInt(), mon, m.groupValues[3].toIntOrNull(), m.range.first)
    }
    return out
  }

  fun snippet(text: String, at: Int): String {
    val from = (at - 50).coerceAtLeast(0)
    val to = (at + 90).coerceAtMost(text.length)
    return text.substring(from, to).replace(Regex("\\s+"), " ").trim()
  }

  private fun dayLabel(ms: Long, now: Long): String {
    val days = ((ms - now) / 86400000L).toInt()
    val cal = Calendar.getInstance(); cal.timeInMillis = ms
    val d = "${cal.get(Calendar.DAY_OF_MONTH)} ${listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")[cal.get(Calendar.MONTH)]}"
    return when {
      days <= 0 -> "today ($d)"
      days == 1 -> "tomorrow ($d)"
      else -> "on $d, in $days days"
    }
  }

  // ---------------- detectors ----------------
  class Finding(val id: String, val cat: String, val title: String, val text: String, val path: String = "") {
    fun json() = JSONObject().put("id", id).put("cat", cat).put("title", title).put("text", text).put("path", path)
  }

  private fun hashId(vararg parts: String): String = parts.joinToString("|").hashCode().toUInt().toString(16)

  private fun textFindings(c: Context, cfg: JSONObject, since: Long, now: Long): List<Finding> {
    val cats = cfg.getJSONObject("cats")
    val wantDl = cats.optBoolean("deadlines", true)
    val wantMoney = cats.optBoolean("money", true)
    if (!wantDl && !wantMoney) return emptyList()
    val out = ArrayList<Finding>()
    for (r in FileIndex.scoutTexts(c, since, 80)) {
      if (looksPrivate(r.text)) continue
      if (wantMoney && MONEY_CUES.containsMatchIn(r.text)) {
        val amt = AMOUNT.find(r.text)
        if (amt != null) {
          out.add(Finding("m" + hashId(r.path, amt.value), "money", "Money to look at: ${r.name}", snippet(r.text, amt.range.first), r.path))
          continue
        }
      }
      if (wantDl) {
        for (f in datesIn(r.text, now, 60)) {
          val near = r.text.substring((f.index - 80).coerceAtLeast(0), (f.index + 60).coerceAtMost(r.text.length))
          if (DATE_CUES.containsMatchIn(near)) {
            out.add(Finding("d" + hashId(r.path, (f.dayMs / 86400000L).toString()), "deadlines", "Date coming up: ${r.name}", snippet(r.text, f.index) + " — " + dayLabel(f.dayMs, now), r.path))
            break
          }
        }
      }
    }
    return out
  }

  private fun weekKey(now: Long): String { val c = Calendar.getInstance(); c.timeInMillis = now; return "${c.get(Calendar.YEAR)}w${c.get(Calendar.WEEK_OF_YEAR)}" }
  private fun monthKey(now: Long): String { val c = Calendar.getInstance(); c.timeInMillis = now; return "${c.get(Calendar.YEAR)}m${c.get(Calendar.MONTH)}" }

  private fun cleanupFindings(c: Context, now: Long): List<Finding> {
    val out = ArrayList<Finding>()
    try {
      val st = StatFs(Environment.getDataDirectory().path)
      val free = st.availableBytes; val total = st.totalBytes
      if (total > 0 && (free < 1_500_000_000L || free * 100 / total < 10)) {
        out.add(Finding("s" + hashId("storage", weekKey(now)), "cleanup", "Your phone is running low on space", "About ${free / 1_000_000} MB is free. Ask Diablo to find big or old files to clear."))
      }
    } catch (e: Throwable) { }
    val (n, bytes) = FileIndex.apkStats(c)
    if (n >= 3 && bytes >= 100_000_000L) {
      out.add(Finding("a" + hashId("apks", monthKey(now)), "cleanup", "Old installer files are taking space", "$n installer (.apk) files use about ${bytes / 1_000_000} MB. They are safe to remove once the apps are installed."))
    }
    val old = PhoneControl.recycleOlderThan(23)
    if (old > 0) {
      out.add(Finding("r" + hashId("recycle", weekKey(now)), "cleanup", "Deleted items will be gone soon", "$old item(s) in the recycle folder are about to be cleared for good. Restore anything you still need."))
    }
    return out
  }

  private val OPEN_ITEM = Regex("^\\s*(?:[-*]\\s*\\[ \\]|todo:?|to do:?|\\[ \\])\\s*(.+)$", setOf(RegexOption.IGNORE_CASE, RegexOption.MULTILINE))

  /** Notes with open to-do lines that have not been touched for a few days. */
  private fun unfinishedFindings(c: Context, now: Long): List<Finding> {
    val out = ArrayList<Finding>()
    for (r in FileIndex.scoutNotes(c, now - 60 * 86400000L, now - 3 * 86400000L, 60)) {
      if (looksPrivate(r.text)) continue
      val items = OPEN_ITEM.findAll(r.text).map { it.groupValues[1].trim() }.filter { it.length > 2 }.toList()
      if (items.isEmpty()) continue
      val first = items.first().take(80)
      val more = if (items.size > 1) " and ${items.size - 1} more" else ""
      out.add(Finding("u" + hashId("unfinished", r.path, monthKey(now)), "unfinished", "Unfinished: ${r.name.substringBeforeLast('.')}", "Still open: $first$more.", r.path))
    }
    return out
  }

  private fun appFindings(c: Context): List<Finding> {
    val out = ArrayList<Finding>()
    try {
      val arr = JSONObject(Guardian.scan(c, 5)).optJSONArray("apps") ?: return out
      for (i in 0 until arr.length()) {
        val a = arr.getJSONObject(i)
        if (a.optString("level") != "high") continue
        val why = a.optJSONArray("reasons")?.optString(0) ?: "It asks for powerful permissions."
        out.add(Finding("p" + hashId("app", a.optString("pkg")), "apps", "Check an app: ${a.optString("name")}", why))
        if (out.size >= 2) break
      }
    } catch (e: Throwable) { }
    return out
  }

  // ---------------- the run ----------------
  fun runOnce(c: Context, force: Boolean = false, waitIndex: Boolean = false): Int {
    val app = c.applicationContext
    val cfg = config(app)
    if (!cfg.optBoolean("enabled") && !force) return 0
    val now = System.currentTimeMillis()
    val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
    if (!force && inQuietHours(hour, cfg.optInt("quietStart", 22), cfg.optInt("quietEnd", 7))) return 0
    val p = prefs(app)
    val since = p.getLong("lastScan", now - 14 * 86400000L)
    // From the background job, wait for the file pass so what it reads is what we look at; from an alarm or a button, do not wait.
    try { if (waitIndex) FileIndex.refreshBlocking(app, true) else FileIndex.refresh(app, true) } catch (e: Throwable) { }

    val cats = cfg.getJSONObject("cats")
    val all = ArrayList<Finding>()
    try { all.addAll(textFindings(app, cfg, since, now)) } catch (e: Throwable) { }
    if (cats.optBoolean("cleanup", true)) try { all.addAll(cleanupFindings(app, now)) } catch (e: Throwable) { }
    if (cats.optBoolean("apps", true)) all.addAll(appFindings(app))
    try { all.addAll(taskFindings(app, cfg, now)) } catch (e: Throwable) { }
    if (cats.optBoolean("unfinished", true)) try { all.addAll(unfinishedFindings(app, now)) } catch (e: Throwable) { }

    val seen = try { JSONObject(p.getString("seen", "{}") ?: "{}") } catch (e: Throwable) { JSONObject() }
    val cutoff = now - 90 * 86400000L
    val keys = seen.keys().asSequence().toList()
    for (k in keys) if (seen.optLong(k) < cutoff) seen.remove(k)

    val perCat = HashMap<String, Int>()
    val fresh = ArrayList<Finding>()
    for (f in all) {
      if (seen.has(f.id)) continue
      if (muted(app, f.cat)) continue
      val n = perCat[f.cat] ?: 0
      if (n >= PER_CATEGORY) continue
      perCat[f.cat] = n + 1
      fresh.add(f)
    }
    val pending = try { JSONArray(p.getString("pending", "[]")) } catch (e: Throwable) { JSONArray() }
    for (f in fresh) {
      seen.put(f.id, now)
      pending.put(f.json().put("ts", now))
      notify(app, f)
    }
    while (pending.length() > 100) pending.remove(0)
    val recent = try { JSONArray(p.getString("recent", "[]")) } catch (e: Throwable) { JSONArray() }
    for (f in fresh) recent.put(f.json().put("ts", now))
    val keep = JSONArray()
    for (i in 0 until recent.length()) { val o = recent.optJSONObject(i); if (o != null && o.optLong("ts") > now - 3 * 86400000L) keep.put(o) }
    while (keep.length() > 60) keep.remove(0)
    p.edit().putString("recent", keep.toString()).apply()
    p.edit().putString("seen", seen.toString()).putString("pending", pending.toString())
      .putLong("lastScan", now).putLong("lastRun", now).putInt("lastCount", fresh.size)
      .putInt("weekSent", p.getInt("weekSent", 0) + fresh.size).apply()
    return fresh.size
  }

  private fun notify(c: Context, f: Finding) {
    try {
      if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return
      val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Diablo suggestions", NotificationManager.IMPORTANCE_DEFAULT))
      }
      val nid = f.id.hashCode()
      val launch = c.packageManager.getLaunchIntentForPackage(c.packageName)
      val open = launch?.let { PendingIntent.getActivity(c, nid, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
      val no = Intent(c, ScoutActionReceiver::class.java).setAction(ACTION_NOT_USEFUL).putExtra("cat", f.cat).putExtra("nid", nid)
      val noPi = PendingIntent.getBroadcast(c, nid, no, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      val n = NotificationCompat.Builder(c, CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(f.title).setContentText(f.text)
        .setStyle(NotificationCompat.BigTextStyle().bigText(f.text)).setAutoCancel(true).setContentIntent(open)
        .setSubText(WHY[f.cat] ?: "").addAction(0, "Not useful", noPi).build()
      nm.notify(nid, n)
    } catch (e: Throwable) {
      // notifications are best effort
    }
  }

  // ---------------- for the app ----------------
  fun takeFindings(c: Context): String {
    val p = prefs(c)
    val out = p.getString("pending", "[]") ?: "[]"
    p.edit().putString("pending", "[]").apply()
    return JSONObject().put("findings", try { JSONArray(out) } catch (e: Throwable) { JSONArray() }).toString()
  }

  fun feedback(c: Context, cat: String, verdict: String): String {
    if (cat !in CATEGORIES && cat != "ai") return JSONObject().put("ok", false).toString()
    val p = prefs(c)
    if (verdict == "reset") {
      p.edit().putInt("no:$cat", 0).apply()
      return JSONObject().put("ok", true).toString()
    }
    val key = (if (verdict == "yes") "yes:" else "no:") + cat
    p.edit().putInt(key, p.getInt(key, 0) + 1).apply()
    if (verdict != "yes") p.edit().putInt("weekNo", p.getInt("weekNo", 0) + 1).apply()
    return JSONObject().put("ok", true).toString()
  }

  // ---------------- morning briefing and evening look-ahead ----------------
  private const val EVENING_ID = 7304
  const val EVENING_HOUR = 19

  private fun alarmPi(c: Context, id: Int, action: String): PendingIntent =
    PendingIntent.getBroadcast(c, id, Intent(c, ScoutActionReceiver::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

  private fun scheduleAt(c: Context, hour: Int, id: Int, action: String) {
    try {
      val cal = Calendar.getInstance()
      cal.set(Calendar.HOUR_OF_DAY, hour); cal.set(Calendar.MINUTE, 0); cal.set(Calendar.SECOND, 0); cal.set(Calendar.MILLISECOND, 0)
      if (cal.timeInMillis <= System.currentTimeMillis() + 60000L) cal.add(Calendar.DAY_OF_YEAR, 1)
      val am = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
      val exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
      if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.timeInMillis, alarmPi(c, id, action))
      else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, cal.timeInMillis, alarmPi(c, id, action))
    } catch (e: Throwable) { }
  }

  fun scheduleBrief(c: Context) {
    val cfg = config(c)
    scheduleAt(c, cfg.optInt("briefingHour", 11), BRIEF_ID, ACTION_BRIEF)
    if (cfg.optBoolean("evening", true)) scheduleAt(c, EVENING_HOUR, EVENING_ID, ACTION_EVENING) else cancelAt(c, EVENING_ID, ACTION_EVENING)
  }

  private fun cancelAt(c: Context, id: Int, action: String) {
    try { (c.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(alarmPi(c, id, action)) } catch (e: Throwable) { }
  }

  fun cancelBrief(c: Context) {
    cancelAt(c, BRIEF_ID, ACTION_BRIEF)
    cancelAt(c, EVENING_ID, ACTION_EVENING)
  }

  /** The briefing text: what the background looks found in the last two days, most urgent kinds first. Empty when there is nothing. */
  fun briefText(c: Context, now: Long): String {
    val recent = try { JSONArray(prefs(c).getString("recent", "[]")) } catch (e: Throwable) { JSONArray() }
    val order = listOf("deadlines", "money", "ai", "unfinished", "cleanup", "apps")
    val items = ArrayList<JSONObject>()
    for (i in 0 until recent.length()) { val o = recent.optJSONObject(i); if (o != null && o.optLong("ts") > now - 2 * 86400000L) items.add(o) }
    if (items.isEmpty()) return ""
    items.sortBy { order.indexOf(it.optString("cat")).let { x -> if (x < 0) 99 else x } }
    val hello = if (Calendar.getInstance().get(Calendar.HOUR_OF_DAY) < 12) "Good morning." else "Hello."
    val top = items.take(4).joinToString(" ") { it.optString("title").trimEnd('.') + "." }
    val more = if (items.size > 4) " And ${items.size - 4} more." else ""
    return "$hello Here is what needs a look. $top$more"
  }

  fun voiceReport(c: Context): String = JSONObject().put("ok", true).put("report", prefs(c).getString("voiceReport", "") ?: "").toString()

  private fun sentences(text: String): List<String> {
    val out = ArrayList<String>()
    for (raw in text.split(Regex("(?<=[.!?])\\s+"))) {
      var t = raw.trim()
      while (t.length > 220) {
        val cut = t.lastIndexOf(' ', 220).let { if (it < 60) 220 else it }
        out.add(t.substring(0, cut).trim()); t = t.substring(cut).trim()
      }
      if (t.isNotEmpty()) out.add(t)
    }
    return out
  }

  /** One try with one voice engine. Returns what happened: "ok", or the reason it did not work. */
  private fun trySpeak(c: Context, parts: List<String>, engine: String?, forceEnglish: Boolean): Pair<Boolean, String> {
    val ready = CountDownLatch(1)
    val done = CountDownLatch(1)
    var status = -1
    var started = false
    var failed = false
    var lang = ""
    var tts: TextToSpeech? = null
    val last = "scout-${parts.size - 1}"
    try {
      val listener = TextToSpeech.OnInitListener { st -> status = st; ready.countDown() }
      tts = if (engine == null) TextToSpeech(c.applicationContext, listener) else TextToSpeech(c.applicationContext, listener, engine)
      if (!ready.await(8, TimeUnit.SECONDS) || status != TextToSpeech.SUCCESS) return Pair(false, "the voice engine did not start")
      val t = tts!!
      val wanted = if (forceEnglish) java.util.Locale.UK else java.util.Locale.getDefault()
      var use = wanted
      if (t.isLanguageAvailable(wanted) < TextToSpeech.LANG_AVAILABLE) {
        use = listOf(java.util.Locale.UK, java.util.Locale.US, java.util.Locale.ENGLISH).firstOrNull { t.isLanguageAvailable(it) >= TextToSpeech.LANG_AVAILABLE } ?: wanted
      }
      lang = use.toLanguageTag()
      t.language = use
      t.setAudioAttributes(android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_ALARM).setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH).build())
      t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(id: String?) { started = true }
        override fun onDone(id: String?) { if (id == last) done.countDown() }
        @Deprecated("Deprecated in Java")
        override fun onError(id: String?) { failed = true; done.countDown() }
      })
      val params = android.os.Bundle()
      params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f)
      params.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, android.media.AudioManager.STREAM_ALARM)
      parts.forEachIndexed { i, p -> t.speak(p, if (i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD, params, "scout-$i") }
      done.await(20_000L + parts.sumOf { it.length } * 90L, TimeUnit.MILLISECONDS)
    } catch (e: Throwable) {
      return Pair(false, e.message ?: "an error")
    } finally {
      try { tts?.stop(); tts?.shutdown() } catch (e: Throwable) { }
    }
    return if (started && !failed) Pair(true, "ok ($lang)") else Pair(false, if (failed) "the voice engine reported an error ($lang)" else "the voice engine made no speech ($lang)")
  }

  /** Speaks on the alarm channel (like the alarm clock) and waits until it is done. Tries other voice engines and English if the first try fails, and remembers what happened. */
  fun speakBlocking(c: Context, text: String): Boolean {
    if (text.isBlank()) return false
    val parts = sentences(text)
    val google = "com.google.android.tts"
    val googleThere = try { c.packageManager.getPackageInfo(google, 0); true } catch (e: Throwable) { false }
    val tries = ArrayList<Triple<String?, Boolean, String>>()
    tries.add(Triple(null, false, "phone's voice"))
    tries.add(Triple(null, true, "phone's voice in English"))
    if (googleThere) tries.add(Triple(google, true, "Google voice in English"))
    val notes = ArrayList<String>()
    for ((engine, english, label) in tries) {
      val (ok, why) = trySpeak(c, parts, engine, english)
      if (ok) {
        prefs(c).edit().putString("voiceReport", "Spoke fine with the $label. $why").apply()
        return true
      }
      notes.add("$label: $why")
      try { Thread.sleep(800) } catch (e: Throwable) { }
    }
    prefs(c).edit().putString("voiceReport", "Could not speak. " + notes.joinToString("; ")).apply()
    return false
  }

  private fun postBrief(app: Context, nid: Int, title: String, text: String) {
    try {
      if (!NotificationManagerCompat.from(app).areNotificationsEnabled()) return
      val nm = app.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(BRIEF_CHANNEL) == null) {
        nm.createNotificationChannel(NotificationChannel(BRIEF_CHANNEL, "Diablo daily briefing", NotificationManager.IMPORTANCE_DEFAULT))
      }
      val launch = app.packageManager.getLaunchIntentForPackage(app.packageName)
      val open = launch?.let { PendingIntent.getActivity(app, nid, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
      val listen = PendingIntent.getBroadcast(app, nid + 100, Intent(app, ScoutActionReceiver::class.java).setAction(ACTION_LISTEN).putExtra("text", text), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      val n = NotificationCompat.Builder(app, BRIEF_CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title).setContentText(text)
        .setStyle(NotificationCompat.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(open).addAction(0, "Listen", listen).build()
      nm.notify(nid, n)
    } catch (e: Throwable) { }
  }

  private fun speakIfAllowed(app: Context, cfg: JSONObject, text: String) {
    val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
    if (cfg.optBoolean("speak", true) && !inQuietHours(hour, cfg.optInt("quietStart", 22), cfg.optInt("quietEnd", 7))) speakBlocking(app, text)
  }

  /** Called by the daily alarm: look once more, post the briefing, and speak it if that is switched on. */
  fun brief(c: Context) {
    val app = c.applicationContext
    scheduleBrief(app)
    val cfg = config(app)
    if (!cfg.optBoolean("enabled")) return
    try { runOnce(app) } catch (e: Throwable) { }
    try { aiDigest(app, false) } catch (e: Throwable) { }
    var text = briefText(app, System.currentTimeMillis())
    val p = prefs(app)
    if (Calendar.getInstance().get(Calendar.DAY_OF_WEEK) == Calendar.SUNDAY && p.getInt("weekSent", 0) > 0) {
      val sent = p.getInt("weekSent", 0); val no = p.getInt("weekNo", 0)
      val line = " This week I sent $sent suggestion${if (sent == 1) "" else "s"}" + (if (no > 0) " and you marked $no not useful. I will learn from that." else ".")
      text = if (text.isEmpty()) "Weekly summary.$line" else text + line
      p.edit().putInt("weekSent", 0).putInt("weekNo", 0).apply()
    }
    if (text.isEmpty()) return
    postBrief(app, BRIEF_ID, "Your Diablo briefing", text)
    speakIfAllowed(app, cfg, text)
  }

  // ---------------- tasks from the app, and the evening look-ahead ----------------
  /** The app hands over a small list of open tasks (title, due day, created time) so the background can notice overdue ones. */
  fun setTasks(c: Context, json: String): String {
    try { if (config(c).optBoolean("enabled")) scheduleBrief(c.applicationContext) } catch (e: Throwable) { } // re-check tomorrow's briefing each time the app opens
    return try {
      val arr = JSONArray(json)
      val keep = JSONArray()
      for (i in 0 until minOf(arr.length(), 100)) {
        val o = arr.getJSONObject(i)
        val title = o.optString("title").trim().take(100)
        if (title.length < 2 || looksPrivate(title)) continue
        keep.put(JSONObject().put("title", title).put("due", o.optString("due")).put("created", o.optLong("created")))
      }
      prefs(c).edit().putString("tasks", keep.toString()).apply()
      JSONObject().put("ok", true).toString()
    } catch (e: Throwable) {
      JSONObject().put("ok", false).toString()
    }
  }

  private fun tasksList(c: Context): List<JSONObject> {
    val arr = try { JSONArray(prefs(c).getString("tasks", "[]")) } catch (e: Throwable) { JSONArray() }
    return (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
  }

  private fun dayKey(ms: Long): String {
    val c = Calendar.getInstance(); c.timeInMillis = ms
    return String.format(java.util.Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH))
  }

  private fun taskFindings(c: Context, cfg: JSONObject, now: Long): List<Finding> {
    val cats = cfg.getJSONObject("cats")
    val today = dayKey(now)
    val out = ArrayList<Finding>()
    var undated = 0
    for (t in tasksList(c)) {
      val title = t.optString("title"); val due = t.optString("due")
      if (due.length == 10 && cats.optBoolean("deadlines", true)) {
        if (due < today) out.add(Finding("k" + hashId("overdue", title, due), "deadlines", "Overdue: $title", "This task was due on $due and is still open."))
        else if (due == today) out.add(Finding("k" + hashId("today", title, due), "deadlines", "Due today: $title", "This task is due today."))
      } else if (due.length != 10 && cats.optBoolean("unfinished", true) && t.optLong("created") in 1..(now - 10 * 86400000L) && undated < 2) {
        undated++
        out.add(Finding("k" + hashId("old", title, monthKey(now)), "unfinished", "Still open: $title", "This task has been waiting for more than 10 days."))
      }
    }
    return out
  }

  /** Called by the evening alarm: what is due tomorrow, what is overdue, and what the background found today. */
  fun evening(c: Context) {
    val app = c.applicationContext
    scheduleBrief(app)
    val cfg = config(app)
    if (!cfg.optBoolean("enabled") || !cfg.optBoolean("evening", true)) return
    val now = System.currentTimeMillis()
    val today = dayKey(now); val tomorrow = dayKey(now + 86400000L)
    val tasks = tasksList(app)
    val tom = tasks.filter { it.optString("due") == tomorrow }.map { it.optString("title") }
    val over = tasks.count { it.optString("due").length == 10 && it.optString("due") < today }
    val found = try {
      val rec = JSONArray(prefs(app).getString("recent", "[]"))
      (0 until rec.length()).mapNotNull { rec.optJSONObject(it) }.filter { it.optLong("ts") > now - 86400000L && it.optString("cat") in setOf("deadlines", "money", "ai") }.map { it.optString("title") }
    } catch (e: Throwable) { emptyList<String>() }
    val parts = ArrayList<String>()
    if (tom.isNotEmpty()) parts.add("Tomorrow: " + tom.take(3).joinToString(", ") + (if (tom.size > 3) " and ${tom.size - 3} more" else "") + ".")
    if (over > 0) parts.add("$over task${if (over == 1) " is" else "s are"} overdue.")
    if (found.isNotEmpty()) parts.add("Also noticed today: " + found.take(2).joinToString(", ") { it.trimEnd('.') } + ".")
    if (parts.isEmpty()) return
    val text = "Good evening. " + parts.joinToString(" ")
    postBrief(app, EVENING_ID, "Looking ahead to tomorrow", text)
    speakIfAllowed(app, cfg, text)
  }

  /** Short, non-private text snippets from recent screenshots, documents and notes, for the optional AI digest (the app sends them to the person's own AI provider). */
  fun digestInputs(c: Context, sinceMs: Long, limit: Int): String {
    val arr = JSONArray()
    for (r in FileIndex.scoutTexts(c, sinceMs, 80)) {
      if (looksPrivate(r.text)) continue
      arr.put(JSONObject().put("path", r.path).put("name", r.name).put("text", r.text.replace(Regex("\\s+"), " ").trim().take(500)))
      if (arr.length() >= limit.coerceIn(1, 20)) break
    }
    return JSONObject().put("items", arr).toString()
  }

  // ---------------- background AI digest ----------------
  private val AI_HOSTS = setOf("api.groq.com", "api.mistral.ai", "openrouter.ai", "generativelanguage.googleapis.com")

  /** The app hands over one OpenAI-style provider; the key is sealed with the phone's key store and never written in plain text. */
  fun setAi(c: Context, json: String): String {
    return try {
      val o = JSONObject(json)
      val url = o.getString("url")
      val key = o.getString("key").trim()
      val model = o.getString("model").trim()
      val host = URL(url).host
      if (!url.startsWith("https://") || host !in AI_HOSTS || key.length < 8 || model.isEmpty()) return JSONObject().put("ok", false).toString()
      prefs(c).edit().putString("ai", JSONObject().put("url", url).put("model", model).put("key", SecretBox.seal(key)).toString()).apply()
      JSONObject().put("ok", true).toString()
    } catch (e: Throwable) {
      JSONObject().put("ok", false).toString()
    }
  }

  fun clearAi(c: Context) { prefs(c).edit().remove("ai").apply() }

  private fun unmetered(c: Context): Boolean = try {
    val cm = c.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val caps = cm.getNetworkCapabilities(cm.activeNetwork)
    caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
  } catch (e: Throwable) { false }

  private fun digestPrompt(rows: JSONArray): String {
    val list = StringBuilder()
    for (i in 0 until rows.length()) { val r = rows.getJSONObject(i); list.append("[${i + 1}] ${r.optString("name")}: ${r.optString("text")}\n") }
    return "You help a phone user notice things that need attention. Below are short snippets from their recent screenshots, documents and notes.\n" +
      "Pick at most 3 things that really need action soon: a deadline, a bill or payment, an appointment, a promise left unfinished. Ignore anything else. If nothing needs attention, answer [].\n" +
      "Answer with ONLY a JSON array like [{\"title\":\"Short headline\",\"why\":\"One short sentence why\",\"name\":\"the file name\"}]. Do not repeat passwords, PINs, card numbers, recovery phrases or wallet keys.\n\n" + list
  }

  /**
   * Once a day, in the background: sends a few short snippets that passed the privacy filter to the person's own AI provider
   * and posts what it picks. Needs the switch on, a handed-over key and an unmetered network (Wi-Fi) unless `force`.
   */
  fun aiDigest(c: Context, force: Boolean = false): Int {
    val app = c.applicationContext
    val cfg = config(app)
    if (!cfg.optBoolean("digest") || (!cfg.optBoolean("enabled") && !force)) return 0
    val p = prefs(app)
    val now = System.currentTimeMillis()
    if (!force && now - p.getLong("lastDigest", 0L) < 20 * 3600000L) return 0
    if (!force && (!unmetered(app) || muted(app, "ai"))) return 0
    val ai = try { JSONObject(p.getString("ai", null) ?: return 0) } catch (e: Throwable) { return 0 }
    val key = SecretBox.open(ai.optString("key")) ?: return 0
    val since = maxOf(now - 3 * 86400000L, p.getLong("lastDigest", 0L))
    val rows = try { JSONObject(digestInputs(app, since, 12)).getJSONArray("items") } catch (e: Throwable) { return 0 }
    p.edit().putLong("lastDigest", now).apply()
    if (rows.length() == 0) return 0
    var answer = ""
    try {
      val conn = URL(ai.getString("url")).openConnection() as HttpURLConnection
      try {
        conn.requestMethod = "POST"
        conn.connectTimeout = 20000; conn.readTimeout = 45000
        conn.doOutput = true
        conn.setRequestProperty("Content-Type", "application/json")
        conn.setRequestProperty("Authorization", "Bearer $key")
        val body = JSONObject().put("model", ai.getString("model")).put("temperature", 0.2).put("max_tokens", 500)
          .put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", digestPrompt(rows)))).toString()
        conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        if (conn.responseCode !in 200..299) return 0
        val text = conn.inputStream.bufferedReader().use { it.readText() }
        answer = JSONObject(text).getJSONArray("choices").getJSONObject(0).getJSONObject("message").optString("content")
      } finally {
        conn.disconnect()
      }
    } catch (e: Throwable) {
      return 0
    }
    val a = answer.indexOf('['); val b = answer.lastIndexOf(']')
    if (a < 0 || b <= a) return 0
    val items = try { JSONArray(answer.substring(a, b + 1)) } catch (e: Throwable) { return 0 }
    val seen = try { JSONObject(p.getString("seen", "{}") ?: "{}") } catch (e: Throwable) { JSONObject() }
    val recent = try { JSONArray(p.getString("recent", "[]")) } catch (e: Throwable) { JSONArray() }
    var n = 0
    for (i in 0 until minOf(items.length(), 3)) {
      val o = items.optJSONObject(i) ?: continue
      val title = o.optString("title").trim().take(80)
      if (title.length < 3 || looksPrivate(title) || looksPrivate(o.optString("why"))) continue
      val id = "i" + hashId("ai", title.lowercase())
      if (seen.has(id)) continue
      val why = o.optString("why").trim().take(160)
      val f = Finding(id, "ai", title, if (why.isEmpty()) o.optString("name").take(80) else why)
      seen.put(id, now); recent.put(f.json().put("ts", now)); notify(app, f); n++
    }
    p.edit().putString("seen", seen.toString()).putString("recent", recent.toString()).putInt("weekSent", p.getInt("weekSent", 0) + n).apply()
    return n
  }
}

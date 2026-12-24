package expo.modules.diablolink

import android.app.AppOpsManager
import android.app.usage.NetworkStats
import android.app.usage.NetworkStatsManager
import android.content.Context
import android.net.ConnectivityManager
import android.net.TrafficStats
import android.os.Build
import android.os.Process
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar

/**
 * Data meter: counts what this phone sends and receives (Wi-Fi and mobile separately) from Android's own traffic counters,
 * keeps one small record per day, and knows the data plan. Needs no permission except for the per-app list (Usage access).
 */
object Meter {
  private const val PREFS = "diablo_meter"
  private val lock = Any()

  /** Last 60 seconds of traffic, newest last: [received, sent] per second. */
  private val ring = ArrayDeque<LongArray>()

  private fun prefs(c: Context) = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  fun on(c: Context): Boolean = prefs(c).getBoolean("on", true)
  fun setOn(c: Context, v: Boolean) { prefs(c).edit().putBoolean("on", v).apply() }
  fun overlayOn(c: Context): Boolean = prefs(c).getBoolean("overlay", true)
  fun overlaySize(c: Context): Int = prefs(c).getInt("osize", 16)
  fun overlayPos(c: Context): Int = prefs(c).getInt("opos", 2)
  fun setOverlay(c: Context, on: Boolean, size: Int, pos: Int) { prefs(c).edit().putBoolean("overlay", on).putInt("osize", size.coerceIn(10, 30)).putInt("opos", pos.coerceIn(0, 2)).apply() }
  fun details(c: Context): Boolean = prefs(c).getBoolean("details", false)
  fun setDetails(c: Context, v: Boolean) { prefs(c).edit().putBoolean("details", v).apply() }
  /** Set when the notification is tapped; the app reads it once and opens Data use. */
  fun setTapped(c: Context) { prefs(c).edit().putBoolean("tapped", true).apply() }
  fun takeTapped(c: Context): Boolean { val t = prefs(c).getBoolean("tapped", false); if (t) prefs(c).edit().putBoolean("tapped", false).apply(); return t }

  fun dayKey(cal: Calendar = Calendar.getInstance()): String = String.format("%04d-%02d-%02d", cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH))

  private fun read(c: Context, key: String): LongArray {
    val s = prefs(c).getString("d.$key", null) ?: return LongArray(4)
    val p = s.split(",")
    return LongArray(4) { p.getOrNull(it)?.toLongOrNull() ?: 0L }
  }

  // ---- permanence: every day is kept for good. Two copies: SharedPreferences and a file; either one repairs the other.
  private var recovered = false
  private fun file(c: Context) = java.io.File(c.applicationContext.filesDir, "meter-days.json")
  private fun daysFromPrefs(c: Context): Map<String, LongArray> {
    val m = HashMap<String, LongArray>()
    for ((k, v) in prefs(c).all) if (k.startsWith("d.") && v is String) { val p = v.split(","); m[k.substring(2)] = LongArray(4) { p.getOrNull(it)?.toLongOrNull() ?: 0L } }
    return m
  }
  private fun daysFromFile(c: Context): Map<String, LongArray> {
    val m = HashMap<String, LongArray>()
    for (f in listOf(file(c), java.io.File(file(c).path + ".bak"))) {
      try {
        if (!f.exists()) continue
        val o = JSONObject(f.readText())
        for (k in o.keys()) { val a = o.getJSONArray(k); val cur = m[k] ?: LongArray(4); for (i in 0..3) cur[i] = maxOf(cur[i], a.optLong(i, 0L)); m[k] = cur }
      } catch (e: Throwable) {}
    }
    return m
  }
  /** Puts back any day that one copy has and the other lost (the larger number wins, so nothing shrinks). */
  private fun recover(c: Context) {
    if (recovered) return
    recovered = true
    val p = daysFromPrefs(c); val f = daysFromFile(c)
    val e = prefs(c).edit(); var changed = false
    for ((k, v) in f) { val cur = p[k]; if (cur == null || (0..3).any { v[it] > cur[it] }) { val m = LongArray(4) { maxOf(v[it], cur?.get(it) ?: 0L) }; e.putString("d.$k", m.joinToString(",")); changed = true } }
    if (changed) e.apply()
  }
  private fun writeFile(c: Context) {
    try {
      val o = JSONObject(); for ((k, v) in daysFromPrefs(c)) o.put(k, JSONArray(v.toList()))
      val f = file(c); val tmp = java.io.File(f.path + ".tmp")
      tmp.writeText(o.toString())
      val bak = java.io.File(f.path + ".bak")
      if (f.exists() && (!bak.exists() || System.currentTimeMillis() - bak.lastModified() > 24 * 3600_000L)) f.copyTo(bak, true)
      tmp.renameTo(f)
    } catch (e: Throwable) {}
  }

  /** Adds traffic to today: [wifi received, wifi sent, mobile received, mobile sent]. Nothing is ever deleted. */
  fun add(c: Context, v: LongArray) {
    if (v.all { it == 0L }) return
    synchronized(lock) {
      recover(c)
      val k = dayKey()
      val cur = read(c, k)
      for (i in 0..3) cur[i] += v[i]
      prefs(c).edit().putString("d.$k", cur.joinToString(",")).commit()
      writeFile(c)
    }
  }

  /** Merges days from a backup: the larger number for each day wins. Returns how many days changed. */
  fun restore(c: Context, json: String): Int {
    var n = 0
    synchronized(lock) {
      recover(c)
      try {
        val o = JSONObject(json); val days = if (o.has("days")) o.getJSONObject("days") else o
        val e = prefs(c).edit()
        for (k in days.keys()) {
          if (!Regex("\\d{4}-\\d{2}-\\d{2}").matches(k)) continue
          val a = days.getJSONArray(k); val cur = read(c, k); var ch = false
          for (i in 0..3) { val x = a.optLong(i, 0L); if (x > cur[i]) { cur[i] = x; ch = true } }
          if (ch) { e.putString("d.$k", cur.joinToString(",")); n++ }
        }
        e.commit()
      } catch (x: Throwable) {}
      writeFile(c)
    }
    return n
  }

  fun dayCount(c: Context): Int = synchronized(lock) { recover(c); daysFromPrefs(c).size }

  fun today(c: Context): LongArray = synchronized(lock) { recover(c); read(c, dayKey()) }

  /** {"ok":true,"days":{"2026-12-23":[wr,wt,mr,mt],...}} */
  fun stats(c: Context): String {
    val days = JSONObject()
    synchronized(lock) {
      recover(c)
      for ((k, v) in prefs(c).all) if (k.startsWith("d.") && v is String) days.put(k.substring(2), JSONArray(v.split(",").map { it.toLongOrNull() ?: 0L }))
    }
    return JSONObject().put("ok", true).put("days", days).put("on", on(c)).put("plan", plan(c)).toString()
  }

  // ------------------------------------------------------------- live speed
  fun pushLive(rx: Long, tx: Long) { synchronized(lock) { ring.addLast(longArrayOf(rx, tx)); while (ring.size > 60) ring.removeFirst() } }
  fun live(): String = synchronized(lock) { JSONArray(ring.map { JSONArray(listOf(it[0], it[1])) }).toString() }

  /** Since the phone last started: [wifi received, wifi sent, mobile received, mobile sent]. */
  fun sinceBoot(): String {
    val rx = TrafficStats.getTotalRxBytes().coerceAtLeast(0); val tx = TrafficStats.getTotalTxBytes().coerceAtLeast(0)
    val mr = TrafficStats.getMobileRxBytes().coerceAtLeast(0); val mt = TrafficStats.getMobileTxBytes().coerceAtLeast(0)
    return JSONArray(listOf((rx - mr).coerceAtLeast(0), (tx - mt).coerceAtLeast(0), mr, mt)).toString()
  }

  // ------------------------------------------------------------- text
  fun bytes(n: Long): String {
    val d = n.toDouble()
    return when {
      n < 1000 -> "$n B"
      d < 1e6 -> String.format("%.0f KB", d / 1e3)
      d < 1e9 -> String.format(if (d < 1e7) "%.1f MB" else "%.0f MB", d / 1e6)
      else -> String.format("%.2f GB", d / 1e9)
    }
  }
  fun speed(bps: Long): String = bytes(bps) + "/s"

  /** The status bar text: 0, <1 KB, 5 KB, 0.1 MB, 1.2 MB, 15 MB. Simple units spelled out; small traffic still shows. */
  fun bar(bps: Long): String {
    if (bps <= 0) return "0"
    if (bps < 1024) return "<1 KB"
    val kb = Math.round(bps / 1024.0)
    if (kb < 100) return "$kb KB"
    val mb = bps / 1048576.0
    if (mb < 10) return String.format(java.util.Locale.US, "%.1f", mb).removeSuffix(".0") + " MB"
    if (mb < 1000) return "${Math.round(mb)} MB"
    return String.format(java.util.Locale.US, "%.1f", mb / 1024.0).removeSuffix(".0") + " GB"
  }

  /** Four characters at most, for the status bar: 0, 512B, 87K, 1.2M. */
  fun icon(bps: Long): String {
    val d = bps.toDouble()
    return when {
      bps <= 0 -> "0"
      bps < 1000 -> "${bps}B"
      d < 1e5 -> String.format(if (d < 1e4) "%.1fK" else "%.0fK", d / 1e3)
      d < 1e6 -> String.format("%.0fK", d / 1e3)
      d < 1e7 -> String.format("%.1fM", d / 1e6)
      else -> String.format("%.0fM", d / 1e6).take(4)
    }
  }

  // ------------------------------------------------------------- data plan and alerts
  /** {"limit":bytes,"period":"month"|"week"|"day","day":1..28,"count":"mobile"|"all"} or {}. */
  fun plan(c: Context): JSONObject = try { JSONObject(prefs(c).getString("plan", "{}") ?: "{}") } catch (e: Exception) { JSONObject() }
  fun setPlan(c: Context, json: String): Boolean = try {
    val o = JSONObject(json)
    val limit = o.optLong("limit", 0)
    if (limit < 0 || limit > 50_000_000_000_000L) false else {
      val clean = JSONObject().put("limit", limit).put("period", o.optString("period", "month").let { if (it == "week" || it == "day") it else "month" })
        .put("day", o.optInt("day", 1).coerceIn(1, 28)).put("count", if (o.optString("count") == "all") "all" else "mobile")
      prefs(c).edit().putString("plan", if (limit == 0L) "{}" else clean.toString()).remove("alerted").apply()
      true
    }
  } catch (e: Exception) { false }

  /** First day of the current plan period. */
  fun periodStart(p: JSONObject): Calendar {
    val cal = Calendar.getInstance().also { it.set(Calendar.HOUR_OF_DAY, 0); it.set(Calendar.MINUTE, 0); it.set(Calendar.SECOND, 0); it.set(Calendar.MILLISECOND, 0) }
    when (p.optString("period", "month")) {
      "day" -> {}
      "week" -> cal.add(Calendar.DAY_OF_YEAR, -6)
      else -> {
        val d = p.optInt("day", 1).coerceIn(1, 28)
        if (cal.get(Calendar.DAY_OF_MONTH) < d) cal.add(Calendar.MONTH, -1)
        cal.set(Calendar.DAY_OF_MONTH, d)
      }
    }
    return cal
  }

  /** Bytes used in the current plan period (mobile only unless the plan counts everything). */
  fun planUsed(c: Context, p: JSONObject): Long {
    val start = periodStart(p); val end = Calendar.getInstance()
    var sum = 0L
    synchronized(lock) {
      val cal = start.clone() as Calendar
      while (!cal.after(end)) {
        val v = read(c, dayKey(cal))
        sum += v[2] + v[3] + if (p.optString("count") == "all") v[0] + v[1] else 0L
        cal.add(Calendar.DAY_OF_YEAR, 1)
      }
    }
    return sum
  }

  /** 0 = fine, 80 = passed 80%, 100 = passed the limit. Each level is reported once per period. */
  fun alertLevel(c: Context): Int {
    val p = plan(c); val limit = p.optLong("limit", 0)
    if (limit <= 0) return 0
    val used = planUsed(c, p)
    val level = if (used >= limit) 100 else if (used * 10 >= limit * 8) 80 else 0
    if (level == 0) return 0
    val tag = dayKey(periodStart(p)) + ":" + level
    val seen = prefs(c).getString("alerted", "") ?: ""
    if (seen.split("|").contains(tag)) return 0
    val keep = seen.split("|").filter { it.startsWith(dayKey(periodStart(p))) }
    prefs(c).edit().putString("alerted", (keep + tag).joinToString("|")).apply()
    return level
  }

  // ------------------------------------------------------------- per-app usage (needs Usage access)
  fun hasUsageAccess(c: Context): Boolean = try {
    val ops = c.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    val mode = if (Build.VERSION.SDK_INT >= 29) ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.packageName)
    else @Suppress("DEPRECATION") ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.packageName)
    mode == AppOpsManager.MODE_ALLOWED
  } catch (e: Throwable) { false }

  private fun appName(c: Context, uid: Int): Pair<String, String> {
    if (uid == 1000) return Pair("Android system", "android")
    if (uid == NetworkStats.Bucket.UID_REMOVED) return Pair("Removed apps", "removed")
    if (uid == NetworkStats.Bucket.UID_TETHERING) return Pair("Hotspot sharing", "tethering")
    return try {
      val pkg = c.packageManager.getPackagesForUid(uid)?.firstOrNull() ?: return Pair("App $uid", "uid$uid")
      val label = try { c.packageManager.getApplicationLabel(c.packageManager.getApplicationInfo(pkg, 0)).toString() } catch (e: Exception) { pkg.substringAfterLast('.') }
      Pair(label, pkg)
    } catch (e: Exception) { Pair("App $uid", "uid$uid") }
  }

  /** {"ok":true,"apps":[{"n":"Chrome","p":"com.android.chrome","w":bytes,"m":bytes}]}, biggest first. */
  fun apps(c: Context, days: Int): String {
    if (!hasUsageAccess(c)) return JSONObject().put("ok", false).put("error", "needs_usage_access").toString()
    val d = days.coerceIn(1, 90)
    val start = Calendar.getInstance().also { it.set(Calendar.HOUR_OF_DAY, 0); it.set(Calendar.MINUTE, 0); it.set(Calendar.SECOND, 0); it.add(Calendar.DAY_OF_YEAR, -(d - 1)) }.timeInMillis
    val end = System.currentTimeMillis()
    val nsm = c.getSystemService(Context.NETWORK_STATS_SERVICE) as NetworkStatsManager
    val per = HashMap<Int, LongArray>()
    var got = false
    for ((i, type) in listOf(ConnectivityManager.TYPE_WIFI, ConnectivityManager.TYPE_MOBILE).withIndex()) {
      try {
        val st = nsm.querySummary(type, null, start, end)
        val b = NetworkStats.Bucket()
        while (st.hasNextBucket()) { st.getNextBucket(b); per.getOrPut(b.uid) { LongArray(2) }[i] += b.rxBytes + b.txBytes }
        st.close(); got = true
      } catch (e: Throwable) {}
    }
    if (!got) return JSONObject().put("ok", false).put("error", "This phone would not give per-app numbers.").toString()
    // The same app can have several uids' worth of buckets under one name; merge by name.
    val byName = LinkedHashMap<String, JSONObject>()
    for ((uid, v) in per) {
      if (v[0] + v[1] <= 0) continue
      val (n, p) = appName(c, uid)
      val o = byName.getOrPut(p) { JSONObject().put("n", n).put("p", p).put("w", 0L).put("m", 0L) }
      o.put("w", o.getLong("w") + v[0]).put("m", o.getLong("m") + v[1])
    }
    val list = byName.values.sortedByDescending { it.getLong("w") + it.getLong("m") }.take(40)
    return JSONObject().put("ok", true).put("apps", JSONArray(list)).toString()
  }
}

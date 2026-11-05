package expo.modules.diabloalarm

import android.app.ActivityManager
import android.app.AppOpsManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.admin.DevicePolicyManager
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.app.usage.StorageStatsManager
import android.app.usage.UsageStatsManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.database.sqlite.SQLiteDatabase
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.PowerManager
import android.os.Process
import android.os.StatFs
import android.os.storage.StorageManager
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Device Guardian, phases 1 and 2: app risk scoring, install/update watcher, accessibility and device-admin watch,
 * memory/battery/thermal/storage/screen-time reports, and a small history. Offline only, framework APIs only.
 * Everything returns JSON text; problems come back as {"error": "..."} (never a crash).
 */
object Guardian {
  private const val CHANNEL = "diablo_guardian"
  const val JOB_ID = 7301
  private const val KEEP_DAYS = 30

  private fun err(msg: String) = JSONObject().put("error", msg).toString()

  // ---------------- storage ----------------
  internal fun db(c: Context): SQLiteDatabase {
    val d = SQLiteDatabase.openOrCreateDatabase(File(c.filesDir, "diablo_guardian.db"), null)
    d.execSQL("CREATE TABLE IF NOT EXISTS snapshots (ts INTEGER PRIMARY KEY, battery INTEGER, charging INTEGER, temp REAL, memAvailMb INTEGER, storageFreeMb INTEGER, thermal INTEGER)")
    d.execSQL("CREATE TABLE IF NOT EXISTS app_usage (day TEXT, pkg TEXT, fg_ms INTEGER, PRIMARY KEY(day, pkg))")
    d.execSQL("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)")
    d.execSQL("CREATE TABLE IF NOT EXISTS scores (pkg TEXT PRIMARY KEY, score INTEGER, updated INTEGER)")
    d.execSQL("CREATE TABLE IF NOT EXISTS data_usage (day TEXT, pkg TEXT, wifi INTEGER, mobile INTEGER, PRIMARY KEY(day, pkg))")
    d.execSQL("CREATE TABLE IF NOT EXISTS notif_counts (day TEXT, pkg TEXT, n INTEGER, PRIMARY KEY(day, pkg))")
    d.execSQL("CREATE TABLE IF NOT EXISTS dns_log (day TEXT, host TEXT, pkg TEXT, n INTEGER, blocked INTEGER, PRIMARY KEY(day, host, pkg))")
    return d
  }

  private fun getKv(d: SQLiteDatabase, k: String): String? =
    d.rawQuery("SELECT v FROM kv WHERE k = ?", arrayOf(k)).use { if (it.moveToFirst()) it.getString(0) else null }

  private fun setKv(d: SQLiteDatabase, k: String, v: String) {
    d.execSQL("INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)", arrayOf<Any>(k, v))
  }

  // ---------------- app facts and scoring ----------------
  private val STORES = setOf("com.android.vending", "com.sec.android.app.samsungapps", "com.amazon.venezia", "com.huawei.appmarket", "com.xiaomi.mipicks", "com.heytap.market")

  private class Facts(
    val pkg: String,
    val label: String,
    val perms: Set<String>,
    val hasLauncher: Boolean,
    val installer: String?,
    val accessibilityService: Boolean,
    val listenerService: Boolean,
    val adminCapable: Boolean,
    val accessibilityOn: Boolean,
    val listenerOn: Boolean,
    val adminOn: Boolean,
    val firstInstall: Long,
    val lastUpdate: Long,
  )

  private fun short(p: String) = p.removePrefix("android.permission.")

  private fun score(f: Facts): Pair<Int, List<String>> {
    var s = 0
    val why = ArrayList<String>()
    fun add(n: Int, text: String) { s += n; why.add(text) }
    val sms = f.perms.any { it in setOf("android.permission.READ_SMS", "android.permission.RECEIVE_SMS", "android.permission.SEND_SMS", "android.permission.RECEIVE_MMS") }
    val overlay = "android.permission.SYSTEM_ALERT_WINDOW" in f.perms
    if (f.accessibilityService) add(if (f.accessibilityOn) 35 else 25, if (f.accessibilityOn) "An accessibility service is switched on: it can watch and control the screen" else "Can run as an accessibility service (watch and control the screen)")
    if (sms) add(20, "Can read or send text messages")
    if (sms && f.accessibilityService) add(15, "Text messages together with accessibility is a common pattern in bank-stealing apps")
    if (f.adminCapable) add(if (f.adminOn) 25 else 15, if (f.adminOn) "Is an active device administrator (hard to remove)" else "Can ask to become a device administrator")
    if (overlay) add(15, "Can draw over other apps")
    if (overlay && (f.adminCapable || f.accessibilityService)) add(15, "Overlay together with admin or accessibility can trick you into tapping things")
    if (f.listenerService) add(if (f.listenerOn) 12 else 8, "Can read your notifications")
    if (!f.hasLauncher) add(15, "Has no icon in the app drawer")
    val sideloaded = f.installer == null || f.installer !in STORES
    if (sideloaded) add(15, "Not installed from an app store")
    if ("android.permission.READ_CALL_LOG" in f.perms) add(10, "Can read your call history")
    if ("android.permission.REQUEST_INSTALL_PACKAGES" in f.perms) add(8, "Can install other apps")
    if ("android.permission.ACCESS_BACKGROUND_LOCATION" in f.perms) add(8, "Can use your location in the background")
    for ((p, t) in listOf("android.permission.READ_CONTACTS" to "Can read your contacts", "android.permission.RECORD_AUDIO" to "Can use the microphone", "android.permission.CAMERA" to "Can use the camera", "android.permission.ACCESS_FINE_LOCATION" to "Can see your precise location")) {
      if (p in f.perms) add(5, t)
    }
    if (f.perms.size > 30) add(5, "Asks for a very large number of permissions (${f.perms.size})")
    return Pair(s.coerceAtMost(100), why)
  }

  private fun level(score: Int) = if (score >= 50) "high" else if (score >= 25) "medium" else "low"

  private fun enabledAccessibility(c: Context): Set<String> {
    val raw = Settings.Secure.getString(c.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return emptySet()
    return raw.split(':').mapNotNull { ComponentName.unflattenFromString(it)?.packageName }.toSet()
  }

  private fun activeAdmins(c: Context): Set<String> = try {
    ((c.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager).activeAdmins ?: emptyList<ComponentName>()).map { it.packageName }.toSet()
  } catch (e: Exception) { emptySet() }

  private fun enabledListeners(c: Context): Set<String> = try {
    NotificationManagerCompat.getEnabledListenerPackages(c)
  } catch (e: Exception) { emptySet() }

  private fun launcherPackages(pm: PackageManager): Set<String> {
    val i = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    return pm.queryIntentActivities(i, 0).map { it.activityInfo.packageName }.toSet()
  }

  @Suppress("DEPRECATION")
  private fun installerOf(pm: PackageManager, pkg: String): String? = try {
    if (Build.VERSION.SDK_INT >= 30) pm.getInstallSourceInfo(pkg).installingPackageName else pm.getInstallerPackageName(pkg)
  } catch (e: Exception) { null }

  @Suppress("DEPRECATION")
  private fun flags() = PackageManager.GET_PERMISSIONS or PackageManager.GET_SERVICES or PackageManager.GET_RECEIVERS

  private fun factsFor(c: Context, pi: PackageInfo, launchers: Set<String>, acc: Set<String>, adm: Set<String>, lis: Set<String>): Facts {
    val pm = c.packageManager
    val ai = pi.applicationInfo
    val label = try { pm.getApplicationLabel(ai!!).toString() } catch (e: Exception) { pi.packageName }
    return Facts(
      pkg = pi.packageName,
      label = label,
      perms = (pi.requestedPermissions ?: emptyArray()).toSet(),
      hasLauncher = pi.packageName in launchers,
      installer = installerOf(pm, pi.packageName),
      accessibilityService = pi.services?.any { it.permission == "android.permission.BIND_ACCESSIBILITY_SERVICE" } == true,
      listenerService = pi.services?.any { it.permission == "android.permission.BIND_NOTIFICATION_LISTENER_SERVICE" } == true,
      adminCapable = pi.receivers?.any { it.permission == "android.permission.BIND_DEVICE_ADMIN" } == true,
      accessibilityOn = pi.packageName in acc,
      listenerOn = pi.packageName in lis,
      adminOn = pi.packageName in adm,
      firstInstall = pi.firstInstallTime,
      lastUpdate = pi.lastUpdateTime,
    )
  }

  private fun isSystem(pi: PackageInfo): Boolean = (pi.applicationInfo?.flags ?: 0) and ApplicationInfo.FLAG_SYSTEM != 0

  private fun toJson(f: Facts): JSONObject {
    val (s, why) = score(f)
    return JSONObject().put("pkg", f.pkg).put("name", f.label).put("score", s).put("level", level(s)).put("reasons", JSONArray(why))
      .put("installer", f.installer ?: "").put("installed", f.firstInstall).put("updated", f.lastUpdate)
  }

  @Suppress("DEPRECATION")
  fun scan(c: Context, limit: Int): String {
    return try {
      val pm = c.packageManager
      val launchers = launcherPackages(pm)
      val acc = enabledAccessibility(c); val adm = activeAdmins(c); val lis = enabledListeners(c)
      val list = ArrayList<JSONObject>()
      var scanned = 0
      for (pi in pm.getInstalledPackages(flags())) {
        if (pi.packageName == c.packageName || isSystem(pi)) continue
        scanned++
        list.add(toJson(factsFor(c, pi, launchers, acc, adm, lis)))
      }
      list.sortByDescending { it.getInt("score") }
      val arr = JSONArray()
      list.take(limit.coerceIn(1, 40)).forEach { arr.put(it) }
      val high = list.count { it.getInt("score") >= 50 }
      val medium = list.count { it.getInt("score") in 25..49 }
      JSONObject().put("apps", arr).put("scanned", scanned).put("high", high).put("medium", medium).toString()
    } catch (e: Throwable) {
      err("The app scan could not finish on this phone.")
    }
  }

  @Suppress("DEPRECATION")
  fun checkApp(c: Context, query: String): String {
    return try {
      val q = query.trim().lowercase()
      val pm = c.packageManager
      val launchers = launcherPackages(pm)
      val acc = enabledAccessibility(c); val adm = activeAdmins(c); val lis = enabledListeners(c)
      val hits = pm.getInstalledPackages(flags()).map { factsFor(c, it, launchers, acc, adm, lis) }
        .filter { it.pkg.lowercase() == q || it.label.lowercase() == q || it.label.lowercase().contains(q) }
      if (hits.isEmpty()) return err("No installed app matches that name.")
      val arr = JSONArray()
      hits.take(5).forEach { arr.put(toJson(it)) }
      JSONObject().put("apps", arr).toString()
    } catch (e: Throwable) {
      err("That app could not be checked.")
    }
  }

  fun watchState(c: Context): String {
    val pm = c.packageManager
    fun named(set: Set<String>) = JSONArray().also { a ->
      set.forEach { p ->
        val label = try { pm.getApplicationLabel(pm.getApplicationInfo(p, 0)).toString() } catch (e: Exception) { p }
        a.put(JSONObject().put("pkg", p).put("name", label))
      }
    }
    return JSONObject().put("accessibility", named(enabledAccessibility(c))).put("admins", named(activeAdmins(c))).put("listeners", named(enabledListeners(c))).toString()
  }

  // ---------------- notifications ----------------
  private fun alert(c: Context, id: Int, title: String, text: String) {
    try {
      if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(c, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) return
      val nm = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= 26 && nm.getNotificationChannel(CHANNEL) == null) {
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Device Guardian", NotificationManager.IMPORTANCE_DEFAULT))
      }
      val launch = c.packageManager.getLaunchIntentForPackage(c.packageName)
      val pi = launch?.let { PendingIntent.getActivity(c, id, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
      val n = NotificationCompat.Builder(c, CHANNEL).setSmallIcon(android.R.drawable.ic_dialog_alert).setContentTitle(title).setContentText(text)
        .setStyle(NotificationCompat.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(pi).build()
      nm.notify(id, n)
    } catch (e: Throwable) {
      // alerts are best effort
    }
  }

  // ---------------- watcher ----------------
  fun isMonitoring(c: Context): Boolean {
    val d = db(c)
    try { return getKv(d, "monitor") == "1" } finally { d.close() }
  }

  /** Called by the install/update receiver. Only alerts when the user switched the guardian on. */
  @Suppress("DEPRECATION")
  fun onPackageEvent(c: Context, pkg: String, updated: Boolean) {
    val d = db(c)
    try {
      if (getKv(d, "monitor") != "1") return
      val pm = c.packageManager
      val pi = pm.getPackageInfo(pkg, flags())
      if (isSystem(pi)) return
      val f = factsFor(c, pi, launcherPackages(pm), enabledAccessibility(c), activeAdmins(c), enabledListeners(c))
      val (s, why) = score(f)
      val prev = d.rawQuery("SELECT score FROM scores WHERE pkg = ?", arrayOf(pkg)).use { if (it.moveToFirst()) it.getInt(0) else -1 }
      d.execSQL("INSERT OR REPLACE INTO scores (pkg, score, updated) VALUES (?, ?, ?)", arrayOf<Any>(pkg, s, System.currentTimeMillis()))
      val worse = prev < 0 || s >= prev + 15
      if (s >= 40 && worse) {
        alert(c, 7000 + (pkg.hashCode() and 0xfff), (if (updated) "Updated app looks risky: " else "New app looks risky: ") + f.label,
          "Risk score $s of 100. " + why.take(3).joinToString(". ") + ". Open Diablo and ask “is ${f.label} safe?”")
      }
    } catch (e: Throwable) {
      // ignore
    } finally {
      d.close()
    }
  }

  /** Compares the enabled accessibility services, device admins and notification listeners with last time and alerts on new ones. */
  private fun checkWatch(c: Context, d: SQLiteDatabase) {
    val pm = c.packageManager
    fun label(p: String) = try { pm.getApplicationLabel(pm.getApplicationInfo(p, 0)).toString() } catch (e: Exception) { p }
    val now = HashSet<String>()
    enabledAccessibility(c).forEach { now.add("a:$it") }
    activeAdmins(c).forEach { now.add("d:$it") }
    enabledListeners(c).forEach { now.add("n:$it") }
    val before = getKv(d, "watch")
    if (before != null) {
      val old = before.split('\n').filter { it.isNotBlank() }.toSet()
      for (k in now - old) {
        val p = k.substring(2)
        if (p == c.packageName) continue
        val what = when (k[0]) { 'a' -> "an accessibility service"; 'd' -> "a device administrator"; else -> "notification access" }
        alert(c, 7500 + (k.hashCode() and 0xfff), "New $what: ${label(p)}", "${label(p)} was just given $what on your phone. If you did not do this, open Diablo and ask “is ${label(p)} safe?”")
      }
    }
    setKv(d, "watch", now.joinToString("\n"))
  }

  // ---------------- phase 2: health ----------------
  private fun memInfoLines(): Map<String, Long> {
    val out = HashMap<String, Long>()
    try {
      File("/proc/meminfo").bufferedReader().useLines { lines ->
        for (l in lines) {
          val parts = l.split(Regex("\\s+"))
          if (parts.size >= 2) out[parts[0].removeSuffix(":")] = parts[1].toLongOrNull() ?: 0L
        }
      }
    } catch (e: Exception) { /* not readable on this phone */ }
    return out
  }

  private fun thermalName(status: Int) = when (status) {
    0 -> "none"; 1 -> "light"; 2 -> "moderate"; 3 -> "severe"; 4 -> "critical"; 5 -> "emergency"; 6 -> "shutdown"; else -> "unknown"
  }

  fun health(c: Context): String {
    val o = JSONObject()
    try {
      val am = c.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      val mi = ActivityManager.MemoryInfo()
      am.getMemoryInfo(mi)
      o.put("memTotalMb", mi.totalMem / 1048576).put("memAvailMb", mi.availMem / 1048576).put("memLow", mi.lowMemory).put("memThresholdMb", mi.threshold / 1048576)
      val m = memInfoLines()
      if (m.isNotEmpty()) {
        o.put("memAvailableKb", m["MemAvailable"] ?: 0L).put("swapTotalMb", (m["SwapTotal"] ?: 0L) / 1024).put("swapFreeMb", (m["SwapFree"] ?: 0L) / 1024)
      }
    } catch (e: Throwable) {}
    try {
      val b = c.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      if (b != null) {
        val level = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1); val scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
        if (level >= 0 && scale > 0) o.put("batteryPercent", level * 100 / scale)
        val st = b.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        o.put("charging", st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL)
        o.put("batteryTempC", b.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) / 10.0)
        o.put("batteryHealth", when (b.getIntExtra(BatteryManager.EXTRA_HEALTH, 1)) { 2 -> "good"; 3 -> "overheated"; 4 -> "dead"; 5 -> "over voltage"; 6 -> "failure"; 7 -> "cold"; else -> "unknown" })
        if (Build.VERSION.SDK_INT >= 34) { val cc = b.getIntExtra("android.os.extra.CYCLE_COUNT", -1); if (cc >= 0) o.put("batteryCycles", cc) }
      }
    } catch (e: Throwable) {}
    try {
      val pmgr = c.getSystemService(Context.POWER_SERVICE) as PowerManager
      o.put("powerSave", pmgr.isPowerSaveMode)
      if (Build.VERSION.SDK_INT >= 29) o.put("thermal", thermalName(pmgr.currentThermalStatus))
    } catch (e: Throwable) {}
    try {
      val s = StatFs(Environment.getExternalStorageDirectory().path)
      o.put("storageFreeMb", s.availableBytes / 1048576).put("storageTotalMb", s.totalBytes / 1048576)
    } catch (e: Throwable) {}
    o.put("uptimeHours", android.os.SystemClock.elapsedRealtime() / 3600000.0)
    return o.toString()
  }

  // ---------------- usage access (screen time, storage per app) ----------------
  fun hasUsageAccess(c: Context): Boolean = try {
    val ops = c.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
    val mode = if (Build.VERSION.SDK_INT >= 29) ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.packageName)
    else @Suppress("DEPRECATION") ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.packageName)
    mode == AppOpsManager.MODE_ALLOWED
  } catch (e: Throwable) { false }

  fun openUsageAccess(c: Context) {
    try {
      c.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: Exception) {
      c.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }

  fun openAppSettings(c: Context, pkg: String): Boolean = try {
    c.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
  } catch (e: Exception) { false }

  private fun labelOf(pm: PackageManager, pkg: String) = try { pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString() } catch (e: Exception) { pkg }

  private fun usageToday(c: Context, days: Int): Map<String, Long> {
    val usm = c.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    val end = System.currentTimeMillis()
    val agg = usm.queryAndAggregateUsageStats(end - days * 86400000L, end)
    val out = HashMap<String, Long>()
    for ((p, s) in agg) if (s.totalTimeInForeground > 0) out[p] = s.totalTimeInForeground
    return out
  }

  fun heavyApps(c: Context, days: Int): String {
    if (!hasUsageAccess(c)) return err("needs_usage_access")
    return try {
      val pm = c.packageManager
      val list = usageToday(c, days.coerceIn(1, 30)).filterKeys { it != c.packageName }.entries.sortedByDescending { it.value }.take(12)
      val arr = JSONArray()
      list.forEach { arr.put(JSONObject().put("pkg", it.key).put("name", labelOf(pm, it.key)).put("minutes", it.value / 60000)) }
      JSONObject().put("apps", arr).put("days", days).toString()
    } catch (e: Throwable) { err("Screen time could not be read.") }
  }

  @Suppress("DEPRECATION")
  fun storageApps(c: Context, limit: Int): String {
    if (!hasUsageAccess(c)) return err("needs_usage_access")
    return try {
      val ssm = c.getSystemService(Context.STORAGE_STATS_SERVICE) as StorageStatsManager
      val pm = c.packageManager
      val rows = ArrayList<JSONObject>()
      var cacheTotal = 0L
      for (ai in pm.getInstalledApplications(0)) {
        try {
          val st = ssm.queryStatsForPackage(StorageManager.UUID_DEFAULT, ai.packageName, Process.myUserHandle())
          cacheTotal += st.cacheBytes
          val total = st.appBytes + st.dataBytes
          if (total > 20L * 1048576) rows.add(JSONObject().put("pkg", ai.packageName).put("name", labelOf(pm, ai.packageName)).put("appMb", st.appBytes / 1048576).put("dataMb", st.dataBytes / 1048576).put("cacheMb", st.cacheBytes / 1048576).put("totalMb", total / 1048576))
        } catch (e: Exception) { /* some system packages refuse */ }
      }
      rows.sortByDescending { it.getLong("totalMb") }
      val arr = JSONArray()
      rows.take(limit.coerceIn(1, 30)).forEach { arr.put(it) }
      JSONObject().put("apps", arr).put("cacheTotalMb", cacheTotal / 1048576).toString()
    } catch (e: Throwable) { err("Storage use per app could not be read.") }
  }

  // ---------------- history ----------------
  private fun snapshot(c: Context, d: SQLiteDatabase) {
    val h = JSONObject(health(c))
    d.execSQL(
      "INSERT OR REPLACE INTO snapshots (ts, battery, charging, temp, memAvailMb, storageFreeMb, thermal) VALUES (?,?,?,?,?,?,?)",
      arrayOf<Any>(System.currentTimeMillis(), h.optInt("batteryPercent", -1), if (h.optBoolean("charging")) 1 else 0, h.optDouble("batteryTempC", 0.0), h.optLong("memAvailMb", 0), h.optLong("storageFreeMb", 0), listOf("none", "light", "moderate", "severe", "critical", "emergency", "shutdown").indexOf(h.optString("thermal", "none")).coerceAtLeast(0))
    )
    if (hasUsageAccess(c)) {
      val day = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())
      val today = usageToday(c, 1).filterKeys { it != c.packageName }.entries.sortedByDescending { it.value }.take(30)
      for ((p, ms) in today) d.execSQL("INSERT OR REPLACE INTO app_usage (day, pkg, fg_ms) VALUES (?,?,?)", arrayOf<Any>(day, p, ms))
    }
    val cutoff = System.currentTimeMillis() - KEEP_DAYS * 86400000L
    d.execSQL("DELETE FROM snapshots WHERE ts < ?", arrayOf<Any>(cutoff))
    val cutDay = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date(cutoff))
    d.execSQL("DELETE FROM app_usage WHERE day < ?", arrayOf<Any>(cutDay))
    d.execSQL("DELETE FROM data_usage WHERE day < ?", arrayOf<Any>(cutDay))
    d.execSQL("DELETE FROM notif_counts WHERE day < ?", arrayOf<Any>(cutDay))
    val dnsCut = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date(System.currentTimeMillis() - 7 * 86400000L))
    d.execSQL("DELETE FROM dns_log WHERE day < ?", arrayOf<Any>(dnsCut))
  }

  fun history(c: Context, days: Int): String {
    val d = db(c)
    try {
      val since = System.currentTimeMillis() - days.coerceIn(1, KEEP_DAYS) * 86400000L
      val rows = JSONArray()
      d.rawQuery("SELECT ts, battery, charging, temp, memAvailMb, storageFreeMb, thermal FROM snapshots WHERE ts >= ? ORDER BY ts", arrayOf(since.toString())).use { cur ->
        val all = ArrayList<JSONObject>()
        while (cur.moveToNext()) all.add(JSONObject().put("ts", cur.getLong(0)).put("battery", cur.getInt(1)).put("charging", cur.getInt(2) == 1).put("tempC", cur.getDouble(3)).put("memAvailMb", cur.getLong(4)).put("storageFreeMb", cur.getLong(5)).put("thermal", cur.getInt(6)))
        val step = maxOf(1, all.size / 120)
        all.forEachIndexed { i, r -> if (i % step == 0) rows.put(r) }
      }
      return JSONObject().put("rows", rows).toString()
    } finally { d.close() }
  }

  // ---------------- scheduling ----------------
  /** Runs from the periodic job: a history snapshot plus the accessibility/admin watch. */
  fun runPeriodic(c: Context) {
    val d = db(c)
    try {
      snapshot(c, d)
      recordData(c, d)
      checkWatch(c, d)
      runRoutines(c, d)
    } catch (e: Throwable) {
      // try again at the next run
    } finally { d.close() }
  }

  fun start(c: Context): String {
    val d = db(c)
    try { setKv(d, "monitor", "1") } finally { d.close() }
    val js = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
    val job = JobInfo.Builder(JOB_ID, ComponentName(c, GuardianJobService::class.java))
      .setPeriodic(3600 * 1000L).setPersisted(true).build()
    js.schedule(job)
    Thread { runPeriodic(c.applicationContext) }.start() // baseline now, so only later changes raise alerts
    return JSONObject().put("ok", true).toString()
  }

  fun stop(c: Context): String {
    val d = db(c)
    try { setKv(d, "monitor", "0") } finally { d.close() }
    (c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler).cancel(JOB_ID)
    return JSONObject().put("ok", true).toString()
  }

  fun monitoring(c: Context): Boolean {
    val js = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
    return isMonitoring(c) && js.allPendingJobs.any { it.id == JOB_ID }
  }

  // ---------------- phase 3: data usage, notifications, DNS log ----------------
  private fun today(): String = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date())

  private fun startOfToday(): Long {
    val cal = java.util.Calendar.getInstance()
    cal.set(java.util.Calendar.HOUR_OF_DAY, 0); cal.set(java.util.Calendar.MINUTE, 0); cal.set(java.util.Calendar.SECOND, 0); cal.set(java.util.Calendar.MILLISECOND, 0)
    return cal.timeInMillis
  }

  /** Bytes per uid over a time range: index 0 = Wi-Fi, 1 = mobile. */
  private fun bytesByUid(c: Context, start: Long, end: Long): Map<Int, LongArray> {
    val nsm = c.getSystemService(Context.NETWORK_STATS_SERVICE) as android.app.usage.NetworkStatsManager
    val map = HashMap<Int, LongArray>()
    fun collect(type: Int, idx: Int) {
      try {
        val st = nsm.querySummary(type, null, start, end)
        val b = android.app.usage.NetworkStats.Bucket()
        while (st.hasNextBucket()) {
          st.getNextBucket(b)
          map.getOrPut(b.uid) { LongArray(2) }[idx] += b.rxBytes + b.txBytes
        }
        st.close()
      } catch (e: Exception) {
        // this network type is not readable on this phone
      }
    }
    collect(android.net.ConnectivityManager.TYPE_WIFI, 0)
    collect(android.net.ConnectivityManager.TYPE_MOBILE, 1)
    return map
  }

  private fun pkgOfUid(pm: PackageManager, uid: Int): String =
    if (uid < 10000) "android.system" else (pm.getPackagesForUid(uid)?.firstOrNull() ?: "uid.$uid")

  fun dataUsage(c: Context, days: Int): String {
    if (!hasUsageAccess(c)) return err("needs_usage_access")
    return try {
      val pm = c.packageManager
      val end = System.currentTimeMillis()
      val byPkg = HashMap<String, LongArray>()
      for ((uid, v) in bytesByUid(c, end - days.coerceIn(1, 30) * 86400000L, end)) {
        val a = byPkg.getOrPut(pkgOfUid(pm, uid)) { LongArray(2) }
        a[0] += v[0]; a[1] += v[1]
      }
      val arr = JSONArray()
      byPkg.entries.sortedByDescending { it.value[0] + it.value[1] }.take(12).forEach { (p, v) ->
        arr.put(JSONObject().put("pkg", p).put("name", if (p == "android.system") "Android system" else labelOf(pm, p)).put("wifiMb", v[0] / 1048576).put("mobileMb", v[1] / 1048576))
      }
      JSONObject().put("apps", arr).put("days", days).put("totalWifiMb", byPkg.values.sumOf { it[0] } / 1048576).put("totalMobileMb", byPkg.values.sumOf { it[1] } / 1048576).toString()
    } catch (e: Throwable) { err("Data use could not be read.") }
  }

  /** Stores today's per-app data use so baselines can be built over time. */
  private fun recordData(c: Context, d: SQLiteDatabase) {
    if (!hasUsageAccess(c)) return
    val pm = c.packageManager
    val byPkg = HashMap<String, LongArray>()
    for ((uid, v) in bytesByUid(c, startOfToday(), System.currentTimeMillis())) {
      val a = byPkg.getOrPut(pkgOfUid(pm, uid)) { LongArray(2) }
      a[0] += v[0]; a[1] += v[1]
    }
    val day = today()
    for ((p, v) in byPkg) if (v[0] + v[1] > 1048576) d.execSQL("INSERT OR REPLACE INTO data_usage (day, pkg, wifi, mobile) VALUES (?,?,?,?)", arrayOf<Any>(day, p, v[0], v[1]))
  }

  fun hasNotificationAccess(c: Context): Boolean = enabledListeners(c).contains(c.packageName)

  fun openNotificationAccess(c: Context) {
    try {
      c.startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: Exception) {
      c.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
  }

  private val countLock = Any()

  /** Counts one notification for an app. Only the app name and the count are kept, never the content. */
  fun countNotification(c: Context, pkg: String) {
    synchronized(countLock) {
      val d = db(c)
      try {
        val day = today()
        d.execSQL("INSERT OR IGNORE INTO notif_counts (day, pkg, n) VALUES (?, ?, 0)", arrayOf<Any>(day, pkg))
        d.execSQL("UPDATE notif_counts SET n = n + 1 WHERE day = ? AND pkg = ?", arrayOf<Any>(day, pkg))
      } finally { d.close() }
    }
  }

  fun notifications(c: Context, days: Int): String {
    val d = db(c)
    try {
      val pm = c.packageManager
      val since = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date(System.currentTimeMillis() - (days.coerceIn(1, 30) - 1) * 86400000L))
      val arr = JSONArray()
      d.rawQuery("SELECT pkg, SUM(n) AS total, COUNT(DISTINCT day) AS ds FROM notif_counts WHERE day >= ? GROUP BY pkg ORDER BY total DESC LIMIT 12", arrayOf(since)).use { cur ->
        while (cur.moveToNext()) {
          val total = cur.getLong(1)
          val perDay = total.toDouble() / maxOf(1, days.coerceIn(1, 30))
          arr.put(JSONObject().put("pkg", cur.getString(0)).put("name", labelOf(pm, cur.getString(0))).put("count", total).put("perDay", perDay).put("spammy", perDay >= 25))
        }
      }
      return JSONObject().put("apps", arr).put("days", days).put("listening", hasNotificationAccess(c)).toString()
    } finally { d.close() }
  }

  // ---- DNS log (written by the local VPN) ----
  private val dnsLock = Any()

  fun logDns(d: SQLiteDatabase, host: String, pkg: String, blocked: Boolean) {
    synchronized(dnsLock) {
      val day = today()
      d.execSQL("INSERT OR IGNORE INTO dns_log (day, host, pkg, n, blocked) VALUES (?,?,?,0,0)", arrayOf<Any>(day, host, pkg))
      d.execSQL("UPDATE dns_log SET n = n + 1, blocked = blocked + ? WHERE day = ? AND host = ? AND pkg = ?", arrayOf<Any>(if (blocked) 1 else 0, day, host, pkg))
    }
  }

  fun dnsReport(c: Context, days: Int): String {
    val d = db(c)
    try {
      val pm = c.packageManager
      val since = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date(System.currentTimeMillis() - (days.coerceIn(1, 7) - 1) * 86400000L))
      val hosts = JSONArray()
      d.rawQuery("SELECT host, SUM(n) AS t, SUM(blocked) AS b, MAX(pkg) FROM dns_log WHERE day >= ? GROUP BY host ORDER BY t DESC LIMIT 15", arrayOf(since)).use { cur ->
        while (cur.moveToNext()) {
          val p = cur.getString(3) ?: ""
          hosts.put(JSONObject().put("host", cur.getString(0)).put("count", cur.getLong(1)).put("blocked", cur.getLong(2)).put("app", if (p.isEmpty()) "" else labelOf(pm, p)))
        }
      }
      val apps = JSONArray()
      d.rawQuery("SELECT pkg, COUNT(DISTINCT host) AS h, SUM(n) AS t FROM dns_log WHERE day >= ? AND pkg != '' GROUP BY pkg ORDER BY t DESC LIMIT 8", arrayOf(since)).use { cur ->
        while (cur.moveToNext()) apps.put(JSONObject().put("name", labelOf(pm, cur.getString(0))).put("hosts", cur.getInt(1)).put("lookups", cur.getLong(2)))
      }
      var total = 0L; var blocked = 0L
      d.rawQuery("SELECT COALESCE(SUM(n),0), COALESCE(SUM(blocked),0) FROM dns_log WHERE day >= ?", arrayOf(since)).use { if (it.moveToFirst()) { total = it.getLong(0); blocked = it.getLong(1) } }
      return JSONObject().put("hosts", hosts).put("apps", apps).put("lookups", total).put("blocked", blocked).put("running", GuardianVpnService.running).put("blocking", getKv(d, "vpn_block") == "1").toString()
    } finally { d.close() }
  }

  fun vpnStart(c: Context): String {
    val i = Intent(c, VpnPrepareActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    c.startActivity(i)
    return JSONObject().put("ok", true).toString()
  }

  fun vpnStop(c: Context) {
    c.startService(Intent(c, GuardianVpnService::class.java).setAction(GuardianVpnService.ACTION_STOP))
  }

  fun setBlocking(c: Context, on: Boolean) {
    val d = db(c)
    try { setKv(d, "vpn_block", if (on) "1" else "0") } finally { d.close() }
  }

  fun isBlocking(c: Context): Boolean {
    val d = db(c)
    try { return getKv(d, "vpn_block") == "1" } finally { d.close() }
  }

  // ---------------- phase 4: series for baselines, routines ----------------
  /** Raw daily numbers per app (minutes on screen, MB of data, notifications) for the baseline maths done in JS. */
  fun series(c: Context, days: Int): String {
    val d = db(c)
    try {
      val pm = c.packageManager
      val since = java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(java.util.Date(System.currentTimeMillis() - days.coerceIn(2, 30) * 86400000L))
      val out = JSONObject()
      val names = JSONObject()
      fun load(key: String, sql: String, scale: Long) {
        val m = JSONObject()
        d.rawQuery(sql, arrayOf(since)).use { cur ->
          while (cur.moveToNext()) {
            val pkg = cur.getString(1)
            val per = m.optJSONObject(pkg) ?: JSONObject().also { m.put(pkg, it) }
            per.put(cur.getString(0), cur.getLong(2) / scale)
            if (!names.has(pkg)) names.put(pkg, if (pkg == "android.system") "Android system" else labelOf(pm, pkg))
          }
        }
        out.put(key, m)
      }
      load("screenMinutes", "SELECT day, pkg, fg_ms FROM app_usage WHERE day >= ?", 60000)
      load("dataMb", "SELECT day, pkg, wifi + mobile FROM data_usage WHERE day >= ?", 1048576)
      load("notifications", "SELECT day, pkg, n FROM notif_counts WHERE day >= ?", 1)
      return out.put("names", names).put("today", today()).toString()
    } finally { d.close() }
  }

  private val ROUTINE_TYPES = setOf("battery_below", "storage_below", "memory_below", "temp_above")

  fun routines(c: Context): String {
    val d = db(c)
    try { return getKv(d, "routines") ?: "[]" } finally { d.close() }
  }

  fun setRoutine(c: Context, type: String, value: Int, on: Boolean): String {
    if (type !in ROUTINE_TYPES) return err("Unknown routine type.")
    val ok = when (type) { "battery_below" -> value in 5..50; "storage_below" -> value in 3..40; "memory_below" -> value in 100..1500; else -> value in 35..55 }
    if (!ok) return err("That value is out of range for this routine.")
    val d = db(c)
    try {
      val arr = JSONArray(getKv(d, "routines") ?: "[]")
      val next = JSONArray()
      for (i in 0 until arr.length()) if (arr.getJSONObject(i).optString("type") != type) next.put(arr.getJSONObject(i))
      if (on) next.put(JSONObject().put("type", type).put("value", value).put("last", 0))
      setKv(d, "routines", next.toString())
      return JSONObject().put("ok", true).toString()
    } finally { d.close() }
  }

  /** Checks the user's routines. Each fires at most once every 12 hours and tells the user the top apps by screen time. */
  private fun runRoutines(c: Context, d: SQLiteDatabase) {
    val arr = JSONArray(getKv(d, "routines") ?: "[]")
    if (arr.length() == 0) return
    val h = JSONObject(health(c))
    val now = System.currentTimeMillis()
    var changed = false
    for (i in 0 until arr.length()) {
      val r = arr.getJSONObject(i)
      if (now - r.optLong("last", 0) < 12 * 3600 * 1000L) continue
      val v = r.optInt("value")
      val charging = h.optBoolean("charging")
      val hit = when (r.optString("type")) {
        "battery_below" -> !charging && h.optInt("batteryPercent", 100) < v
        "storage_below" -> h.optLong("storageTotalMb", 0) > 0 && h.optLong("storageFreeMb", 0) * 100 / h.optLong("storageTotalMb", 1) < v
        "memory_below" -> h.optLong("memAvailMb", 99999) < v
        "temp_above" -> h.optDouble("batteryTempC", 0.0) > v
        else -> false
      }
      if (!hit) continue
      val what = when (r.optString("type")) {
        "battery_below" -> "Battery is at ${h.optInt("batteryPercent")}% and not charging"
        "storage_below" -> "Free storage is below $v%"
        "memory_below" -> "Free memory is down to ${h.optLong("memAvailMb")} MB"
        else -> "The battery is hot (${h.optDouble("batteryTempC")}°C)"
      }
      var tail = ""
      if (hasUsageAccess(c)) {
        val top = usageToday(c, 1).filterKeys { it != c.packageName }.entries.sortedByDescending { it.value }.take(3)
        if (top.isNotEmpty()) tail = " Top apps today: " + top.joinToString(", ") { "${labelOf(c.packageManager, it.key)} ${it.value / 60000} min" } + "."
      }
      alert(c, 7800 + i, "Diablo routine", "$what.$tail")
      r.put("last", now)
      changed = true
    }
    if (changed) setKv(d, "routines", arr.toString())
  }
}

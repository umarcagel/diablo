package expo.modules.diabloalarm

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.camera2.CameraManager
import android.media.AudioManager
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** Phone settings, phone status and file helpers. Every function returns plain values or a JSON string; errors come back as {"error": "..."}. */
object PhoneControl {
  private fun err(msg: String) = JSONObject().put("error", msg).toString()

  // ---------- status ----------
  fun status(c: Context): String {
    val o = JSONObject()
    val b = c.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    if (b != null) {
      val level = b.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
      val scale = b.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
      if (level >= 0 && scale > 0) o.put("batteryPercent", level * 100 / scale)
      val st = b.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
      o.put("charging", st == BatteryManager.BATTERY_STATUS_CHARGING || st == BatteryManager.BATTERY_STATUS_FULL)
    }
    try {
      val s = StatFs(Environment.getExternalStorageDirectory().path)
      o.put("storageFreeBytes", s.availableBytes)
      o.put("storageTotalBytes", s.totalBytes)
    } catch (e: Exception) {}
    try {
      val w = c.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      o.put("wifiOn", w.isWifiEnabled)
    } catch (e: Exception) {}
    try {
      val a = c.getSystemService(Context.AUDIO_SERVICE) as AudioManager
      fun pct(stream: Int): Int {
        val max = a.getStreamMaxVolume(stream)
        return if (max > 0) a.getStreamVolume(stream) * 100 / max else 0
      }
      o.put("mediaVolumePercent", pct(AudioManager.STREAM_MUSIC))
      o.put("ringVolumePercent", pct(AudioManager.STREAM_RING))
      o.put("alarmVolumePercent", pct(AudioManager.STREAM_ALARM))
    } catch (e: Exception) {}
    try {
      val v = Settings.System.getInt(c.contentResolver, Settings.System.SCREEN_BRIGHTNESS)
      o.put("brightnessPercent", v * 100 / 255)
      o.put("screenTimeoutSeconds", Settings.System.getInt(c.contentResolver, Settings.System.SCREEN_OFF_TIMEOUT) / 1000)
    } catch (e: Exception) {}
    try {
      val n = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      o.put("doNotDisturbOn", n.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL)
    } catch (e: Exception) {}
    return o.toString()
  }

  // ---------- settings ----------
  fun canWriteSettings(c: Context) = Settings.System.canWrite(c)

  /** Tries each intent in turn and ends on the app's own info page, so the user is never left with nothing. */
  private fun launchFirst(c: Context, intents: List<Intent>) {
    for (i in intents) {
      try {
        c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return
      } catch (e: Exception) {
        // try the next one
      }
    }
    c.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  fun openWriteSettings(c: Context) {
    launchFirst(c, listOf(Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:" + c.packageName)), Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS)))
  }

  fun hasDndAccess(c: Context): Boolean = (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).isNotificationPolicyAccessGranted

  fun openDndAccess(c: Context) {
    launchFirst(c, listOf(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)))
  }

  fun setBrightness(c: Context, percent: Int): String {
    if (!Settings.System.canWrite(c)) return err("needs_write_settings")
    val p = percent.coerceIn(1, 100)
    Settings.System.putInt(c.contentResolver, Settings.System.SCREEN_BRIGHTNESS_MODE, Settings.System.SCREEN_BRIGHTNESS_MODE_MANUAL)
    Settings.System.putInt(c.contentResolver, Settings.System.SCREEN_BRIGHTNESS, p * 255 / 100)
    return JSONObject().put("ok", true).toString()
  }

  fun setScreenTimeout(c: Context, seconds: Int): String {
    if (!Settings.System.canWrite(c)) return err("needs_write_settings")
    Settings.System.putInt(c.contentResolver, Settings.System.SCREEN_OFF_TIMEOUT, seconds.coerceIn(15, 1800) * 1000)
    return JSONObject().put("ok", true).toString()
  }

  fun setVolume(c: Context, kind: String, percent: Int): String {
    val a = c.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    val stream = when (kind) {
      "ring" -> AudioManager.STREAM_RING
      "alarm" -> AudioManager.STREAM_ALARM
      else -> AudioManager.STREAM_MUSIC
    }
    if (stream == AudioManager.STREAM_RING) {
      val n = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (!n.isNotificationPolicyAccessGranted) return err("needs_dnd_access")
    }
    val max = a.getStreamMaxVolume(stream)
    a.setStreamVolume(stream, (percent.coerceIn(0, 100) * max + 50) / 100, 0)
    return JSONObject().put("ok", true).toString()
  }

  fun setDnd(c: Context, on: Boolean): String {
    val n = c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (!n.isNotificationPolicyAccessGranted) return err("needs_dnd_access")
    n.setInterruptionFilter(if (on) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL)
    return JSONObject().put("ok", true).toString()
  }

  fun setFlashlight(c: Context, on: Boolean): String {
    return try {
      val m = c.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val id = m.cameraIdList.firstOrNull { id ->
        val ch = m.getCameraCharacteristics(id)
        ch.get(android.hardware.camera2.CameraCharacteristics.FLASH_INFO_AVAILABLE) == true
      } ?: return err("This phone has no flashlight.")
      m.setTorchMode(id, on)
      JSONObject().put("ok", true).toString()
    } catch (e: Exception) {
      err("The flashlight could not be changed.")
    }
  }

  fun openScreen(c: Context, name: String): Boolean {
    val action = when (name) {
      "wifi" -> Settings.ACTION_WIFI_SETTINGS
      "bluetooth" -> Settings.ACTION_BLUETOOTH_SETTINGS
      "airplane" -> Settings.ACTION_AIRPLANE_MODE_SETTINGS
      "display" -> Settings.ACTION_DISPLAY_SETTINGS
      "sound" -> Settings.ACTION_SOUND_SETTINGS
      "battery" -> Intent.ACTION_POWER_USAGE_SUMMARY
      "storage" -> Settings.ACTION_INTERNAL_STORAGE_SETTINGS
      "apps" -> Settings.ACTION_APPLICATION_SETTINGS
      "location" -> Settings.ACTION_LOCATION_SOURCE_SETTINGS
      "accessibility" -> Settings.ACTION_ACCESSIBILITY_SETTINGS
      "mobile_data" -> Settings.ACTION_DATA_ROAMING_SETTINGS
      "notifications" -> Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS
      "date" -> Settings.ACTION_DATE_SETTINGS
      "language" -> Settings.ACTION_LOCALE_SETTINGS
      else -> Settings.ACTION_SETTINGS
    }
    return try {
      c.startActivity(Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      true
    } catch (e: Exception) {
      try {
        c.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
      } catch (e2: Exception) {
        false
      }
    }
  }

  // ---------- files ----------
  internal val root: File get() = Environment.getExternalStorageDirectory()
  private val recycle: File get() = File(root, "Diablo recycle")

  fun hasAllFiles(): Boolean = if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager() else true

  fun openAllFilesSettings(c: Context) {
    if (Build.VERSION.SDK_INT >= 30) {
      launchFirst(c, listOf(
        Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:" + c.packageName)),
        Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
      ))
    } else {
      launchFirst(c, emptyList())
    }
  }

  /** Resolves a user path inside shared storage. Other apps' private folders and Diablo's own recycle folder are off limits unless allowed. */
  internal fun safe(path: String, allowRecycle: Boolean = false): File? {
    val raw = path.trim()
    for ((name, dir) in volumes) {
      if (raw == name || raw.startsWith("$name/")) {
        val vf = File(dir, raw.removePrefix(name).trimStart('/'))
        val vc = try { vf.canonicalFile } catch (e: Exception) { return null }
        val dc = try { dir.canonicalFile } catch (e: Exception) { return null }
        if (vc.path != dc.path && !vc.path.startsWith(dc.path + "/")) return null
        return vc
      }
    }
    val first = raw.trimStart('/').substringBefore('/')
    if (!raw.startsWith("/") && first in seenVolumeNames && !File(root, first).exists()) return null
    val f = if (raw.startsWith("/")) File(raw) else File(root, raw)
    val canon = try { f.canonicalFile } catch (e: Exception) { return null }
    val rootCanon = root.canonicalFile
    val p = canon.path
    if (p != rootCanon.path && !p.startsWith(rootCanon.path + "/")) return null
    val rel = p.removePrefix(rootCanon.path).trimStart('/')
    // Android 11+ keeps other apps' private data in Android/data and Android/obb locked even for file managers.
    if (rel == "Android/data" || rel.startsWith("Android/data/") || rel == "Android/obb" || rel.startsWith("Android/obb/")) return null
    if (!allowRecycle && (rel == "Diablo recycle" || rel.startsWith("Diablo recycle/"))) return null
    return canon
  }

  private fun kindOf(name: String): String {
    val e = name.substringAfterLast('.', "").lowercase()
    return when (e) {
      "jpg", "jpeg", "png", "gif", "webp", "heic", "bmp" -> "image"
      "mp4", "mkv", "3gp", "mov", "avi", "webm" -> "video"
      "mp3", "m4a", "wav", "ogg", "aac", "flac", "opus" -> "audio"
      "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "odt", "csv", "rtf" -> "document"
      "zip", "rar", "7z", "tar", "gz" -> "archive"
      "apk" -> "apk"
      else -> "other"
    }
  }

  private fun entry(f: File): JSONObject = JSONObject()
    .put("path", relOf(f))
    .put("name", f.name)
    .put("dir", f.isDirectory)
    .put("size", if (f.isDirectory) 0 else f.length())
    .put("modified", f.lastModified())

  private fun needAccess(): String? = if (hasAllFiles()) null else err("needs_all_files")

  fun list(path: String, limit: Int): String {
    needAccess()?.let { return it }
    val d = safe(if (path.isBlank()) "." else path) ?: return err("That folder is not available to Diablo AI.")
    if (!d.isDirectory) return err("That is not a folder.")
    val items = (d.listFiles() ?: emptyArray()).filter { !it.name.startsWith(".") }.sortedWith(compareBy({ !it.isDirectory }, { it.name.lowercase() })).take(limit.coerceIn(1, 200))
    val arr = JSONArray()
    if (path.isBlank()) for ((name, dir) in volumes) arr.put(JSONObject().put("path", name).put("name", name).put("dir", true).put("size", 0).put("modified", dir.lastModified()))
    items.forEach { arr.put(entry(it)) }
    return JSONObject().put("items", arr).toString()
  }

  /** Walks shared storage (skipping Android/, hidden folders and the recycle folder) and collects matches. */
  fun search(query: String, kind: String, minBytes: Long, sinceDays: Int, folder: String, limit: Int): String {
    needAccess()?.let { return it }
    val start = safe(if (folder.isBlank()) "." else folder) ?: return err("That folder is not available to Diablo AI.")
    val q = query.trim().lowercase()
    val since = if (sinceDays > 0) System.currentTimeMillis() - sinceDays * 86400000L else 0L
    val hits = ArrayList<File>()
    var visited = 0
    val stack = ArrayDeque<File>()
    stack.add(start)
    while (stack.isNotEmpty() && visited < 200000) {
      val d = stack.removeLast()
      val kids = d.listFiles() ?: continue
      for (f in kids) {
        visited++
        if (f.name.startsWith(".")) continue
        if (f.isDirectory) {
          val rel = relOf(f)
          if (rel == "Android/data" || rel == "Android/obb" || rel == "Diablo recycle") continue
          stack.add(f)
          continue
        }
        if (q.isNotEmpty() && !f.name.lowercase().contains(q)) continue
        if (kind.isNotEmpty() && kind != "any" && kindOf(f.name) != kind) continue
        if (minBytes > 0 && f.length() < minBytes) continue
        if (since > 0 && f.lastModified() < since) continue
        hits.add(f)
      }
    }
    val sorted = if (minBytes > 0) hits.sortedByDescending { it.length() } else hits.sortedByDescending { it.lastModified() }
    val arr = JSONArray()
    sorted.take(limit.coerceIn(1, 100000)).forEach { arr.put(entry(it)) }
    return JSONObject().put("items", arr).put("totalMatches", hits.size).toString()
  }

  fun duplicates(limit: Int): String {
    needAccess()?.let { return it }
    val bySize = HashMap<Long, MutableList<File>>()
    val stack = ArrayDeque<File>()
    stack.add(root)
    var visited = 0
    while (stack.isNotEmpty() && visited < 200000) {
      val d = stack.removeLast()
      for (f in d.listFiles() ?: continue) {
        visited++
        if (f.name.startsWith(".")) continue
        if (f.isDirectory) {
          val rel = relOf(f)
          if (rel == "Android/data" || rel == "Android/obb" || rel == "Diablo recycle") continue
          stack.add(f)
        } else if (f.length() > 100 * 1024) {
          bySize.getOrPut(f.length()) { ArrayList() }.add(f)
        }
      }
    }
    val groups = JSONArray()
    var found = 0
    for ((size, files) in bySize.entries.sortedByDescending { it.key }) {
      if (files.size < 2) continue
      val byHash = HashMap<String, MutableList<File>>()
      for (f in files) {
        val h = try { quickHash(f) } catch (e: Exception) { continue }
        byHash.getOrPut(h) { ArrayList() }.add(f)
      }
      for (g in byHash.values) {
        if (g.size < 2) continue
        val ga = JSONArray()
        g.forEach { ga.put(entry(it)) }
        groups.put(JSONObject().put("size", size).put("files", ga))
        found++
        if (found >= limit.coerceIn(1, 100)) return JSONObject().put("groups", groups).toString()
      }
    }
    return JSONObject().put("groups", groups).toString()
  }

  private fun quickHash(f: File): String {
    val md = MessageDigest.getInstance("SHA-256")
    FileInputStream(f).use { s ->
      val buf = ByteArray(65536)
      var total = 0L
      while (total < 4L * 1024 * 1024) {
        val n = s.read(buf)
        if (n <= 0) break
        md.update(buf, 0, n)
        total += n
      }
    }
    return md.digest().joinToString("") { "%02x".format(it) }
  }

  internal fun uniqueTarget(dir: File, name: String): File {
    var t = File(dir, name)
    if (!t.exists()) return t
    val base = name.substringBeforeLast('.', name)
    val ext = if (name.contains('.')) "." + name.substringAfterLast('.') else ""
    var i = 1
    while (t.exists()) {
      t = File(dir, "$base ($i)$ext")
      i++
    }
    return t
  }

  fun move(from: String, toFolder: String): String {
    needAccess()?.let { return it }
    val src = safe(from) ?: return err("That file is not available to Diablo AI.")
    val dest = safe(toFolder) ?: return err("That destination is not available to Diablo AI.")
    if (!src.exists()) return err("That file does not exist.")
    if (!dest.exists()) dest.mkdirs()
    if (!dest.isDirectory) return err("The destination is not a folder.")
    val target = uniqueTarget(dest, src.name)
    if (!src.renameTo(target)) {
      if (src.isFile) {
        src.copyTo(target)
        src.delete()
      } else return err("The folder could not be moved.")
    }
    return JSONObject().put("ok", true).put("path", relOf(target)).toString()
  }


  /** Removable storage (SD card, USB drive) shows up as a top-level folder with its own name, such as "SD card". */
  @Volatile private var volumes: Map<String, File> = emptyMap()

  internal fun volumeDirs(): Map<String, File> = volumes

  // Names of memory cards seen since the app started. A card pulled out must not turn "SD card/..." into a new folder on the phone.
  private val seenVolumeNames = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()

  fun refreshVolumes(c: Context) {
    if (Build.VERSION.SDK_INT < 30) return
    try {
      val sm = c.getSystemService(Context.STORAGE_SERVICE) as android.os.storage.StorageManager
      val out = LinkedHashMap<String, File>()
      for (v in sm.storageVolumes) {
        if (v.isPrimary || !v.isRemovable || v.state != Environment.MEDIA_MOUNTED) continue
        val dir = v.directory ?: continue
        var label = (v.getDescription(c) ?: "").replace("/", " ").trim().ifEmpty { "SD card" }
        var k = 2
        while (out.containsKey(label)) label = "$label ${k++}"
        out[label] = dir
      }
      volumes = out
      seenVolumeNames.addAll(out.keys)
    } catch (e: Exception) {
      volumes = emptyMap()
    }
  }

  fun volumesJson(c: Context): String {
    refreshVolumes(c)
    val arr = JSONArray()
    for ((name, dir) in volumes) {
      val st = try { StatFs(dir.path) } catch (e: Exception) { null }
      arr.put(JSONObject().put("name", name).put("free", st?.availableBytes ?: 0L).put("total", st?.totalBytes ?: 0L))
    }
    return JSONObject().put("volumes", arr).toString()
  }

  internal fun relOf(f: File): String {
    val p = f.path
    for ((name, dir) in volumes) {
      if (p == dir.path) return name
      if (p.startsWith(dir.path + "/")) return name + "/" + p.removePrefix(dir.path + "/")
    }
    return p.removePrefix(root.path).trimStart('/')
  }

  /** Full folder listing for the Files screen (no 200-item cap). */
  fun browse(path: String, showHidden: Boolean): String {
    needAccess()?.let { return it }
    val d = safe(if (path.isBlank()) "." else path) ?: return err("That folder is not available to Diablo AI.")
    if (!d.isDirectory) return err("That is not a folder.")
    val kids = d.listFiles() ?: return err("That folder cannot be read.")
    val arr = JSONArray()
    if (path.isBlank()) {
      for ((name, dir) in volumes) {
        arr.put(JSONObject().put("path", name).put("name", name).put("dir", true).put("size", 0).put("modified", dir.lastModified()).put("count", dir.list()?.size ?: 0))
      }
    }
    for (f in kids) {
      if (!showHidden && f.name.startsWith(".")) continue
      val rel = relOf(f)
      if (rel == "Android/data" || rel == "Android/obb" || rel == "Diablo recycle") continue
      val o = entry(f)
      if (f.isDirectory) o.put("count", f.list()?.size ?: 0)
      arr.put(o)
    }
    return JSONObject().put("path", relOf(d)).put("items", arr).toString()
  }

  fun makeFolder(parent: String, name: String): String {
    needAccess()?.let { return it }
    val p = safe(if (parent.isBlank()) "." else parent) ?: return err("That folder is not available to Diablo AI.")
    val n = name.trim()
    if (n.isEmpty() || n.contains('/') || n.startsWith(".")) return err("That name is not allowed.")
    val t = File(p, n)
    if (t.exists()) return err("That name already exists.")
    if (!t.mkdirs()) return err("The folder could not be created.")
    return JSONObject().put("ok", true).put("path", relOf(t)).toString()
  }

  private fun inside(parent: File, child: File): Boolean {
    val p = parent.canonicalPath
    val c = child.canonicalPath
    return c == p || c.startsWith("$p/")
  }

  /** Copies or moves one file or folder. Never overwrites: a clash gets a "(1)" name. Returns the new relative path or null with a message. */
  private fun transferTo(src: File, dest: File, copy: Boolean): Pair<String?, String?> {
    if (!src.exists()) return Pair(null, "That file does not exist.")
    if (src.isDirectory && inside(src, dest)) return Pair(null, "A folder cannot go inside itself.")
    if (!copy && src.parentFile?.canonicalPath == dest.canonicalPath) return Pair(null, "It is already in that folder.")
    val target = uniqueTarget(dest, src.name)
    try {
      if (copy) {
        if (!src.copyRecursively(target, false)) return Pair(null, "It could not be copied.")
      } else if (!src.renameTo(target)) {
        if (!src.copyRecursively(target, false)) return Pair(null, "It could not be moved.")
        if (!src.deleteRecursively()) return Pair(relOf(target), "Copied, but the original could not be removed.")
      }
    } catch (e: Exception) {
      return Pair(null, "It could not be " + (if (copy) "copied." else "moved."))
    }
    return Pair(relOf(target), null)
  }

  /** Copy or move many paths (newline separated JSON array) into one folder. Instant, no overwrite. */
  fun transferMany(pathsJson: String, toFolder: String, copy: Boolean): String {
    needAccess()?.let { return it }
    val dest = safe(toFolder) ?: return err("That destination is not available to Diablo AI.")
    if (!dest.exists()) dest.mkdirs()
    if (!dest.isDirectory) return err("The destination is not a folder.")
    val list = try { JSONArray(pathsJson) } catch (e: Exception) { return err("The list of files was not understood.") }
    val done = JSONArray()
    val failed = JSONArray()
    for (i in 0 until list.length()) {
      val raw = list.optString(i)
      val src = safe(raw)
      if (src == null) { failed.put(JSONObject().put("path", raw).put("why", "Not available to Diablo AI.")); continue }
      val from = relOf(src)
      val (to, why) = transferTo(src, dest, copy)
      if (to != null) done.put(JSONArray().put(from).put(to))
      if (why != null) failed.put(JSONObject().put("path", from).put("why", why))
    }
    return JSONObject().put("ok", true).put("done", done).put("failed", failed).toString()
  }

  /** Copy or move every file that matches a search (any number) into one folder. */
  fun transferMatching(folder: String, query: String, kind: String, minBytes: Long, sinceDays: Int, toFolder: String, copy: Boolean): String {
    needAccess()?.let { return it }
    val start = safe(if (folder.isBlank()) "." else folder) ?: return err("That folder is not available to Diablo AI.")
    val dest = safe(toFolder) ?: return err("That destination is not available to Diablo AI.")
    if (!dest.exists()) dest.mkdirs()
    if (!dest.isDirectory) return err("The destination is not a folder.")
    val q = query.trim().lowercase()
    val since = if (sinceDays > 0) System.currentTimeMillis() - sinceDays * 86400000L else 0L
    val destCanon = dest.canonicalPath
    val hits = ArrayList<File>()
    val stack = ArrayDeque<File>()
    stack.add(start)
    var visited = 0
    while (stack.isNotEmpty() && visited < 400000) {
      val d = stack.removeLast()
      for (f in d.listFiles() ?: continue) {
        visited++
        if (f.name.startsWith(".")) continue
        if (f.isDirectory) {
          val rel = relOf(f)
          if (rel == "Android/data" || rel == "Android/obb" || rel == "Diablo recycle") continue
          if (f.canonicalPath == destCanon) continue
          stack.add(f)
          continue
        }
        if (q.isNotEmpty() && !f.name.lowercase().contains(q)) continue
        if (kind.isNotEmpty() && kind != "any" && kindOf(f.name) != kind) continue
        if (minBytes > 0 && f.length() < minBytes) continue
        if (since > 0 && f.lastModified() < since) continue
        hits.add(f)
      }
    }
    val done = JSONArray()
    var failed = 0
    for (f in hits) {
      val from = relOf(f)
      val (to, why) = transferTo(f, dest, copy)
      if (to != null) done.put(JSONArray().put(from).put(to))
      if (why != null && to == null) failed++
    }
    return JSONObject().put("ok", true).put("matched", hits.size).put("done", done).put("failedCount", failed).toString()
  }


  private val editableExts = setOf("txt", "md", "log", "csv", "json", "xml", "html", "htm", "ini", "conf", "yaml", "yml", "vcf", "ics")
  private fun isEditable(f: File): Boolean = f.extension.lowercase() in editableExts

  /** Total size and number of files inside a folder (or one file). Stops after 25 seconds and says so. */
  fun folderSize(path: String): String {
    needAccess()?.let { return it }
    val start = safe(if (path.isBlank()) "." else path) ?: return err("That folder is not available to Diablo AI.")
    val deadline = System.currentTimeMillis() + 25000
    var bytes = 0L
    var files = 0L
    var partial = false
    val stack = ArrayDeque<File>()
    stack.add(start)
    while (stack.isNotEmpty()) {
      if (System.currentTimeMillis() > deadline) { partial = true; break }
      val d = stack.removeLast()
      if (d.isFile) { bytes += d.length(); files++; continue }
      for (f in d.listFiles() ?: continue) {
        val rel = relOf(f)
        if (rel == "Android/data" || rel == "Android/obb" || rel == "Diablo recycle") continue
        if (f.isDirectory) stack.add(f) else { bytes += f.length(); files++ }
      }
    }
    return JSONObject().put("ok", true).put("bytes", bytes).put("files", files).put("partial", partial).toString()
  }

  /** Extracts a .zip next to itself into a new folder named after it. Never overwrites, refuses unsafe paths. */
  fun unzip(path: String): String {
    needAccess()?.let { return it }
    val src = safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!src.isFile || !src.name.lowercase().endsWith(".zip")) return err("Only .zip files can be opened here. RAR and 7z are not supported yet.")
    val parent = src.parentFile ?: root
    val out = uniqueTarget(parent, src.name.substring(0, src.name.length - 4))
    val outCanon = out.canonicalPath
    var count = 0
    var bytes = 0L
    try {
      java.util.zip.ZipInputStream(FileInputStream(src).buffered()).use { z ->
        out.mkdirs()
        while (true) {
          val e = z.nextEntry ?: break
          val target = File(out, e.name)
          // A zip can contain names like ../../x. Anything that would land outside the new folder is skipped.
          if (!target.canonicalPath.startsWith("$outCanon/") && target.canonicalPath != outCanon) { z.closeEntry(); continue }
          if (e.isDirectory) { target.mkdirs(); z.closeEntry(); continue }
          target.parentFile?.mkdirs()
          FileOutputStream(target).use { o -> bytes += z.copyTo(o) }
          count++
          if (count > 200000) break
        }
      }
    } catch (e: Exception) {
      return err("That zip could not be opened. It may be damaged or protected with a password.")
    }
    return JSONObject().put("ok", true).put("path", relOf(out)).put("files", count).put("bytes", bytes).toString()
  }

  /** Puts several files and folders into one new .zip next to the first one. */
  fun zipMany(pathsJson: String, name: String): String {
    needAccess()?.let { return it }
    val list = try { JSONArray(pathsJson) } catch (e: Exception) { return err("The list of files was not understood.") }
    val srcs = ArrayList<File>()
    for (i in 0 until list.length()) { val f = safe(list.optString(i)) ?: continue; if (f.exists()) srcs.add(f) }
    if (srcs.isEmpty()) return err("There is nothing to zip.")
    val base = name.trim().ifEmpty { if (srcs.size == 1) srcs[0].name else "Archive" }.removeSuffix(".zip").replace("/", "_")
    val out = uniqueTarget(srcs[0].parentFile ?: root, "$base.zip")
    var count = 0
    val used = HashSet<String>()
    // Two items can share a name (a.jpg from two folders); the second one gets " (2)" so the zip never fails or loses a file.
    fun entryName(n: String): String {
      if (used.add(n)) return n
      val dot = n.lastIndexOf('.').let { if (it > n.lastIndexOf('/')) it else -1 }
      var i = 2
      while (true) {
        val c = if (dot > 0) n.substring(0, dot) + " ($i)" + n.substring(dot) else "$n ($i)"
        if (used.add(c)) return c
        i++
      }
    }
    try {
      ZipOutputStream(FileOutputStream(out)).use { z ->
        fun add(f: File, prefix: String) {
          if (f.isDirectory) {
            for (k in f.listFiles() ?: emptyArray()) add(k, prefix + f.name + "/")
          } else {
            z.putNextEntry(ZipEntry(entryName(prefix + f.name)))
            FileInputStream(f).use { it.copyTo(z) }
            z.closeEntry()
            count++
          }
        }
        for (f in srcs) if (f.canonicalPath != out.canonicalPath) add(f, "")
      }
    } catch (e: Exception) {
      try { out.delete() } catch (x: Exception) { }
      return err("The zip could not be made. There may not be enough space.")
    }
    return JSONObject().put("ok", true).put("path", relOf(out)).put("files", count).toString()
  }

  fun readText(path: String): String {
    needAccess()?.let { return it }
    val f = safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!f.isFile || !isEditable(f)) return err("Only text files can be edited here.")
    if (f.length() > 1024 * 1024) return err("That file is too big to edit here (over 1 MB).")
    return try { JSONObject().put("ok", true).put("text", f.readText()).toString() } catch (e: Exception) { err("That file could not be read.") }
  }

  fun saveText(path: String, text: String): String {
    needAccess()?.let { return it }
    val f = safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!f.isFile || !isEditable(f)) return err("Only text files can be edited here.")
    return try { f.writeText(text); JSONObject().put("ok", true).toString() } catch (e: Exception) { err("That file could not be saved.") }
  }

  /** A new text file. Never overwrites: a clash gets a (1) name. */
  fun createText(folder: String, name: String, text: String): String {
    needAccess()?.let { return it }
    val d = safe(if (folder.isBlank()) "." else folder) ?: return err("That folder is not available to Diablo AI.")
    if (!d.isDirectory) return err("That is not a folder.")
    var n = name.trim()
    if (n.isEmpty() || n.contains('/') || n.startsWith(".")) return err("That name is not allowed.")
    if (!n.contains('.')) n += ".txt"
    if (File(n).extension.lowercase() !in editableExts) return err("Use a text name such as notes.txt or list.md.")
    val t = uniqueTarget(d, n)
    return try { t.writeText(text); JSONObject().put("ok", true).put("path", relOf(t)).toString() } catch (e: Exception) { err("The file could not be created.") }
  }


  // ---- APK files ----

  fun canInstallApks(c: Context): Boolean = Build.VERSION.SDK_INT < 26 || c.packageManager.canRequestPackageInstalls()

  fun openInstallSettings(c: Context) {
    launchFirst(c, listOf(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + c.packageName))))
  }

  /** Name, package and version of each APK file, and whether (and which version) is already installed. */
  fun apkInfo(c: Context, pathsJson: String): String {
    needAccess()?.let { return it }
    val list = try { JSONArray(pathsJson) } catch (e: Exception) { return err("The list of files was not understood.") }
    val pm = c.packageManager
    val out = JSONArray()
    for (i in 0 until minOf(list.length(), 300)) {
      val f = safe(list.optString(i)) ?: continue
      if (!f.isFile) continue
      val o = JSONObject().put("path", relOf(f))
      try {
        val info = if (Build.VERSION.SDK_INT >= 33) pm.getPackageArchiveInfo(f.path, android.content.pm.PackageManager.PackageInfoFlags.of(0)) else @Suppress("DEPRECATION") pm.getPackageArchiveInfo(f.path, 0)
        if (info != null) {
          val ai = info.applicationInfo
          if (ai != null) { ai.sourceDir = f.path; ai.publicSourceDir = f.path }
          o.put("package", info.packageName).put("version", info.versionName ?: "")
          o.put("code", if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong())
          o.put("label", ai?.let { pm.getApplicationLabel(it).toString() } ?: info.packageName)
          try {
            val inst = if (Build.VERSION.SDK_INT >= 33) pm.getPackageInfo(info.packageName, android.content.pm.PackageManager.PackageInfoFlags.of(0)) else @Suppress("DEPRECATION") pm.getPackageInfo(info.packageName, 0)
            o.put("installedVersion", inst.versionName ?: "")
            o.put("installedCode", if (Build.VERSION.SDK_INT >= 28) inst.longVersionCode else @Suppress("DEPRECATION") inst.versionCode.toLong())
          } catch (e: Exception) {
            // not installed
          }
        } else o.put("broken", true)
      } catch (e: Exception) {
        o.put("broken", true)
      }
      out.put(o)
    }
    return JSONObject().put("ok", true).put("items", out).toString()
  }

  // ---- junk ----

  /** Empty folders, thumbnail caches, temp files and empty files in shared storage. Only looks; deleting asks in the app. */
  fun junkScan(): String {
    needAccess()?.let { return it }
    val empty = JSONArray()
    val thumbs = JSONArray()
    val temp = JSONArray()
    val zero = JSONArray()
    val deadline = System.currentTimeMillis() + 25000
    var thumbBytes = 0L
    var tempBytes = 0L
    val stack = ArrayDeque<File>()
    stack.add(root)
    var visited = 0
    while (stack.isNotEmpty() && visited < 300000 && System.currentTimeMillis() < deadline) {
      val d = stack.removeLast()
      val kids = d.listFiles() ?: continue
      if (kids.isEmpty() && d != root && empty.length() < 500) empty.put(entry(d))
      for (f in kids) {
        visited++
        val rel = relOf(f)
        if (rel == "Android/data" || rel == "Android/obb" || rel == "Diablo recycle") continue
        if (f.isDirectory) {
          if (f.name == ".thumbnails" || f.name == "LOST.DIR") {
            var sz = 0L
            f.walkTopDown().forEach { if (it.isFile) sz += it.length() }
            thumbBytes += sz
            if (thumbs.length() < 200) thumbs.put(entry(f).put("size", sz))
            continue
          }
          stack.add(f)
          continue
        }
        val n = f.name.lowercase()
        if (n.endsWith(".tmp") || n.endsWith(".temp") || n.endsWith(".crdownload") || n.endsWith(".part")) {
          tempBytes += f.length()
          if (temp.length() < 500) temp.put(entry(f))
        } else if (f.length() == 0L && !f.name.startsWith(".") && zero.length() < 500) {
          zero.put(entry(f))
        }
      }
    }
    return JSONObject().put("ok", true).put("empty", empty).put("thumbs", thumbs).put("temp", temp).put("zero", zero).put("thumbBytes", thumbBytes).put("tempBytes", tempBytes).toString()
  }

  fun rename(path: String, newName: String): String {
    needAccess()?.let { return it }
    val src = safe(path) ?: return err("That file is not available to Diablo AI.")
    val name = newName.trim()
    if (name.isEmpty() || name.contains('/') || name.startsWith(".")) return err("That name is not allowed.")
    val target = File(src.parentFile, name)
    if (target.exists()) return err("A file with that name already exists.")
    if (!src.renameTo(target)) return err("The file could not be renamed.")
    return JSONObject().put("ok", true).put("path", relOf(target)).toString()
  }

  /** "Deleting" moves into the Diablo recycle folder, stamped with the date, so it can be restored for 30 days. */
  fun trash(path: String): String {
    needAccess()?.let { return it }
    val src = safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!src.exists()) return err("That file does not exist.")
    recycle.mkdirs()
    val stamp = java.text.SimpleDateFormat("yyyyMMdd-HHmmss", java.util.Locale.US).format(java.util.Date())
    val target = uniqueTarget(recycle, "${stamp}_${src.name}")
    val origin = relOf(src)
    try {
      if (!src.renameTo(target)) {
        if (src.isFile) {
          src.copyTo(target)
          if (!src.delete()) { target.delete(); return err("The file could not be moved to the recycle folder.") }
        } else return err("That folder is on another storage and cannot be moved to the recycle folder. Delete it from the same storage, or move it first.")
      }
    } catch (e: Exception) {
      try { target.delete() } catch (x: Exception) { }
      return err("The file could not be moved to the recycle folder. There may not be enough space.")
    }
    // The 30 days count from now, not from when the file was last changed, and where it came from is remembered so it can be put back.
    try { target.setLastModified(System.currentTimeMillis()) } catch (e: Exception) { }
    try {
      File(recycle, ".origins").mkdirs()
      File(File(recycle, ".origins"), target.name + ".txt").writeText(origin)
    } catch (e: Exception) {
      // the file is safe in the recycle folder; it just cannot be put back automatically
    }
    return JSONObject().put("ok", true).put("recycled", target.name).toString()
  }

  fun listRecycle(): String {
    needAccess()?.let { return it }
    val arr = JSONArray()
    (recycle.listFiles() ?: emptyArray()).filter { !it.name.startsWith(".") }.sortedByDescending { recycledAt(it) }.take(500).forEach {
      val o = File(File(recycle, ".origins"), it.name + ".txt")
      val origin = try { if (o.exists()) o.readText().trim() else "" } catch (e: Exception) { "" }
      arr.put(JSONObject().put("name", it.name).put("size", if (it.isDirectory) 0 else it.length()).put("modified", recycledAt(it)).put("origin", origin))
    }
    return JSONObject().put("items", arr).toString()
  }

  fun restore(name: String): String {
    needAccess()?.let { return it }
    val f = safe("Diablo recycle/" + name.trim().substringAfterLast('/'), true) ?: return err("Not found in the recycle folder.")
    if (!f.exists()) return err("Not found in the recycle folder.")
    val o = File(File(recycle, ".origins"), f.name + ".txt")
    val origin = if (o.exists()) o.readText().trim() else "Download/" + f.name
    val dest = safe(origin)?.parentFile ?: safe("Download") ?: return err("The original place is not available.")
    dest.mkdirs()
    val target = uniqueTarget(dest, origin.substringAfterLast('/'))
    if (!f.renameTo(target)) return err("It could not be restored.")
    o.delete()
    return JSONObject().put("ok", true).put("path", relOf(target)).toString()
  }

  /** Deletes one item from the recycle folder for good (it cannot be restored afterwards). */
  fun deleteRecycled(name: String): String {
    needAccess()?.let { return it }
    val f = safe("Diablo recycle/" + name.trim().substringAfterLast('/'), true) ?: return err("Not found in the recycle folder.")
    if (!f.exists() || f.parentFile?.canonicalPath != recycle.canonicalPath) return err("Not found in the recycle folder.")
    if (!f.deleteRecursively()) return err("It could not be deleted.")
    File(File(recycle, ".origins"), f.name + ".txt").delete()
    return JSONObject().put("ok", true).toString()
  }

  /** Empties the recycle folder for good. Returns how many items were removed. */
  fun emptyRecycle(): String {
    needAccess()?.let { return it }
    var n = 0
    var failed = 0
    (recycle.listFiles() ?: emptyArray()).filter { !it.name.startsWith(".") }.forEach {
      if (it.deleteRecursively()) n++ else failed++
    }
    File(recycle, ".origins").deleteRecursively()
    if (failed > 0 && n == 0) return err("Nothing could be deleted.")
    return JSONObject().put("ok", true).put("count", n).put("failed", failed).toString()
  }

  /** Permanently clears recycle items older than the given number of days. Called quietly when the app starts. */
  /** When something was put in the recycle folder: read from its name (yyyyMMdd-HHmmss_...), which stays true even if the file's own date is old. */
  private fun recycledAt(f: File): Long {
    val m = Regex("^(\\d{8}-\\d{6})_").find(f.name)
    if (m != null) {
      try {
        return java.text.SimpleDateFormat("yyyyMMdd-HHmmss", java.util.Locale.US).parse(m.groupValues[1])?.time ?: f.lastModified()
      } catch (e: Exception) { }
    }
    return f.lastModified()
  }

  /** How many recycle items were put there at least `days` days ago (the ones about to be cleared for good). */
  fun recycleOlderThan(days: Int): Int {
    if (!hasAllFiles()) return 0
    val cutoff = System.currentTimeMillis() - days * 86400000L
    val items = recycle.listFiles() ?: return 0
    return items.count { !it.name.startsWith(".") && recycledAt(it) < cutoff }
  }

  fun purgeRecycle(days: Int): Int {
    if (!hasAllFiles()) return 0
    val cutoff = System.currentTimeMillis() - days * 86400000L
    var n = 0
    (recycle.listFiles() ?: emptyArray()).filter { !it.name.startsWith(".") && recycledAt(it) < cutoff }.forEach {
      if (it.deleteRecursively()) {
        File(File(recycle, ".origins"), it.name + ".txt").delete()
        n++
      }
    }
    return n
  }

  fun zip(path: String): String {
    needAccess()?.let { return it }
    val src = safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!src.exists()) return err("That does not exist.")
    val out = uniqueTarget(src.parentFile ?: root, src.name + ".zip")
    try {
      ZipOutputStream(FileOutputStream(out)).use { z ->
        fun add(f: File, prefix: String) {
          if (f.isDirectory) {
            for (k in f.listFiles() ?: emptyArray()) add(k, prefix + f.name + "/")
          } else {
            z.putNextEntry(ZipEntry(prefix + f.name))
            FileInputStream(f).use { it.copyTo(z) }
            z.closeEntry()
          }
        }
        add(src, "")
      }
    } catch (e: Exception) {
      try { out.delete() } catch (x: Exception) { }
      return err("The zip could not be made. There may not be enough space.")
    }
    return JSONObject().put("ok", true).put("path", relOf(out)).toString()
  }

  internal fun mimeOf(f: File): String {
    val ext = f.extension.lowercase()
    if (ext == "apk") return "application/vnd.android.package-archive"
    return android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "*/*"
  }

  fun openFile(c: Context, path: String, share: Boolean): String {
    needAccess()?.let { return it }
    val f = safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!f.isFile) return err("That is not a file.")
    return try {
      val uri = FileProvider.getUriForFile(c, c.packageName + ".diablofiles", f)
      val i = if (share) {
        Intent.createChooser(
          Intent(Intent.ACTION_SEND).setType(mimeOf(f)).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION),
          "Share " + f.name
        )
      } else {
        Intent(Intent.ACTION_VIEW).setDataAndType(uri, mimeOf(f)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_GRANT_READ_URI_PERMISSION))
      JSONObject().put("ok", true).toString()
    } catch (e: Exception) {
      err("No app on this phone can open that kind of file.")
    }
  }

  /** Totals per file type, the biggest files, and APK leftovers, for the "free up space" report. */
  fun spaceReport(): String {
    needAccess()?.let { return it }
    val counts = HashMap<String, Long>()
    val bytes = HashMap<String, Long>()
    val big = ArrayList<File>()
    val stack = ArrayDeque<File>()
    stack.add(root)
    var visited = 0
    while (stack.isNotEmpty() && visited < 300000) {
      val d = stack.removeLast()
      for (f in d.listFiles() ?: continue) {
        visited++
        if (f.name.startsWith(".")) continue
        if (f.isDirectory) {
          val rel = relOf(f)
          if (rel == "Android/data" || rel == "Android/obb" || rel == "Diablo recycle") continue
          stack.add(f)
          continue
        }
        val k = kindOf(f.name)
        counts[k] = (counts[k] ?: 0L) + 1
        bytes[k] = (bytes[k] ?: 0L) + f.length()
        if (f.length() > 20L * 1024 * 1024) big.add(f)
      }
    }
    val cats = JSONObject()
    for (k in counts.keys) cats.put(k, JSONObject().put("count", counts[k]).put("bytes", bytes[k] ?: 0L))
    val arr = JSONArray()
    big.sortedByDescending { it.length() }.take(12).forEach { arr.put(entry(it)) }
    return JSONObject().put("categories", cats).put("largest", arr).toString()
  }

  private fun readDocx(f: File): String {
    java.util.zip.ZipFile(f).use { z ->
      val e = z.getEntry("word/document.xml") ?: return ""
      val xml = z.getInputStream(e).bufferedReader().readText()
      return xml.replace("</w:p>", "\n").replace(Regex("<[^>]+>"), " ")
    }
  }

  /** Looks inside text-like files and Word documents (not PDFs) for the words, with a short snippet around each hit. */
  fun searchContent(query: String, folder: String, limit: Int): String {
    needAccess()?.let { return it }
    val q = query.trim().lowercase()
    if (q.length < 2) return err("Give at least two letters to look for.")
    val start = safe(if (folder.isBlank()) "." else folder) ?: return err("That folder is not available to Diablo AI.")
    val exts = setOf("txt", "md", "csv", "json", "log", "html", "xml", "rtf", "vcf", "ics", "docx")
    val deadline = System.currentTimeMillis() + 25000
    val hits = JSONArray()
    var scanned = 0
    var timedOut = false
    val stack = ArrayDeque<File>()
    stack.add(start)
    outer@ while (stack.isNotEmpty()) {
      val d = stack.removeLast()
      for (f in d.listFiles() ?: continue) {
        if (System.currentTimeMillis() > deadline) {
          timedOut = true
          break@outer
        }
        if (f.name.startsWith(".")) continue
        if (f.isDirectory) {
          val rel = relOf(f)
          if (rel == "Android/data" || rel == "Android/obb" || rel == "Diablo recycle") continue
          stack.add(f)
          continue
        }
        if (f.extension.lowercase() !in exts || f.length() > 5L * 1024 * 1024) continue
        scanned++
        val text = try {
          if (f.extension.lowercase() == "docx") readDocx(f) else f.readText()
        } catch (e: Exception) {
          continue
        }
        val idx = text.lowercase().indexOf(q)
        if (idx < 0) continue
        val snippet = text.substring(maxOf(0, idx - 40), minOf(text.length, idx + q.length + 60)).replace(Regex("\\s+"), " ").trim()
        hits.put(entry(f).put("snippet", snippet))
        if (hits.length() >= limit.coerceIn(1, 30)) break@outer
      }
    }
    return JSONObject().put("items", hits).put("scanned", scanned).put("timedOut", timedOut).toString()
  }
}


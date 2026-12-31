package expo.modules.diabloalarm

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest

/** Properties, checksums and backing up the installed apps' APK files. Nothing here changes or deletes an existing file. */
object FileTools {
  private fun err(msg: String) = JSONObject().put("error", msg).toString()

  fun properties(path: String): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    val f = PhoneControl.safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!f.exists()) return err("That file does not exist.")
    val o = JSONObject()
      .put("name", f.name)
      .put("path", PhoneControl.relOf(f))
      .put("dir", f.isDirectory)
      .put("size", if (f.isDirectory) 0 else f.length())
      .put("modified", f.lastModified())
      .put("readable", f.canRead())
      .put("writable", f.canWrite())
      .put("hidden", f.name.startsWith("."))
    if (f.isDirectory) {
      o.put("items", f.list()?.size ?: 0)
      return o.toString()
    }
    val mime = PhoneControl.mimeOf(f)
    o.put("mime", if (mime == "*/*") "" else mime)
    o.put("ext", f.extension.lowercase())
    try {
      if (mime.startsWith("image/")) {
        val opts = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        android.graphics.BitmapFactory.decodeFile(f.path, opts)
        if (opts.outWidth > 0) o.put("width", opts.outWidth).put("height", opts.outHeight)
      } else if (mime.startsWith("video/") || mime.startsWith("audio/")) {
        val r = android.media.MediaMetadataRetriever()
        try {
          r.setDataSource(f.path)
          r.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?.let { o.put("durationMs", it) }
          r.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull()?.let { o.put("width", it) }
          r.extractMetadata(android.media.MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull()?.let { o.put("height", it) }
        } finally {
          try { r.release() } catch (e: Exception) { }
        }
      }
    } catch (e: Exception) {
      // extra details are optional
    }
    return o.toString()
  }

  /** SHA-256 and MD5 of a file in one pass. */
  fun checksum(path: String): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    val f = PhoneControl.safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!f.isFile) return err("Only files have a checksum.")
    return try {
      val sha = MessageDigest.getInstance("SHA-256")
      val md5 = MessageDigest.getInstance("MD5")
      f.inputStream().use { ins ->
        val buf = ByteArray(65536)
        while (true) {
          val n = ins.read(buf)
          if (n < 0) break
          sha.update(buf, 0, n)
          md5.update(buf, 0, n)
        }
      }
      fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
      JSONObject().put("ok", true).put("sha256", hex(sha.digest())).put("md5", hex(md5.digest())).put("size", f.length()).toString()
    } catch (e: Exception) {
      err("The file could not be read.")
    }
  }

  private fun pkgInfo(pm: PackageManager, pkg: String) =
    if (Build.VERSION.SDK_INT >= 33) pm.getPackageInfo(pkg, PackageManager.PackageInfoFlags.of(0)) else @Suppress("DEPRECATION") pm.getPackageInfo(pkg, 0)

  private fun apkFiles(ai: ApplicationInfo): List<File> {
    val out = ArrayList<File>()
    out.add(File(ai.sourceDir))
    ai.splitSourceDirs?.forEach { out.add(File(it)) }
    return out
  }

  /** Apps on the phone that have a launcher icon, with the size of their install files. */
  /** The app icon stored inside an .apk file, saved as a small picture so the file list can show it. */
  fun apkIcon(c: Context, path: String): String {
    val f = PhoneControl.safe(path) ?: return JSONObject().put("error", "That file is not available.").toString()
    if (!f.isFile || !f.name.endsWith(".apk", ignoreCase = true)) return JSONObject().put("error", "Not an app file.").toString()
    return try {
      val dir = File(c.cacheDir, "apkicons").apply { mkdirs() }
      val key = Integer.toHexString((f.path + f.length() + f.lastModified()).hashCode())
      val out = File(dir, "$key.png")
      if (!out.exists() || out.length() == 0L) {
        val pm = c.packageManager
        val info = pm.getPackageArchiveInfo(f.path, 0) ?: return JSONObject().put("error", "Unreadable app file.").toString()
        val ai = info.applicationInfo ?: return JSONObject().put("error", "No icon.").toString()
        ai.sourceDir = f.path
        ai.publicSourceDir = f.path
        val d = ai.loadIcon(pm)
        val bmp = android.graphics.Bitmap.createBitmap(96, 96, android.graphics.Bitmap.Config.ARGB_8888)
        val cv = android.graphics.Canvas(bmp)
        d.setBounds(0, 0, 96, 96)
        d.draw(cv)
        val tmp = File(dir, "$key.part")
        java.io.FileOutputStream(tmp).use { bmp.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, it) }
        bmp.recycle()
        if (!tmp.renameTo(out)) { tmp.delete(); return JSONObject().put("error", "No icon.").toString() }
        // keep the cache small
        val all = dir.listFiles()?.sortedBy { it.lastModified() } ?: emptyList()
        if (all.size > 300) all.take(all.size - 300).forEach { it.delete() }
      }
      JSONObject().put("ok", true).put("path", out.path).toString()
    } catch (e: Exception) {
      JSONObject().put("error", "No icon.").toString()
    }
  }


  /**
   * A small picture for a photo or a video, kept in this app's cache (never more than about 400 pictures; the oldest go first).
   * Works for the SD card too, because the file is read through the app's own path rules.
   */
  private val thumbsMade = java.util.concurrent.atomic.AtomicInteger(0)

  fun thumb(c: Context, path: String, px: Int): String {
    val f = PhoneControl.safe(path) ?: return JSONObject().put("error", "That file is not available.").toString()
    if (!f.isFile) return JSONObject().put("error", "Not a file.").toString()
    val size = px.coerceIn(48, 512)
    return try {
      val dir = File(c.cacheDir, "thumbs").apply { mkdirs() }
      val key = Integer.toHexString((f.path + f.length() + f.lastModified() + size + "v2").hashCode())
      val out = File(dir, "$key.jpg")
      if (!out.exists() || out.length() == 0L) {
        val ext = f.name.substringAfterLast('.', "").lowercase()
        val isVideo = ext in listOf("mp4", "mkv", "3gp", "mov", "avi", "webm")
        var bmp: android.graphics.Bitmap? = null
        if (isVideo) {
          val r = android.media.MediaMetadataRetriever()
          try {
            r.setDataSource(f.path)
            bmp = r.getFrameAtTime(1_000_000, android.media.MediaMetadataRetriever.OPTION_CLOSEST_SYNC) ?: r.getFrameAtTime(0)
          } finally { try { r.release() } catch (e: Exception) { } }
        } else {
          val o = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
          android.graphics.BitmapFactory.decodeFile(f.path, o)
          var sample = 1
          while (minOf(o.outWidth, o.outHeight) / (sample * 2) >= size) sample *= 2
          bmp = android.graphics.BitmapFactory.decodeFile(f.path, android.graphics.BitmapFactory.Options().apply { inSampleSize = sample })
        }
        val src = bmp ?: return JSONObject().put("error", "No picture.").toString()
        val scale = minOf(size.toFloat() / minOf(src.width, src.height), 1024f / maxOf(src.width, src.height))
        val small = if (scale < 1f) android.graphics.Bitmap.createScaledBitmap(src, maxOf(1, (src.width * scale).toInt()), maxOf(1, (src.height * scale).toInt()), true) else src
        val tmp = File(dir, "$key.part")
        java.io.FileOutputStream(tmp).use { small.compress(android.graphics.Bitmap.CompressFormat.JPEG, 88, it) }
        if (small !== src) small.recycle()
        src.recycle()
        if (!tmp.renameTo(out)) { tmp.delete(); return JSONObject().put("error", "No picture.").toString() }
        // Tidying the cache means listing and sorting every file in it, so it is done once in a while, not after every thumbnail.
        if (thumbsMade.incrementAndGet() % 60 == 0) {
          val all = dir.listFiles()?.sortedBy { it.lastModified() } ?: emptyList()
          if (all.size > 2500) all.take(all.size - 2500).forEach { it.delete() }
        }
      }
      JSONObject().put("ok", true).put("path", out.path).toString()
    } catch (e: Throwable) {
      JSONObject().put("error", "No picture.").toString()
    }
  }

  /** The full path of a file in this app's own path form, for tools that need a real file location. */
  fun absPath(path: String): String {
    val f = PhoneControl.safe(path) ?: return JSONObject().put("error", "That file is not available.").toString()
    return JSONObject().put("ok", true).put("path", f.path).toString()
  }

  /** Unpacks a .zip into a private cache folder (for note imports). Skips anything that would land outside that folder. */
  fun unzipToCache(c: Context, src: String): String {
    return try {
      val f = File(java.net.URLDecoder.decode(src.removePrefix("file://").replace("+", "%2B"), "UTF-8"))
      val out = File(c.cacheDir, "zip-import-" + System.currentTimeMillis())
      out.mkdirs()
      val canon = out.canonicalPath
      var n = 0
      var bytes = 0L
      java.util.zip.ZipInputStream(f.inputStream().buffered()).use { z ->
        while (true) {
          val e = z.nextEntry ?: break
          val t = File(out, e.name)
          if (!t.canonicalPath.startsWith("$canon/")) { z.closeEntry(); continue }
          if (e.isDirectory) { t.mkdirs(); z.closeEntry(); continue }
          t.parentFile?.mkdirs()
          t.outputStream().use { o -> bytes += z.copyTo(o) }
          n++
          if (n > 20000 || bytes > 3L * 1024 * 1024 * 1024) break
        }
      }
      JSONObject().put("ok", true).put("dir", "file://" + out.path).put("files", n).toString()
    } catch (e: Exception) {
      JSONObject().put("error", "That zip could not be opened. It may be damaged or protected with a password.").toString()
    }
  }

  /** A content:// address other apps may read, for one of Diablo's own files (a file:// address would be refused). */
  fun contentUri(c: Context, uri: String): String {
    return try {
      val path = if (uri.startsWith("file://")) java.net.URLDecoder.decode(uri.removePrefix("file://").replace("+", "%2B"), "UTF-8") else uri
      val u = androidx.core.content.FileProvider.getUriForFile(c, c.packageName + ".diablofiles", File(path))
      JSONObject().put("ok", true).put("uri", u.toString()).toString()
    } catch (e: Exception) {
      JSONObject().put("error", e.message ?: "No address").toString()
    }
  }

  fun installedApps(c: Context): String {
    val pm = c.packageManager
    val launch = android.content.Intent(android.content.Intent.ACTION_MAIN).addCategory(android.content.Intent.CATEGORY_LAUNCHER)
    val pkgs = HashSet<String>()
    try {
      val res = if (Build.VERSION.SDK_INT >= 33) pm.queryIntentActivities(launch, PackageManager.ResolveInfoFlags.of(0)) else @Suppress("DEPRECATION") pm.queryIntentActivities(launch, 0)
      for (r in res) pkgs.add(r.activityInfo.packageName)
    } catch (e: Exception) {
      // fall through with what we have
    }
    pkgs.remove(c.packageName)
    val arr = JSONArray()
    for (p in pkgs) {
      try {
        val pi = pkgInfo(pm, p)
        val ai = pi.applicationInfo ?: continue
        val files = apkFiles(ai)
        arr.put(
          JSONObject().put("package", p)
            .put("label", pm.getApplicationLabel(ai).toString())
            .put("version", pi.versionName ?: "")
            .put("bytes", files.sumOf { if (it.exists()) it.length() else 0L })
            .put("parts", files.size)
            .put("system", (ai.flags and ApplicationInfo.FLAG_SYSTEM) != 0 && (ai.flags and ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0)
            .put("updated", pi.lastUpdateTime)
        )
      } catch (e: Exception) {
        // gone while listing
      }
    }
    return JSONObject().put("ok", true).put("items", arr).toString()
  }

  private fun clean(s: String) = s.replace(Regex("[\\\\/:*?\"<>|]"), "_").trim().trimStart('.').ifBlank { "app" }

  /** Copies each app's APK into "Diablo app backups". Apps made of several parts get their own folder. */
  fun backupApps(c: Context, pkgsJson: String): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    val list = try { JSONArray(pkgsJson) } catch (e: Exception) { return err("The list of apps was not understood.") }
    val pm = c.packageManager
    val dest = File(PhoneControl.root, "Diablo app backups")
    if (!dest.exists() && !dest.mkdirs()) return err("The backup folder could not be created.")
    val done = JSONArray()
    val failed = JSONArray()
    for (i in 0 until minOf(list.length(), 400)) {
      val p = list.optString(i)
      try {
        val pi = pkgInfo(pm, p)
        val ai = pi.applicationInfo ?: throw IllegalStateException("not installed")
        val label = pm.getApplicationLabel(ai).toString()
        val base = clean(label) + "_" + clean(pi.versionName ?: "")
        val files = apkFiles(ai).filter { it.exists() }
        var bytes = 0L
        val shown: String
        if (files.size == 1) {
          val t = PhoneControl.uniqueTarget(dest, "$base.apk")
          files[0].copyTo(t)
          bytes = t.length()
          shown = PhoneControl.relOf(t)
        } else {
          val dir = PhoneControl.uniqueTarget(dest, base)
          dir.mkdirs()
          for (f in files) { val t = File(dir, f.name); f.copyTo(t); bytes += t.length() }
          shown = PhoneControl.relOf(dir)
        }
        done.put(JSONObject().put("package", p).put("label", label).put("path", shown).put("bytes", bytes).put("parts", files.size))
      } catch (e: Exception) {
        failed.put(JSONObject().put("package", p).put("error", e.message ?: "failed"))
      }
    }
    return JSONObject().put("ok", true).put("done", done).put("failed", failed).put("folder", PhoneControl.relOf(dest)).toString()
  }

  // ---- how much space each app really uses (needs the "usage access" switch) ----

  fun hasUsageAccess(c: Context): Boolean = try {
    val ops = c.getSystemService(Context.APP_OPS_SERVICE) as android.app.AppOpsManager
    val mode = if (Build.VERSION.SDK_INT >= 29) ops.unsafeCheckOpNoThrow(android.app.AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), c.packageName)
      else @Suppress("DEPRECATION") ops.checkOpNoThrow(android.app.AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), c.packageName)
    mode == android.app.AppOpsManager.MODE_ALLOWED
  } catch (e: Exception) {
    false
  }

  fun openUsageSettings(c: Context) {
    try {
      c.startActivity(android.content.Intent(android.provider.Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: Exception) {
      // no settings screen to open
    }
  }

  fun openAppDetails(c: Context, pkg: String) {
    try {
      c.startActivity(android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:$pkg")).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (e: Exception) {
      // no settings screen to open
    }
  }

  /** App size, data and cache for every installed app, biggest first. */
  fun appSizes(c: Context): String {
    if (!hasUsageAccess(c)) return err("needs_usage_access")
    if (Build.VERSION.SDK_INT < 26) return err("This needs Android 8 or newer.")
    val pm = c.packageManager
    val ssm = c.getSystemService(Context.STORAGE_STATS_SERVICE) as android.app.usage.StorageStatsManager
    val me = android.os.Process.myUserHandle()
    val arr = JSONArray()
    var total = 0L
    val apps = if (Build.VERSION.SDK_INT >= 33) pm.getInstalledApplications(PackageManager.ApplicationInfoFlags.of(0)) else @Suppress("DEPRECATION") pm.getInstalledApplications(0)
    for (ai in apps) {
      try {
        val st = ssm.queryStatsForPackage(android.os.storage.StorageManager.UUID_DEFAULT, ai.packageName, me)
        val all = st.appBytes + st.dataBytes
        if (all <= 0) continue
        total += all
        arr.put(JSONObject().put("package", ai.packageName).put("label", pm.getApplicationLabel(ai).toString()).put("app", st.appBytes).put("data", st.dataBytes - st.cacheBytes).put("cache", st.cacheBytes).put("system", (ai.flags and ApplicationInfo.FLAG_SYSTEM) != 0))
      } catch (e: Exception) {
        // some apps cannot be measured
      }
    }
    return JSONObject().put("ok", true).put("items", arr).put("total", total).toString()
  }
}

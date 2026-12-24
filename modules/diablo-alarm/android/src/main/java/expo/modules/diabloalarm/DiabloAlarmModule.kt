package expo.modules.diabloalarm

import android.app.AlarmManager
import android.app.NotificationManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

class DiabloAlarmModule : Module() {
  private val mutedStreams = mutableSetOf<Int>()

  private fun ctx(): Context = appContext.reactContext ?: throw IllegalStateException("The app is not ready yet.")

  private fun openSettings(action: String, withPackage: Boolean) {
    val c = ctx()
    val intent = Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    if (withPackage) intent.data = Uri.parse("package:" + c.packageName)
    try {
      c.startActivity(intent)
    } catch (e: Exception) {
      val fallback = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.packageName)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      c.startActivity(fallback)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("DiabloAlarm")

    Function("backupEnsure") { -> return@Function Backup.ensure(ctx()) }
    Function("backupScheduled") { -> return@Function Backup.scheduled(ctx()) }

    Function("canScheduleExact") {
      val am = ctx().getSystemService(Context.ALARM_SERVICE) as AlarmManager
      return@Function Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()
    }

    Function("canUseFullScreen") {
      if (Build.VERSION.SDK_INT < 34) return@Function true
      val nm = ctx().getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      return@Function nm.canUseFullScreenIntent()
    }

    Function("openExactAlarmSettings") {
      openSettings("android.settings.REQUEST_SCHEDULE_EXACT_ALARM", true)
    }

    Function("openFullScreenSettings") {
      openSettings("android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT", true)
    }

    Function("openBatterySettings") {
      openSettings("android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS", true)
    }

    // json: {id, at, hour, minute, repeat, label, lines[]}
    AsyncFunction("schedule") { json: String ->
      val c = ctx()
      val alarm = JSONObject(json)
      try {
        AlarmStore.upsert(c, alarm)
        AlarmScheduler.set(c, alarm)
      } catch (e: SecurityException) {
        AlarmStore.remove(c, alarm.optString("id"))
        throw Exception("EXACT_ALARM_NOT_ALLOWED")
      }
      return@AsyncFunction true
    }

    Function("keepAliveEnabled") { return@Function KeepAliveService.enabled(ctx()) }
    Function("setKeepAlive") { on: Boolean -> KeepAliveService.set(ctx(), on) }
    Function("lastExit") { return@Function KeepAliveService.lastExit(ctx()) }
    Function("rearmAlarms") { AlarmScheduler.rearmAll(ctx()) }
    Function("isIgnoringBattery") {
      val pm = ctx().getSystemService(Context.POWER_SERVICE) as android.os.PowerManager
      return@Function pm.isIgnoringBatteryOptimizations(ctx().packageName)
    }
    Function("setAlarmStyle") { intensity: Int, melody: Int -> AlarmStyle.set(ctx(), intensity, melody) }
    Function("getAlarmStyle") { return@Function "" + AlarmStyle.intensity(ctx()) + "," + AlarmStyle.melody(ctx()) }
    Function("previewMelody") { n: Int -> return@Function AlarmPreview.play(ctx(), n) }
    Function("stopPreview") { AlarmPreview.stop() }

    AsyncFunction("cancel") { id: String ->
      val c = ctx()
      AlarmScheduler.cancel(c, id)
      AlarmStore.remove(c, id)
      return@AsyncFunction true
    }

    AsyncFunction("updateLines") { id: String, linesJson: String ->
      val c = ctx()
      val alarm = AlarmStore.get(c, id)
      if (alarm != null) {
        val parsed = org.json.JSONTokener(linesJson).nextValue()
        if (parsed is org.json.JSONObject) {
          alarm.put("lines", parsed.optJSONArray("lines") ?: JSONArray())
          alarm.put("briefing", parsed.optString("briefing", ""))
        } else {
          alarm.put("lines", JSONArray(linesJson))
        }
        AlarmStore.upsert(c, alarm)
      }
      return@AsyncFunction alarm != null
    }

    Function("stopRinging") {
      val c = ctx()
      c.startService(Intent(c, AlarmService::class.java).setAction(AlarmService.ACTION_STOP_QUIET))
    }

    // Android's speech recogniser plays "ding" sounds when it starts and stops. Silence those streams
    // while listening, and give them back afterwards (only the ones we muted).
    Function("muteBeeps") {
      val am = ctx().getSystemService(Context.AUDIO_SERVICE) as AudioManager
      for (stream in intArrayOf(AudioManager.STREAM_MUSIC, AudioManager.STREAM_NOTIFICATION, AudioManager.STREAM_SYSTEM)) {
        try {
          if (!am.isStreamMute(stream) && !mutedStreams.contains(stream)) {
            am.adjustStreamVolume(stream, AudioManager.ADJUST_MUTE, 0)
            mutedStreams.add(stream)
          }
        } catch (e: Exception) {
          // some phones refuse (Do Not Disturb rules); the beep is then simply left alone
        }
      }
    }

    Function("unmuteBeeps") {
      val am = ctx().getSystemService(Context.AUDIO_SERVICE) as AudioManager
      for (stream in mutedStreams.toList()) {
        try {
          am.adjustStreamVolume(stream, AudioManager.ADJUST_UNMUTE, 0)
        } catch (e: Exception) {
          // ignore
        }
      }
      mutedStreams.clear()
    }

    Function("copyText") { text: String ->
      val cm = ctx().getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      cm.setPrimaryClip(ClipData.newPlainText("Diablo AI", text))
      return@Function true
    }

    // Phone actions. Contacts are looked up on the phone only; names and numbers are never sent to an AI provider.
    Function("findContacts") { query: String ->
      val c = ctx()
      val out = JSONArray()
      val q = query.trim()
      if (q.isEmpty() || c.checkSelfPermission(android.Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
        return@Function out.toString()
      }
      val phone = ContactsContract.CommonDataKinds.Phone.CONTENT_URI
      val cursor = c.contentResolver.query(
        phone,
        arrayOf(
          ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
          ContactsContract.CommonDataKinds.Phone.NUMBER,
          ContactsContract.CommonDataKinds.Phone.TYPE,
        ),
        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?",
        arrayOf("%" + q + "%"),
        ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC",
      )
      cursor?.use {
        while (it.moveToNext() && out.length() < 12) {
          out.put(JSONObject().put("name", it.getString(0) ?: "").put("number", it.getString(1) ?: "").put("type", it.getInt(2)))
        }
      }
      return@Function out.toString()
    }

    Function("findApps") { query: String ->
      val pm = ctx().packageManager
      val q = query.trim().lowercase()
      val out = JSONArray()
      if (q.isEmpty()) return@Function out.toString()
      val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      for (ri in pm.queryIntentActivities(intent, 0)) {
        val label = ri.loadLabel(pm).toString()
        if (label.lowercase().contains(q)) {
          out.put(JSONObject().put("label", label).put("pkg", ri.activityInfo.packageName))
        }
        if (out.length() >= 8) break
      }
      return@Function out.toString()
    }

    Function("launchApp") { pkg: String ->
      val c = ctx()
      val launch = c.packageManager.getLaunchIntentForPackage(pkg) ?: return@Function false
      launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      c.startActivity(launch)
      return@Function true
    }

    Function("phoneStatus") { return@Function PhoneControl.status(ctx()) }
    Function("canWriteSettings") { return@Function PhoneControl.canWriteSettings(ctx()) }
    Function("openWriteSettings") { PhoneControl.openWriteSettings(ctx()) }
    Function("hasDndAccess") { return@Function PhoneControl.hasDndAccess(ctx()) }
    Function("openDndAccess") { PhoneControl.openDndAccess(ctx()) }
    Function("setBrightness") { p: Int -> return@Function PhoneControl.setBrightness(ctx(), p) }
    Function("setScreenTimeout") { s: Int -> return@Function PhoneControl.setScreenTimeout(ctx(), s) }
    Function("setVolume") { kind: String, p: Int -> return@Function PhoneControl.setVolume(ctx(), kind, p) }
    Function("setDnd") { on: Boolean -> return@Function PhoneControl.setDnd(ctx(), on) }
    Function("setFlashlight") { on: Boolean -> return@Function PhoneControl.setFlashlight(ctx(), on) }
    Function("openScreen") { name: String -> return@Function PhoneControl.openScreen(ctx(), name) }

    Function("hasAllFiles") { PhoneControl.refreshVolumes(ctx()); return@Function PhoneControl.hasAllFiles() }
    Function("storageVolumes") { return@Function PhoneControl.volumesJson(ctx()) }
    Function("openAllFilesSettings") { PhoneControl.openAllFilesSettings(ctx()) }
    Function("listFiles") { path: String, limit: Int -> return@Function PhoneControl.list(path, limit) }
    AsyncFunction("searchFiles") { q: String, kind: String, minBytes: Double, sinceDays: Int, folder: String, limit: Int ->
      return@AsyncFunction PhoneControl.search(q, kind, minBytes.toLong(), sinceDays, folder, limit)
    }
    AsyncFunction("findDuplicates") { limit: Int -> return@AsyncFunction PhoneControl.duplicates(limit) }
    AsyncFunction("moveFile") { from: String, to: String -> return@AsyncFunction PhoneControl.move(from, to) }
    Function("browseFolder") { path: String, showHidden: Boolean -> return@Function PhoneControl.browse(path, showHidden) }
    Function("makeFolder") { parent: String, name: String -> return@Function PhoneControl.makeFolder(parent, name) }
    AsyncFunction("transferMany") { pathsJson: String, toFolder: String, copy: Boolean -> return@AsyncFunction PhoneControl.transferMany(pathsJson, toFolder, copy) }
    AsyncFunction("transferMatching") { folder: String, query: String, kind: String, minBytes: Double, sinceDays: Int, toFolder: String, copy: Boolean ->
      return@AsyncFunction PhoneControl.transferMatching(folder, query, kind, minBytes.toLong(), sinceDays, toFolder, copy)
    }
    AsyncFunction("folderSize") { path: String -> return@AsyncFunction PhoneControl.folderSize(path) }
    AsyncFunction("unzipFile") { path: String -> return@AsyncFunction PhoneControl.unzip(path) }
    AsyncFunction("zipMany") { pathsJson: String, name: String -> return@AsyncFunction PhoneControl.zipMany(pathsJson, name) }
    Function("readTextFile") { path: String -> return@Function PhoneControl.readText(path) }
    Function("saveTextFile") { path: String, text: String -> return@Function PhoneControl.saveText(path, text) }
    Function("createTextFile") { folder: String, name: String, text: String -> return@Function PhoneControl.createText(folder, name, text) }
    Function("renameFile") { path: String, name: String -> return@Function PhoneControl.rename(path, name) }
    Function("trashFile") { path: String -> return@Function PhoneControl.trash(path) }
    Function("listRecycle") { return@Function PhoneControl.listRecycle() }
    Function("restoreFile") { name: String -> return@Function PhoneControl.restore(name) }
    Function("deleteRecycled") { name: String -> return@Function PhoneControl.deleteRecycled(name) }
    Function("emptyRecycle") { return@Function PhoneControl.emptyRecycle() }
    Function("purgeRecycle") { days: Int -> return@Function PhoneControl.purgeRecycle(days) }
    AsyncFunction("zipPath") { path: String -> return@AsyncFunction PhoneControl.zip(path) }
    Function("openFile") { path: String, share: Boolean -> return@Function PhoneControl.openFile(ctx(), path, share) }

    AsyncFunction("spaceReport") { return@AsyncFunction PhoneControl.spaceReport() }
    AsyncFunction("searchContent") { q: String, folder: String, limit: Int -> return@AsyncFunction PhoneControl.searchContent(q, folder, limit) }

    Function("indexRefresh") { deep: Boolean -> IndexJob.ensure(ctx()); return@Function if (PhoneControl.hasAllFiles()) FileIndex.refresh(ctx(), deep) else "{\"error\":\"needs_all_files\"}" }
    Function("indexBackground") { on: Boolean -> IndexJob.setEnabled(ctx(), on); return@Function "{}" }
    Function("indexBackgroundOn") { return@Function IndexJob.enabled(ctx()).toString() }
    Function("indexStatus") { return@Function FileIndex.status(ctx()) }
    AsyncFunction("indexSearchAdvanced") { json: String ->
      return@AsyncFunction if (PhoneControl.hasAllFiles()) FileIndex.searchAdvanced(ctx(), json) else "{\"error\":\"needs_all_files\"}"
    }
    Function("indexSearch") { q: String, kind: String, label: String, minBytes: Double, sinceDays: Int, limit: Int ->
      return@Function if (PhoneControl.hasAllFiles()) FileIndex.search(ctx(), q, kind, label, minBytes.toLong(), sinceDays, limit) else "{\"error\":\"needs_all_files\"}"
    }
    Function("indexRecentText") { label: String, sinceMs: Double, limit: Int ->
      return@Function if (PhoneControl.hasAllFiles()) FileIndex.recentTexts(ctx(), label, sinceMs.toLong(), limit) else "{\"error\":\"needs_all_files\"}"
    }
    Function("indexNotes") { offset: Int, limit: Int, excerpt: Int ->
      return@Function if (PhoneControl.hasAllFiles()) FileIndex.noteFiles(ctx(), offset, limit, excerpt) else "{\"error\":\"needs_all_files\"}"
    }
    Function("indexNoteText") { path: String ->
      return@Function if (PhoneControl.hasAllFiles()) FileIndex.noteText(path) else "{\"error\":\"needs_all_files\"}"
    }
    Function("indexResync") { json: String -> return@Function if (PhoneControl.hasAllFiles()) FileIndex.resync(ctx(), json) else 0 }
    Function("indexCategoryStats") { return@Function if (PhoneControl.hasAllFiles()) FileIndex.categoryStats(ctx()) else "{\"error\":\"needs_all_files\"}" }
    Function("indexCategoryFiles") { kind: String, sort: String, offset: Int, limit: Int, minBytes: Double, sinceDays: Int, olderDays: Int, under: String ->
      return@Function if (PhoneControl.hasAllFiles()) FileIndex.categoryFiles(ctx(), kind, sort, offset, limit, minBytes.toLong(), sinceDays, olderDays, under) else "{\"error\":\"needs_all_files\"}"
    }
    AsyncFunction("apkInfo") { pathsJson: String -> return@AsyncFunction PhoneControl.apkInfo(ctx(), pathsJson) }
    Function("absolutePath") { path: String -> return@Function (PhoneControl.safe(path)?.path ?: "") }
    Function("canInstallApks") { return@Function PhoneControl.canInstallApks(ctx()) }
    Function("openInstallSettings") { PhoneControl.openInstallSettings(ctx()) }
    AsyncFunction("ocrImage") { path: String -> return@AsyncFunction FileIndex.ocrOne(ctx(), path) }
    AsyncFunction("docRead") { path: String -> return@AsyncFunction DocReader.read(path) }
    AsyncFunction("pdfInfo") { path: String -> return@AsyncFunction DocReader.pdfInfo(path) }
    AsyncFunction("pdfPage") { path: String, page: Int, width: Int -> return@AsyncFunction DocReader.pdfPage(ctx(), path, page, width) }
    AsyncFunction("unpackArchive") { path: String, password: String -> return@AsyncFunction ArchiveTools.unpack(path, password) }
    AsyncFunction("zipProtected") { paths: String, name: String, password: String -> return@AsyncFunction ArchiveTools.zipProtected(paths, name, password) }
    Function("vaultStatus") { return@Function Vault.status() }
    AsyncFunction("vaultSetup") { pw: String -> return@AsyncFunction Vault.setup(pw) }
    AsyncFunction("vaultUnlock") { pw: String -> return@AsyncFunction Vault.unlock(pw) }
    Function("vaultLock") { Vault.lock() }
    Function("vaultList") { return@Function Vault.list() }
    AsyncFunction("vaultAdd") { paths: String -> return@AsyncFunction Vault.add(paths) }
    AsyncFunction("vaultExtract") { ids: String, dest: String -> return@AsyncFunction Vault.extract(ids, dest) }
    AsyncFunction("vaultDelete") { ids: String -> return@AsyncFunction Vault.delete(ids) }
    AsyncFunction("vaultPeek") { id: String -> return@AsyncFunction Vault.peek(id) }
    Function("openUsageSettings") { FileTools.openUsageSettings(ctx()) }
    Function("openAppDetails") { pkg: String -> FileTools.openAppDetails(ctx(), pkg) }
    AsyncFunction("appSizes") { return@AsyncFunction FileTools.appSizes(ctx()) }
    Function("wifiShareStart") { return@Function WifiShare.start(ctx()) }
    Function("wifiShareStop") { WifiShare.stop(ctx()) }
    Function("wifiShareStatus") { return@Function WifiShare.status() }
    Function("fileProperties") { path: String -> return@Function FileTools.properties(path) }
    AsyncFunction("fileChecksum") { path: String -> return@AsyncFunction FileTools.checksum(path) }
    AsyncFunction("apkIcon") { path: String -> return@AsyncFunction FileTools.apkIcon(ctx(), path) }
    AsyncFunction("unzipToCache") { uri: String -> return@AsyncFunction FileTools.unzipToCache(ctx(), uri) }
    Function("contentUri") { uri: String -> return@Function FileTools.contentUri(ctx(), uri) }
    Function("absPath") { path: String -> return@Function FileTools.absPath(path) }
    AsyncFunction("installedApps") { return@AsyncFunction FileTools.installedApps(ctx()) }
    AsyncFunction("backupApps") { pkgs: String -> return@AsyncFunction FileTools.backupApps(ctx(), pkgs) }
    AsyncFunction("junkScan") { return@AsyncFunction PhoneControl.junkScan() }
    AsyncFunction("findDuplicatesAsync") { limit: Int -> return@AsyncFunction PhoneControl.duplicates(limit) }
    Function("indexClear") { FileIndex.clear(ctx()) }

    AsyncFunction("pdfAddPageNumbers") { path: String, position: String, start: Int, style: String -> return@AsyncFunction PdfTools.addPageNumbers(ctx(), path, position, start, style) }
    AsyncFunction("pdfImagesToPdf") { pathsJson: String, name: String -> return@AsyncFunction PdfTools.imagesToPdf(pathsJson, name) }
    AsyncFunction("pdfTextToPdf") { text: String, title: String -> return@AsyncFunction PdfTools.textToPdf(text, title) }
    AsyncFunction("pdfToImages") { path: String, format: String -> return@AsyncFunction PdfTools.pdfToImages(path, format) }

    Function("guardianScan") { limit: Int -> return@Function Guardian.scan(ctx(), limit) }
    Function("guardianCheckApp") { q: String -> return@Function Guardian.checkApp(ctx(), q) }
    Function("guardianWatch") { return@Function Guardian.watchState(ctx()) }
    Function("guardianHealth") { return@Function Guardian.health(ctx()) }
    Function("guardianHeavy") { days: Int -> return@Function Guardian.heavyApps(ctx(), days) }
    Function("guardianStorage") { limit: Int -> return@Function Guardian.storageApps(ctx(), limit) }
    Function("guardianHistory") { days: Int -> return@Function Guardian.history(ctx(), days) }
    Function("guardianStart") { return@Function Guardian.start(ctx()) }
    Function("scoutVoiceReport") { return@Function Scout.voiceReport(ctx()) }
    Function("scoutTestBrief") {
      val text = "This is a test of your Diablo briefing. If you can hear me, tomorrow's briefing will sound like this."
      return@Function if (BriefService.start(ctx(), "test", text)) "{\"ok\":true}" else "{\"error\":\"Android would not start it just now.\"}"
    }
    Function("scoutConfigure") { json: String -> return@Function Scout.configure(ctx(), json) }
    Function("scoutDigestInputs") { since: Double, limit: Int -> return@Function Scout.digestInputs(ctx(), since.toLong(), limit) }
    Function("scoutSetAi") { json: String -> return@Function Scout.setAi(ctx(), json) }
    AsyncFunction("identityInfo") { return@AsyncFunction Identity.info() }
    AsyncFunction("identitySign") { text: String -> return@AsyncFunction Identity.sign(text) }
    AsyncFunction("identityVerify") { pub: String, text: String, sig: String -> return@AsyncFunction Identity.verify(pub, text, sig) }
    AsyncFunction("memorySeal") { password: String, text: String -> return@AsyncFunction MemoryBox.seal(password, text) }
    AsyncFunction("memoryOpen") { password: String, blob: String -> return@AsyncFunction MemoryBox.open(password, blob) }
    AsyncFunction("creatorOpen") { password: String, name: String, blob: String -> return@AsyncFunction Creator.open(password, name, blob) }
    Function("studySetup") { json: String -> return@Function Study.setup(ctx(), json) }
    Function("studyTake") { return@Function Study.takeResults(ctx()) }
    Function("studyStatus") { return@Function Study.status(ctx()) }
    Function("scoutClearAi") { Scout.clearAi(ctx()); return@Function "{}" }
    Function("scoutSetTasks") { json: String -> return@Function Scout.setTasks(ctx(), json) }
    Function("scoutStatus") { return@Function Scout.status(ctx()) }
    Function("scoutTakeFindings") { return@Function Scout.takeFindings(ctx()) }
    Function("scoutFeedback") { cat: String, verdict: String -> return@Function Scout.feedback(ctx(), cat, verdict) }
    AsyncFunction("scoutRunNow") { return@AsyncFunction (Scout.runOnce(ctx(), true) + Scout.aiDigest(ctx(), true)).toString() }
    Function("guardianStop") { return@Function Guardian.stop(ctx()) }
    Function("guardianMonitoring") { return@Function Guardian.monitoring(ctx()) }
    Function("hasUsageAccess") { return@Function Guardian.hasUsageAccess(ctx()) }
    Function("openUsageAccess") { Guardian.openUsageAccess(ctx()) }
    Function("openAppSettings") { pkg: String -> return@Function Guardian.openAppSettings(ctx(), pkg) }

    Function("guardianData") { days: Int -> return@Function Guardian.dataUsage(ctx(), days) }
    Function("guardianDns") { days: Int -> return@Function Guardian.dnsReport(ctx(), days) }
    Function("guardianVpnStart") { return@Function Guardian.vpnStart(ctx()) }
    Function("guardianVpnStop") { Guardian.vpnStop(ctx()) }
    Function("guardianVpnRunning") { return@Function GuardianVpnService.running }
    Function("guardianSetBlocking") { on: Boolean -> Guardian.setBlocking(ctx(), on) }
    Function("guardianBlocking") { return@Function Guardian.isBlocking(ctx()) }
    Function("guardianSeries") { days: Int -> return@Function Guardian.series(ctx(), days) }
    Function("guardianRoutines") { return@Function Guardian.routines(ctx()) }
    Function("guardianSetRoutine") { type: String, value: Int, on: Boolean -> return@Function Guardian.setRoutine(ctx(), type, value, on) }

    Function("isRinging") {
      return@Function AlarmState.ringing
    }
  }
}

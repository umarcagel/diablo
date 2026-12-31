package expo.modules.diabloalarm

import android.content.Context
import android.content.pm.ActivityInfo
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The newer file functions (background jobs, thumbnails, archive browsing). Kept apart from DiabloAlarm so neither module grows too big to compile. */
class DiabloFilesModule : Module() {
  private fun ctx(): Context = appContext.reactContext ?: throw IllegalStateException("The app is not ready yet.")

  override fun definition() = ModuleDefinition {
    Name("DiabloFiles")

    Function("setSnoozeRules") { minutes: Int, max: Int -> SnoozeRules.set(ctx(), minutes, max) }
    Function("getSnoozeRules") { return@Function "${SnoozeRules.minutes(ctx())},${SnoozeRules.max(ctx())}" }
    Function("unlockAvailable") { return@Function Unlock.available(ctx()) }
    AsyncFunction("unlock") { title: String, promise: Promise -> Unlock.ask(ctx(), title, promise) }
    AsyncFunction("jobConflicts") { pathsJson: String, toFolder: String, move: Boolean -> return@AsyncFunction FileJobs.conflicts(pathsJson, toFolder, move) }
    AsyncFunction("jobStart") { kind: String, pathsJson: String, toFolder: String, policy: String, name: String -> return@AsyncFunction FileJobs.start(ctx(), kind, pathsJson, toFolder, policy, name) }
    Function("screenTurn") { sideways: Boolean ->
      val a = appContext.currentActivity
      a?.runOnUiThread { a.requestedOrientation = if (sideways) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_PORTRAIT }
      return@Function true
    }
    Function("archiveProgress") { return@Function ArchiveTools.progress() }
    Function("archiveCancel") { return@Function ArchiveTools.cancelUnpack() }
    Function("backupEnsure") { -> return@Function Backup.ensure(ctx()) }
    Function("backupScheduled") { -> return@Function Backup.scheduled(ctx()) }
    Function("jobStatus") { id: String -> return@Function FileJobs.status(id) }
    Function("jobCancel") { id: String -> return@Function FileJobs.cancel(id) }
    Function("jobClear") { id: String -> return@Function FileJobs.clear(id) }
    AsyncFunction("browseFolderAsync") { path: String, showHidden: Boolean -> return@AsyncFunction PhoneControl.browse(path, showHidden) }
    AsyncFunction("indexCategoryAsync") { kind: String, sort: String, offset: Int, limit: Int, excludeJson: String -> return@AsyncFunction if (PhoneControl.hasAllFiles()) FileIndex.categoryFiltered(ctx(), kind, sort, offset, limit, excludeJson) else "{\"error\":\"needs_all_files\"}" }
    AsyncFunction("indexFoldersAsync") { kind: String -> return@AsyncFunction if (PhoneControl.hasAllFiles()) FileIndex.foldersOf(ctx(), kind) else "{\"error\":\"needs_all_files\"}" }
    AsyncFunction("indexNewMedia") { sinceSec: Double -> return@AsyncFunction if (PhoneControl.hasAllFiles()) FileIndex.newMedia(ctx(), sinceSec.toLong()) else "{\"error\":\"needs_all_files\"}" }
    AsyncFunction("thumbnail") { path: String, px: Int -> return@AsyncFunction FileTools.thumb(ctx(), path, px) }
    AsyncFunction("archiveList") { path: String, password: String -> return@AsyncFunction ArchiveTools.list(path, password) }
    AsyncFunction("unpackSome") { path: String, password: String, entriesJson: String -> return@AsyncFunction ArchiveTools.unpackSome(path, password, try { val j = org.json.JSONArray(entriesJson); (0 until j.length()).map { j.optString(it) } } catch (e: Exception) { emptyList() }) }
    AsyncFunction("sevenZip") { pathsJson: String, name: String -> return@AsyncFunction ArchiveTools.sevenZip(pathsJson, name) }
  }
}

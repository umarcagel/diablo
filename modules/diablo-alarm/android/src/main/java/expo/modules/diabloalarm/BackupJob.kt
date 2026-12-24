package expo.modules.diabloalarm

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * The background backup: twice a day Android wakes this job, which starts the app's JavaScript engine without any screen
 * so the same backup code that runs in the app can run with the app closed. No conditions (not charging, not on Wi-Fi):
 * the JavaScript side decides what to do and logs everything. Android may still delay a job; every run is written to the activity log.
 */
object Backup {
  const val JOB_ID = 7731
  const val TASK = "DiabloBackup"
  /** Twice a day. */
  const val EVERY_MS = 12 * 3600 * 1000L

  private fun js(c: Context) = c.applicationContext.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler

  fun scheduled(c: Context): Boolean = try { js(c).allPendingJobs.any { it.id == JOB_ID } } catch (e: Throwable) { false }

  /** Safe to call as often as you like: does nothing when the job is already waiting. */
  fun ensure(c: Context): Boolean {
    return try {
      if (scheduled(c)) return true
      val r = js(c).schedule(
        JobInfo.Builder(JOB_ID, ComponentName(c.applicationContext, BackupJobService::class.java))
          .setPeriodic(EVERY_MS).setPersisted(true).build()
      )
      if (r != JobScheduler.RESULT_SUCCESS) NativeLog.add(c, "Backup", "backup", false, "Android would not schedule the background backup.")
      r == JobScheduler.RESULT_SUCCESS
    } catch (e: Throwable) {
      NativeLog.add(c, "Backup", "backup", false, "The background backup could not be scheduled: " + (e.message ?: "unknown problem"))
      false
    }
  }

  /** Wakes the JavaScript engine for one backup run. Returns false when Android refused. */
  fun start(c: Context): Boolean {
    return try {
      val app = c.applicationContext
      val i = Intent(app, BackupHeadlessService::class.java)
      app.startService(i)
      HeadlessJsTaskService.acquireWakeLockNow(app)
      true
    } catch (e: Throwable) {
      NativeLog.add(c, "Backup", "backup", false, "Android would not start the background backup: " + (e.message ?: "unknown problem"))
      false
    }
  }
}

class BackupJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    NativeLog.add(applicationContext, "Backup", "backup", true, "Android woke the background backup.")
    val started = Backup.start(applicationContext)
    // The JavaScript side runs on its own and writes its own result to the log; the job itself is finished right away.
    jobFinished(params, !started)
    return false
  }

  override fun onStopJob(params: JobParameters): Boolean = true
}

class BackupHeadlessService : HeadlessJsTaskService() {
  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig? =
    HeadlessJsTaskConfig(Backup.TASK, Arguments.createMap(), 9 * 60 * 1000L, true)

  override fun onDestroy() {
    NativeLog.add(applicationContext, "Backup", "backup", true, "The background backup service finished.")
    super.onDestroy()
  }
}

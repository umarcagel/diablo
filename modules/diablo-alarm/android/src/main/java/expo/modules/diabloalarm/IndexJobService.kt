package expo.modules.diabloalarm

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context

/**
 * Keeps the file search and the "read text in pictures and documents" up to date in the background, with the app closed.
 * Runs about every 3 hours when the battery is not low; reading pictures only goes ahead when charging or above 30%.
 */
object IndexJob {
  const val JOB_ID = 7305
  private const val PREFS = "diablo_index"

  fun enabled(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("background", true)

  fun setEnabled(c: Context, on: Boolean) {
    c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("background", on).apply()
    if (on) ensure(c) else cancel(c)
  }

  private fun js(c: Context) = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler

  /** Makes sure the job exists (without restarting its timer if it already does). */
  fun ensure(c: Context) {
    try {
      if (!enabled(c) || !PhoneControl.hasAllFiles()) return
      if (js(c).allPendingJobs.any { it.id == JOB_ID }) return
      js(c).schedule(
        JobInfo.Builder(JOB_ID, ComponentName(c, IndexJobService::class.java))
          .setPeriodic(3 * 3600 * 1000L).setPersisted(true).setRequiresBatteryNotLow(true).build()
      )
    } catch (e: Throwable) { }
  }

  fun cancel(c: Context) {
    try { js(c).cancel(JOB_ID) } catch (e: Throwable) { }
  }
}

class IndexJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Thread {
      var more = false
      try {
        if (PhoneControl.hasAllFiles()) { more = FileIndex.refreshBlocking(applicationContext, true) > 0; NativeLog.add(applicationContext, "Files", "file", true, "The file list was refreshed in the background.") }
      } catch (e: Throwable) {
        NativeLog.add(applicationContext, "Files", "file", false, "Refreshing the file list failed: " + (e.message ?: "unknown problem"))
        // the next run tries again
      } finally {
        jobFinished(params, more)
      }
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean = true
}

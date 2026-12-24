package expo.modules.diabloalarm

import android.app.job.JobParameters
import android.app.job.JobService

/** The Device Guardian's six-hourly job (history snapshot and accessibility/admin watch). */
class GuardianJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Thread {
      try {
        Guardian.runPeriodic(applicationContext)
        NativeLog.add(applicationContext, "Guardian", "other", true, "Diablo checked on things in the background.")
      } catch (e: Throwable) {
        NativeLog.add(applicationContext, "Guardian", "other", false, "The background check failed: " + (e.message ?: "unknown problem"))
      } finally {
        jobFinished(params, false)
      }
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean = true
}

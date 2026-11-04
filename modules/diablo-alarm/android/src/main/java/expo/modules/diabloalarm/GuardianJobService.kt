package expo.modules.diabloalarm

import android.app.job.JobParameters
import android.app.job.JobService

/** The Device Guardian's six-hourly job (history snapshot and accessibility/admin watch). */
class GuardianJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Thread {
      try {
        Guardian.runPeriodic(applicationContext)
      } finally {
        jobFinished(params, false)
      }
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean = true
}

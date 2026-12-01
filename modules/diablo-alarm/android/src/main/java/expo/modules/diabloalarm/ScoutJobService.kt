package expo.modules.diabloalarm

import android.app.job.JobParameters
import android.app.job.JobService

class ScoutJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Thread {
      try {
        Scout.runOnce(applicationContext, false, true)
        try { Scout.aiDigest(applicationContext, false) } catch (e: Throwable) { }
      } catch (e: Throwable) {
        // the next run tries again
      } finally {
        jobFinished(params, false)
      }
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean = true
}

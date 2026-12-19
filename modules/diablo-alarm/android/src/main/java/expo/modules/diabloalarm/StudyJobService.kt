package expo.modules.diabloalarm

import android.app.job.JobParameters
import android.app.job.JobService

class StudyJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Thread {
      try {
        Study.runOnce(applicationContext, false)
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

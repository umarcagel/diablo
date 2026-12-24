package expo.modules.diabloalarm

import android.app.job.JobParameters
import android.app.job.JobService

class StudyJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Thread {
      try {
        Study.runOnce(applicationContext, false)
        NativeLog.add(applicationContext, "Study", "ai", true, "Diablo's background learning ran.")
      } catch (e: Throwable) {
        NativeLog.add(applicationContext, "Study", "ai", false, "Background learning failed: " + (e.message ?: "unknown problem"))
        // the next run tries again
      } finally {
        jobFinished(params, false)
      }
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean = true
}

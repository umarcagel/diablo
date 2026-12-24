package expo.modules.diabloalarm

import android.app.job.JobParameters
import android.app.job.JobService

class ScoutJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    Thread {
      try {
        Scout.runOnce(applicationContext, false, true)
        try { Scout.aiDigest(applicationContext, false) } catch (e: Throwable) { NativeLog.add(applicationContext, "Scout", "ai", false, "The daily digest failed: " + (e.message ?: "unknown problem")) }
        NativeLog.add(applicationContext, "Scout", "other", true, "Diablo looked for suggestions in the background.")
      } catch (e: Throwable) {
        NativeLog.add(applicationContext, "Scout", "other", false, "The background look failed: " + (e.message ?: "unknown problem"))
        // the next run tries again
      } finally {
        jobFinished(params, false)
      }
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean = true
}

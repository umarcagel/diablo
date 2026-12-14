package expo.modules.diabloalarm

import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import expo.modules.kotlin.Promise

/** Asks for the phone's own fingerprint, face or screen PIN. Answers "ok", "cancel", "none" (no lock set) or "error". */
object Unlock {
  private const val AUTH = BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL

  fun available(c: Context): Boolean {
    if (Build.VERSION.SDK_INT < 30) return false
    return try {
      val m = c.getSystemService(BiometricManager::class.java) ?: return false
      m.canAuthenticate(AUTH) == BiometricManager.BIOMETRIC_SUCCESS
    } catch (e: Exception) {
      false
    }
  }

  fun ask(c: Context, title: String, promise: Promise) {
    if (!available(c)) {
      promise.resolve("none")
      return
    }
    var done = false
    val finish = { r: String ->
      if (!done) {
        done = true
        promise.resolve(r)
      }
    }
    try {
      val prompt = BiometricPrompt.Builder(c).setTitle(title).setAllowedAuthenticators(AUTH).build()
      prompt.authenticate(CancellationSignal(), c.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) {
          finish("ok")
        }

        override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) {
          finish("cancel")
        }
      })
    } catch (e: Exception) {
      finish("error")
    }
  }
}

package expo.modules.diabloalarm

import android.app.Activity
import android.content.Intent
import android.net.VpnService
import android.os.Bundle

/** Invisible helper: asks Android for permission to run the local VPN, then starts it. */
class VpnPrepareActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val ask = VpnService.prepare(this)
    if (ask == null) {
      startService(Intent(this, GuardianVpnService::class.java))
      finish()
    } else {
      startActivityForResult(ask, 1)
    }
  }

  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    super.onActivityResult(requestCode, resultCode, data)
    if (resultCode == RESULT_OK) startService(Intent(this, GuardianVpnService::class.java))
    finish()
  }
}

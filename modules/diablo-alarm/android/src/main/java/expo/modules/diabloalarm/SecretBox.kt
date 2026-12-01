package expo.modules.diabloalarm

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Keeps small secrets (an AI key for the background digest) encrypted with a key that never leaves Android's protected key store. */
object SecretBox {
  private const val ALIAS = "diablo_scout_ai"

  private fun key(): SecretKey {
    val ks = KeyStore.getInstance("AndroidKeyStore")
    ks.load(null)
    (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    g.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build()
    )
    return g.generateKey()
  }

  fun seal(plain: String): String {
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, key())
    val iv = c.iv
    val ct = c.doFinal(plain.toByteArray(Charsets.UTF_8))
    return Base64.encodeToString(iv + ct, Base64.NO_WRAP)
  }

  fun open(sealed: String): String? = try {
    val raw = Base64.decode(sealed, Base64.NO_WRAP)
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, 12))
    String(c.doFinal(raw, 12, raw.size - 12), Charsets.UTF_8)
  } catch (e: Throwable) {
    null
  }
}

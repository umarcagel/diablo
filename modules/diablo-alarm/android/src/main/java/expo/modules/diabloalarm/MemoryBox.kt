package expo.modules.diabloalarm

import android.util.Base64
import org.json.JSONObject
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * Locks Diablo's whole memory file with a password: PBKDF2-SHA256 (310,000 rounds) makes the key and AES-256-GCM seals
 * the text. The result is "DM1." + base64url(salt + nonce + data). Without the password nothing in it can be read.
 */
object MemoryBox {
  private const val ROUNDS = 310_000
  private const val PREFIX = "DM1."
  private val rnd = SecureRandom()

  private fun key(password: String, salt: ByteArray): SecretKeySpec {
    val f = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
    return SecretKeySpec(f.generateSecret(PBEKeySpec(password.toCharArray(), salt, ROUNDS, 256)).encoded, "AES")
  }

  fun seal(password: String, text: String): String {
    return try {
      if (password.length < 8) return JSONObject().put("ok", false).put("error", "Use a password of at least 8 characters.").toString()
      val salt = ByteArray(16).also { rnd.nextBytes(it) }
      val iv = ByteArray(12).also { rnd.nextBytes(it) }
      val c = Cipher.getInstance("AES/GCM/NoPadding")
      c.init(Cipher.ENCRYPT_MODE, key(password, salt), GCMParameterSpec(128, iv))
      val blob = PREFIX + Base64.encodeToString(salt + iv + c.doFinal(text.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP or Base64.URL_SAFE)
      JSONObject().put("ok", true).put("blob", blob).toString()
    } catch (e: Throwable) {
      JSONObject().put("ok", false).put("error", "Could not lock the backup.").toString()
    }
  }

  fun open(password: String, blob: String): String {
    return try {
      val t = blob.trim()
      if (!t.startsWith(PREFIX)) return JSONObject().put("ok", false).put("error", "That file is not a Diablo memory file.").toString()
      val raw = Base64.decode(t.substring(PREFIX.length), Base64.NO_WRAP or Base64.URL_SAFE)
      if (raw.size < 16 + 12 + 17) return JSONObject().put("ok", false).put("error", "That file is damaged.").toString()
      val c = Cipher.getInstance("AES/GCM/NoPadding")
      c.init(Cipher.DECRYPT_MODE, key(password, raw.copyOfRange(0, 16)), GCMParameterSpec(128, raw, 16, 12))
      JSONObject().put("ok", true).put("text", String(c.doFinal(raw, 28, raw.size - 28), Charsets.UTF_8)).toString()
    } catch (e: Throwable) {
      JSONObject().put("ok", false).put("error", "The password is not right, or the file is damaged.").toString()
    }
  }
}

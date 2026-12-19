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
 * Seals a small record under a key made from a password and a name together. Nothing readable is kept: the result is
 * salt + nonce + AES-256-GCM data, and only the exact password and name open it. The key comes from a deliberately slow
 * derivation (PBKDF2, 600,000 rounds) so guessing is impractical.
 */
object Creator {
  private const val ROUNDS = 600_000
  private val rnd = SecureRandom()

  private fun clean(name: String) = name.trim().lowercase().replace(Regex("\\s+"), " ")

  private fun key(password: String, name: String, salt: ByteArray): SecretKeySpec {
    val secret = (password.trim() + "\u0000" + clean(name)).toCharArray()
    val f = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
    return SecretKeySpec(f.generateSecret(PBEKeySpec(secret, salt, ROUNDS, 256)).encoded, "AES")
  }

  fun seal(password: String, name: String, note: String): String {
    return try {
      if (password.trim().length < 12 || clean(name).length < 3) return JSONObject().put("ok", false).put("error", "Use a password of at least 12 characters and your full name.").toString()
      val salt = ByteArray(16).also { rnd.nextBytes(it) }
      val iv = ByteArray(12).also { rnd.nextBytes(it) }
      val c = Cipher.getInstance("AES/GCM/NoPadding")
      c.init(Cipher.ENCRYPT_MODE, key(password, name, salt), GCMParameterSpec(128, iv))
      val body = JSONObject().put("v", 1).put("name", name.trim()).put("note", note.take(200)).toString()
      val blob = Base64.encodeToString(salt + iv + c.doFinal(body.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP or Base64.URL_SAFE)
      JSONObject().put("ok", true).put("blob", blob).toString()
    } catch (e: Throwable) {
      JSONObject().put("ok", false).put("error", "Could not seal that.").toString()
    }
  }

  /** The sealed record's name when the password and name are right, otherwise ok=false (no hint which part was wrong). */
  fun open(password: String, name: String, blob: String): String {
    return try {
      val raw = Base64.decode(blob.trim(), Base64.NO_WRAP or Base64.URL_SAFE)
      if (raw.size < 16 + 12 + 17) return JSONObject().put("ok", false).toString()
      val c = Cipher.getInstance("AES/GCM/NoPadding")
      c.init(Cipher.DECRYPT_MODE, key(password, name, raw.copyOfRange(0, 16)), GCMParameterSpec(128, raw, 16, 12))
      val o = JSONObject(String(c.doFinal(raw, 28, raw.size - 28), Charsets.UTF_8))
      JSONObject().put("ok", o.optInt("v") == 1).put("name", o.optString("name")).toString()
    } catch (e: Throwable) {
      JSONObject().put("ok", false).toString()
    }
  }
}

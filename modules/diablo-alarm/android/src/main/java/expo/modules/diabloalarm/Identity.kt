package expo.modules.diabloalarm

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.security.spec.X509EncodedKeySpec

/**
 * This Diablo's signing identity: an EC (P-256) key pair kept in the Android Keystore, so the private key never leaves
 * the phone. What Diablo shares is signed with it; others check the signature with the public key.
 */
object Identity {
  private const val ALIAS = "diablo.identity.v1"
  private const val FLAGS = Base64.NO_WRAP

  private fun entry(): KeyStore.PrivateKeyEntry {
    val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    if (!ks.containsAlias(ALIAS)) {
      val g = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore")
      g.initialize(
        KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
          .setDigests(KeyProperties.DIGEST_SHA256)
          .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
          .build()
      )
      g.generateKeyPair()
    }
    return ks.getEntry(ALIAS, null) as KeyStore.PrivateKeyEntry
  }

  /** {"ok":true,"key":"<public key, base64>"} */
  fun info(): String = try {
    JSONObject().put("ok", true).put("key", Base64.encodeToString(entry().certificate.publicKey.encoded, FLAGS)).toString()
  } catch (e: Throwable) {
    JSONObject().put("ok", false).put("error", "This phone could not make a signing key.").toString()
  }

  /** {"ok":true,"sig":"<base64>"} */
  fun sign(text: String): String = try {
    val s = Signature.getInstance("SHA256withECDSA")
    s.initSign(entry().privateKey)
    s.update(text.toByteArray(Charsets.UTF_8))
    JSONObject().put("ok", true).put("sig", Base64.encodeToString(s.sign(), FLAGS)).toString()
  } catch (e: Throwable) {
    JSONObject().put("ok", false).put("error", "Could not sign.").toString()
  }

  /** {"ok":true,"valid":true|false}: whether sig is a good signature of text by the public key. */
  fun verify(pub: String, text: String, sig: String): String = try {
    val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(Base64.decode(pub, FLAGS)))
    val s = Signature.getInstance("SHA256withECDSA")
    s.initVerify(key)
    s.update(text.toByteArray(Charsets.UTF_8))
    JSONObject().put("ok", true).put("valid", s.verify(Base64.decode(sig, FLAGS))).toString()
  } catch (e: Throwable) {
    JSONObject().put("ok", true).put("valid", false).toString()
  }

  fun fingerprint(pub: String): String = MessageDigest.getInstance("SHA-256").digest(pub.toByteArray(Charsets.UTF_8)).take(6).joinToString("") { "%02x".format(it) }
}

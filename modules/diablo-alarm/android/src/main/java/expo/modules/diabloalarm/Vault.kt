package expo.modules.diabloalarm

import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * A private place for files, locked with a password the person chooses. Each file is encrypted with AES-256-GCM in 1 MB pieces;
 * the key comes from the password (PBKDF2) and only lives in memory while the vault is open. There is no way to recover a forgotten password.
 */
object Vault {
  private val rnd = SecureRandom()
  @Volatile private var key: SecretKeySpec? = null
  @Volatile private var lastUse = 0L
  private const val AUTO_LOCK_MS = 5 * 60 * 1000L
  private const val CHUNK = 1024 * 1024

  // One change to the vault at a time: each change reads the whole list, edits it and saves it back.
  private val lock = Any()

  private fun err(msg: String) = JSONObject().put("error", msg).toString()
  private fun dir() = File(PhoneControl.root, "Diablo vault")
  private fun saltFile() = File(dir(), "vault.salt")
  private fun indexFile() = File(dir(), "vault.index")

  private fun derive(pw: String, salt: ByteArray): SecretKeySpec {
    val f = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
    val k = f.generateSecret(PBEKeySpec(pw.toCharArray(), salt, 150_000, 256)).encoded
    return SecretKeySpec(k, "AES")
  }

  // ----- encrypted stream format: 8-byte nonce, then pieces of [4-byte length (top bit = last piece)][ciphertext + 16-byte tag] -----

  private fun iv(nonce: ByteArray, i: Int): ByteArray = ByteBuffer.allocate(12).put(nonce).putInt(i).array()

  private fun readFull(inp: InputStream, buf: ByteArray): Int {
    var got = 0
    while (got < buf.size) {
      val r = inp.read(buf, got, buf.size - got)
      if (r < 0) break
      got += r
    }
    return got
  }

  private fun encrypt(inp: InputStream, out: OutputStream, k: SecretKeySpec) {
    val nonce = ByteArray(8).also { rnd.nextBytes(it) }
    out.write(nonce)
    var cur = ByteArray(CHUNK)
    var nxt = ByteArray(CHUNK)
    var curN = readFull(inp, cur)
    var i = 0
    while (true) {
      val nxtN = if (curN == CHUNK) readFull(inp, nxt) else 0
      val last = nxtN == 0
      val c = Cipher.getInstance("AES/GCM/NoPadding")
      c.init(Cipher.ENCRYPT_MODE, k, GCMParameterSpec(128, iv(nonce, i)))
      c.updateAAD(byteArrayOf(if (last) 1 else 0))
      val enc = c.doFinal(cur, 0, curN)
      out.write(ByteBuffer.allocate(4).putInt(if (last) curN or Int.MIN_VALUE else curN).array())
      out.write(enc)
      if (last) break
      val t = cur; cur = nxt; nxt = t
      curN = nxtN
      i++
    }
  }

  /** Returns the number of bytes written, or throws if the data was changed or the key is wrong. */
  private fun decrypt(inp: InputStream, out: OutputStream?, k: SecretKeySpec): Long {
    val nonce = ByteArray(8)
    if (readFull(inp, nonce) != 8) throw java.io.IOException("short")
    var total = 0L
    var i = 0
    while (true) {
      val h = ByteArray(4)
      if (readFull(inp, h) != 4) throw java.io.IOException("cut off")
      val raw = ByteBuffer.wrap(h).int
      val last = raw < 0
      val n = raw and Int.MAX_VALUE
      if (n > CHUNK) throw java.io.IOException("bad")
      val enc = ByteArray(n + 16)
      if (readFull(inp, enc) != enc.size) throw java.io.IOException("cut off")
      val c = Cipher.getInstance("AES/GCM/NoPadding")
      c.init(Cipher.DECRYPT_MODE, k, GCMParameterSpec(128, iv(nonce, i)))
      c.updateAAD(byteArrayOf(if (last) 1 else 0))
      val plain = c.doFinal(enc)
      out?.write(plain)
      total += plain.size
      if (last) break
      i++
    }
    return total
  }

  private fun encryptBytes(b: ByteArray, k: SecretKeySpec): ByteArray {
    val o = ByteArrayOutputStream()
    encrypt(b.inputStream(), o, k)
    return o.toByteArray()
  }

  private fun decryptBytes(b: ByteArray, k: SecretKeySpec): ByteArray {
    val o = ByteArrayOutputStream()
    decrypt(b.inputStream(), o, k)
    return o.toByteArray()
  }

  // ----- the list of what is inside (itself encrypted) -----

  private fun loadIndex(k: SecretKeySpec): JSONArray = JSONArray(String(decryptBytes(indexFile().readBytes(), k), Charsets.UTF_8))

  private fun saveIndex(a: JSONArray, k: SecretKeySpec) {
    val tmp = File(dir(), "vault.index.tmp")
    tmp.writeBytes(encryptBytes(a.toString().toByteArray(Charsets.UTF_8), k))
    if (!tmp.renameTo(indexFile())) { indexFile().delete(); tmp.renameTo(indexFile()) }
  }

  private fun unlockedKey(): SecretKeySpec? {
    val k = key ?: return null
    if (System.currentTimeMillis() - lastUse > AUTO_LOCK_MS) { key = null; return null }
    lastUse = System.currentTimeMillis()
    return k
  }

  fun status(): String {
    val exists = saltFile().exists() && indexFile().exists()
    val open = key != null && System.currentTimeMillis() - lastUse <= AUTO_LOCK_MS
    return JSONObject().put("exists", exists).put("unlocked", exists && open).toString()
  }

  fun setup(pw: String): String = synchronized(lock) { setupLocked(pw) }

  private fun setupLocked(pw: String): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    if (pw.length < 6) return err("Use at least 6 characters for the vault password.")
    if (saltFile().exists() && indexFile().exists()) return err("The vault already exists.")
    return try {
      dir().mkdirs()
      val salt = ByteArray(16).also { rnd.nextBytes(it) }
      val k = derive(pw, salt)
      saltFile().writeBytes(salt)
      saveIndex(JSONArray(), k)
      key = k
      lastUse = System.currentTimeMillis()
      JSONObject().put("ok", true).toString()
    } catch (e: Throwable) {
      err("The vault could not be created.")
    }
  }

  fun unlock(pw: String): String = synchronized(lock) { unlockLocked(pw) }

  private fun unlockLocked(pw: String): String {
    if (!saltFile().exists() || !indexFile().exists()) return err("There is no vault yet.")
    return try {
      val k = derive(pw, saltFile().readBytes())
      loadIndex(k)
      key = k
      lastUse = System.currentTimeMillis()
      JSONObject().put("ok", true).toString()
    } catch (e: javax.crypto.AEADBadTagException) {
      err("wrong_password")
    } catch (e: Throwable) {
      err("The vault could not be opened.")
    }
  }

  fun lock() {
    key = null
  }

  fun list(): String {
    val k = unlockedKey() ?: return err("locked")
    return try {
      JSONObject().put("ok", true).put("items", loadIndex(k)).toString()
    } catch (e: Throwable) {
      err("The vault list could not be read.")
    }
  }

  private fun newId(): String = ByteArray(8).also { rnd.nextBytes(it) }.joinToString("") { "%02x".format(it) }

  /** Moves files (and the files inside folders) into the vault. Each one is checked before the original is removed. */
  fun add(pathsJson: String): String = synchronized(lock) { addLocked(pathsJson) }

  private fun addLocked(pathsJson: String): String {
    val k = unlockedKey() ?: return err("locked")
    val list = try { JSONArray(pathsJson) } catch (e: Exception) { return err("The list of files was not understood.") }
    val idx = try { loadIndex(k) } catch (e: Throwable) { return err("The vault list could not be read.") }
    var added = 0
    var failed = 0
    val dirsToClean = ArrayList<File>()
    fun put(f: File, name: String, from: String) {
      val id = newId()
      val blob = File(dir(), "$id.dvlt")
      try {
        f.inputStream().use { ins -> blob.outputStream().buffered().use { encrypt(ins, it, k) } }
        val size = blob.inputStream().buffered().use { decrypt(it, null, k) }
        if (size != f.length()) throw java.io.IOException("check failed")
        idx.put(JSONObject().put("id", id).put("name", name).put("size", size).put("from", from).put("added", System.currentTimeMillis()))
        try {
          saveIndex(idx, k)
        } catch (e: Throwable) {
          idx.remove(idx.length() - 1)
          throw e
        }
        if (!f.delete()) { /* the copy is safe in the vault; the original stays */ }
        added++
      } catch (e: Throwable) {
        blob.delete()
        failed++
      }
    }
    for (i in 0 until list.length()) {
      val top = PhoneControl.safe(list.optString(i)) ?: continue
      if (!top.exists() || top.path.startsWith(dir().path)) continue
      val from = PhoneControl.relOf(top.parentFile ?: PhoneControl.root)
      if (top.isFile) put(top, top.name, from)
      else {
        dirsToClean.add(top)
        top.walkTopDown().filter { it.isFile }.forEach { put(it, top.name + "/" + it.relativeTo(top).path.replace('\\', '/'), from) }
      }
    }
    // leave a folder behind only if something in it could not be moved
    for (d in dirsToClean) d.walkBottomUp().filter { it.isDirectory && it.list().isNullOrEmpty() }.forEach { it.delete() }
    return JSONObject().put("ok", true).put("added", added).put("failed", failed).toString()
  }

  /** Takes files out of the vault: to a folder you choose, or back where they came from when destination is empty. */
  fun extract(idsJson: String, dest: String): String = synchronized(lock) { extractLocked(idsJson, dest) }

  private fun extractLocked(idsJson: String, dest: String): String {
    val k = unlockedKey() ?: return err("locked")
    val ids = try { JSONArray(idsJson) } catch (e: Exception) { return err("The list was not understood.") }
    val want = HashSet<String>()
    for (i in 0 until ids.length()) want.add(ids.optString(i))
    val idx = try { loadIndex(k) } catch (e: Throwable) { return err("The vault list could not be read.") }
    val keep = JSONArray()
    var done = 0
    var failed = 0
    for (i in 0 until idx.length()) {
      val e = idx.getJSONObject(i)
      if (e.getString("id") !in want) { keep.put(e); continue }
      val folder = PhoneControl.safe(if (dest.isNotBlank()) dest else e.optString("from", "")) ?: PhoneControl.safe("Download")
      if (folder == null) { keep.put(e); failed++; continue }
      folder.mkdirs()
      val rel = e.getString("name")
      val parts = rel.split('/')
      val sub = if (parts.size > 1) File(folder, parts.dropLast(1).joinToString("/")) else folder
      val canon = folder.canonicalPath
      val subOk = try { sub.canonicalPath.let { it == canon || it.startsWith("$canon/") } } catch (x: Exception) { false }
      if (!subOk) { keep.put(e); failed++; continue }
      sub.mkdirs()
      val target = PhoneControl.uniqueTarget(sub, parts.last())
      val blob = File(dir(), e.getString("id") + ".dvlt")
      try {
        blob.inputStream().buffered().use { ins -> target.outputStream().buffered().use { decrypt(ins, it, k) } }
        blob.delete()
        done++
      } catch (x: Throwable) {
        target.delete()
        keep.put(e)
        failed++
      }
    }
    saveIndex(keep, k)
    return JSONObject().put("ok", true).put("done", done).put("failed", failed).toString()
  }

  fun delete(idsJson: String): String = synchronized(lock) { deleteLocked(idsJson) }

  private fun deleteLocked(idsJson: String): String {
    val k = unlockedKey() ?: return err("locked")
    val ids = try { JSONArray(idsJson) } catch (e: Exception) { return err("The list was not understood.") }
    val want = HashSet<String>()
    for (i in 0 until ids.length()) want.add(ids.optString(i))
    val idx = try { loadIndex(k) } catch (e: Throwable) { return err("The vault list could not be read.") }
    val keep = JSONArray()
    var n = 0
    for (i in 0 until idx.length()) {
      val e = idx.getJSONObject(i)
      if (e.getString("id") in want) { File(dir(), e.getString("id") + ".dvlt").delete(); n++ } else keep.put(e)
    }
    saveIndex(keep, k)
    return JSONObject().put("ok", true).put("deleted", n).toString()
  }

  /** A quick look at a picture or a short text file without taking it out of the vault. */
  fun peek(id: String): String = synchronized(lock) { peekLocked(id) }

  private fun peekLocked(id: String): String {
    val k = unlockedKey() ?: return err("locked")
    var found: JSONObject? = null
    try {
      val idx = loadIndex(k)
      for (i in 0 until idx.length()) if (idx.getJSONObject(i).getString("id") == id) found = idx.getJSONObject(i)
    } catch (x: Throwable) {
      found = null
    }
    val e: JSONObject = found ?: return err("That file is not in the vault.")
    val name = e.getString("name").lowercase()
    val size = e.optLong("size")
    val isImg = name.matches(Regex(".*\\.(jpg|jpeg|png|gif|webp|bmp)$"))
    val isTxt = name.matches(Regex(".*\\.(txt|md|csv|json|log)$"))
    if (!(isImg && size <= 10L * 1024 * 1024) && !(isTxt && size <= 200L * 1024)) return err("This file is too big or not a type that can be previewed. Take it out to open it.")
    return try {
      val o = ByteArrayOutputStream()
      File(dir(), id + ".dvlt").inputStream().buffered().use { decrypt(it, o, k) }
      if (isImg) {
        val mime = when (name.substringAfterLast('.')) { "png" -> "image/png"; "gif" -> "image/gif"; "webp" -> "image/webp"; "bmp" -> "image/bmp"; else -> "image/jpeg" }
        JSONObject().put("ok", true).put("kind", "image").put("uri", "data:$mime;base64," + Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP)).toString()
      } else {
        JSONObject().put("ok", true).put("kind", "text").put("text", String(o.toByteArray(), Charsets.UTF_8)).toString()
      }
    } catch (x: Throwable) {
      err("That file could not be opened.")
    }
  }
}

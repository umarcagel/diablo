package expo.modules.diabloalarm

import net.lingala.zip4j.ZipFile
import net.lingala.zip4j.model.ZipParameters
import net.lingala.zip4j.model.enums.AesKeyStrength
import net.lingala.zip4j.model.enums.EncryptionMethod
import org.apache.commons.compress.PasswordRequiredException
import org.apache.commons.compress.archivers.sevenz.SevenZFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream

/** Opens .zip (also password-protected), .7z and .rar (older RAR4 format) files, and makes password-protected zips. Never overwrites. */
object ArchiveTools {
  private fun err(msg: String) = JSONObject().put("error", msg).toString()
  private const val MAX_FILES = 100_000
  private const val MAX_BYTES = 12L * 1024 * 1024 * 1024

  /** What an unzip in progress looks like from outside (read by the app about three times a second). */
  private object Live {
    @Volatile var running = false
    @Volatile var cancel = false
    @Volatile var done = 0L
    @Volatile var total = 0L
    @Volatile var files = 0
    @Volatile var current = ""
  }
  private class Cancelled : Exception()
  fun progress(): String = JSONObject().put("state", if (Live.running) "running" else "idle").put("kind", "unzip").put("total", Live.total).put("done", Live.done).put("files", Live.files).put("current", Live.current).toString()
  fun cancelUnpack(): String { Live.cancel = true; return JSONObject().put("ok", true).toString() }

  private class Sink(val out: File) {
    val canon: String = out.canonicalPath
    private var sinceCheck = 0L
    private fun spaceLeft(): Boolean = try { android.os.StatFs(out.path).availableBytes > 500L * 1024 * 1024 } catch (e: Exception) { true }
    var count = 0
    var bytes = 0L
    private fun clean(name: String) = name.replace('\\', '/').trimStart('/')
    fun target(name: String): File? {
      val clean = name.replace('\\', '/').trimStart('/')
      if (clean.isEmpty()) return null
      val t = File(out, clean)
      // Names like ../../x must never land outside the new folder.
      val c = try { t.canonicalPath } catch (e: Exception) { return null }
      return if (c == canon || c.startsWith("$canon/")) t else null
    }
    fun write(name: String, dir: Boolean, src: () -> InputStream) {
      val t = target(name) ?: return
      if (Live.cancel) throw Cancelled()
      if (dir) { t.mkdirs(); return }
      Live.current = clean(name).substringAfterLast('/')
      if (count >= MAX_FILES) throw IllegalStateException("too many")
      if (!spaceLeft()) throw IllegalStateException("no space")
      t.parentFile?.mkdirs()
      src().use { ins ->
        FileOutputStream(t).use { o ->
          val buf = ByteArray(65536)
          while (true) {
            val n = ins.read(buf)
            if (n < 0) break
            o.write(buf, 0, n)
            bytes += n
            Live.done = bytes
            if (Live.cancel) throw Cancelled()
            sinceCheck += n
            if (bytes > MAX_BYTES) throw IllegalStateException("too big")
            if (sinceCheck > 32L * 1024 * 1024) { sinceCheck = 0; if (!spaceLeft()) throw IllegalStateException("no space") }
          }
        }
      }
      count++
      Live.files = count
    }
  }

  fun unpack(path: String, password: String): String = unpackSome(path, password, null)

  /** Opens the whole archive, or only the entries named in `only` (a name matches itself and, for a folder, everything inside it). */
  fun unpackSome(path: String, password: String, only: List<String>?): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    val src = PhoneControl.safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!src.isFile) return err("That is not a file.")
    val ext = src.extension.lowercase()
    if (ext != "zip" && ext != "7z" && ext != "rar") return err("Only .zip, .7z and .rar files can be opened here.")
    val parent = src.parentFile ?: PhoneControl.root
    val out = PhoneControl.uniqueTarget(parent, src.nameWithoutExtension)
    out.mkdirs()
    val sink = Sink(out)
    Live.cancel = false; Live.done = 0; Live.total = 0; Live.files = 0; Live.current = ""; Live.running = true
    val want: (String) -> Boolean = { n ->
      only == null || only.any { sel -> val c = sel.trimEnd('/'); n.trimEnd('/') == c || n.startsWith("$c/") }
    }
    var failure: String? = null
    try {
      when (ext) {
        "zip" -> unzip(src, password, sink, want)
        "7z" -> sevenZ(src, password, sink, want)
        else -> rar(src, password, sink, want)
      }
    } catch (e: Cancelled) {
      failure = "Unzip cancelled. Nothing was kept."
    } catch (e: NeedPassword) {
      failure = "password_needed"
    } catch (e: WrongPassword) {
      failure = "wrong_password"
    } catch (e: IllegalStateException) {
      failure = when (e.message) { "too many" -> "This archive holds too many files to open here."; "no space" -> "There is not enough free space on the phone to open this archive. Free up some space first."; else -> "This archive is too large to open here." }
    } catch (e: Throwable) {
      failure = if (e.javaClass.simpleName.contains("V5")) "This RAR file uses the newer RAR5 format, which Diablo cannot open yet." else "That archive could not be opened. It may be damaged."
    }
    Live.running = false
    if (failure != null) {
      try { out.deleteRecursively() } catch (e: Exception) { }
      return err(failure)
    }
    return JSONObject().put("ok", true).put("path", PhoneControl.relOf(out)).put("files", sink.count).put("bytes", sink.bytes).toString()
  }

  private class NeedPassword : Exception()
  private class WrongPassword : Exception()

  private fun unzip(src: File, password: String, sink: Sink, want: (String) -> Boolean) {
    val z = ZipFile(src)
    if (z.isEncrypted) {
      if (password.isEmpty()) throw NeedPassword()
      z.setPassword(password.toCharArray())
    }
    Live.total = z.fileHeaders.filter { want(it.fileName) && !it.isDirectory }.sumOf { it.uncompressedSize }
    try {
      for (h in z.fileHeaders) { if (want(h.fileName)) sink.write(h.fileName, h.isDirectory) { z.getInputStream(h) } }
    } catch (e: net.lingala.zip4j.exception.ZipException) {
      if (e.type == net.lingala.zip4j.exception.ZipException.Type.WRONG_PASSWORD) throw WrongPassword()
      throw e
    }
  }

  private fun sevenZ(src: File, password: String, sink: Sink, want: (String) -> Boolean) {
    val sz = try {
      if (password.isEmpty()) SevenZFile(src) else SevenZFile(src, password.toCharArray())
    } catch (e: PasswordRequiredException) {
      throw NeedPassword()
    } catch (e: java.io.IOException) {
      if (password.isNotEmpty()) throw WrongPassword()
      throw e
    }
    sz.use { arc ->
      try { Live.total = arc.entries.filter { want(it.name) && !it.isDirectory }.sumOf { it.size } } catch (x: Exception) { }
      while (true) {
        val e = arc.nextEntry ?: break
        if (!want(e.name)) continue
        try {
          sink.write(e.name, e.isDirectory) {
            object : InputStream() {
              override fun read(): Int {
                val b = ByteArray(1)
                return if (arc.read(b) <= 0) -1 else b[0].toInt() and 0xff
              }
              override fun read(b: ByteArray, off: Int, len: Int): Int = arc.read(b, off, len)
            }
          }
        } catch (x: java.io.IOException) {
          if (password.isNotEmpty()) throw WrongPassword()
          throw x
        }
      }
    }
  }

  private fun rar(src: File, password: String, sink: Sink, want: (String) -> Boolean) {
    val a = try {
      if (password.isEmpty()) com.github.junrar.Archive(src) else com.github.junrar.Archive(src, password)
    } catch (e: Exception) {
      // With a password given, failing to open at all almost always means the password was wrong (encrypted file names).
      if (password.isNotEmpty() && !e.javaClass.simpleName.contains("V5")) throw WrongPassword()
      throw e
    }
    a.use { arc ->
      if (arc.mainHeader?.isEncrypted == true && password.isEmpty()) throw NeedPassword()
      for (h in arc.fileHeaders) {
        if (!want(h.fileName)) continue
        if (h.isEncrypted && password.isEmpty()) throw NeedPassword()
        try {
          sink.write(h.fileName, h.isDirectory) { arc.getInputStream(h) }
        } catch (x: IllegalStateException) {
          throw x
        } catch (x: Exception) {
          // junrar reports a wrong password as a checksum or read error, not as its own error.
          if (password.isNotEmpty() && (h.isEncrypted || arc.mainHeader?.isEncrypted == true)) throw WrongPassword()
          throw x
        }
      }
    }
  }

  /** The entries inside an archive, without opening them: [{name, size, dir}]. */
  fun list(path: String, password: String): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    val src = PhoneControl.safe(path) ?: return err("That file is not available to Diablo AI.")
    if (!src.isFile) return err("That is not a file.")
    val ext = src.extension.lowercase()
    val arr = JSONArray()
    var total = 0
    fun add(name: String, size: Long, dir: Boolean) {
      total++
      if (arr.length() < 20000) arr.put(JSONObject().put("name", name.replace('\\', '/').trimEnd('/')).put("size", if (dir) 0L else size).put("dir", dir))
    }
    try {
      when (ext) {
        "zip" -> {
          val z = ZipFile(src)
          if (z.isEncrypted && password.isNotEmpty()) z.setPassword(password.toCharArray())
          for (h in z.fileHeaders) add(h.fileName, h.uncompressedSize, h.isDirectory)
        }
        "7z" -> {
          val sz = if (password.isEmpty()) SevenZFile(src) else SevenZFile(src, password.toCharArray())
          sz.use { a -> for (e in a.entries) add(e.name, e.size, e.isDirectory) }
        }
        "rar" -> {
          val a = if (password.isEmpty()) com.github.junrar.Archive(src) else com.github.junrar.Archive(src, password)
          a.use { arc ->
            if (arc.mainHeader?.isEncrypted == true && password.isEmpty()) throw NeedPassword()
            for (h in arc.fileHeaders) add(h.fileName, h.fullUnpackSize, h.isDirectory)
          }
        }
        else -> return err("Only .zip, .7z and .rar files can be opened here.")
      }
    } catch (e: NeedPassword) {
      return err("password_needed")
    } catch (e: PasswordRequiredException) {
      return err("password_needed")
    } catch (e: Throwable) {
      return err(if (e.javaClass.simpleName.contains("V5")) "This RAR file uses the newer RAR5 format, which Diablo cannot open yet." else if (password.isNotEmpty()) "wrong_password" else "That archive could not be read. It may be damaged.")
    }
    return JSONObject().put("ok", true).put("entries", arr).put("total", total).toString()
  }

  /** Makes one new .7z (no password) next to the first file. */
  fun sevenZip(pathsJson: String, name: String): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    val list = try { JSONArray(pathsJson) } catch (e: Exception) { return err("The list of files was not understood.") }
    val srcs = ArrayList<File>()
    for (i in 0 until list.length()) { val f = PhoneControl.safe(list.optString(i)) ?: continue; if (f.exists()) srcs.add(f) }
    if (srcs.isEmpty()) return err("There is nothing to compress.")
    val base = name.trim().ifEmpty { if (srcs.size == 1) srcs[0].nameWithoutExtension else "Archive" }.removeSuffix(".7z").replace("/", "_")
    val out = PhoneControl.uniqueTarget(srcs[0].parentFile ?: PhoneControl.root, "$base.7z")
    var files = 0
    return try {
      org.apache.commons.compress.archivers.sevenz.SevenZOutputFile(out).use { o ->
        fun add(f: File, prefix: String) {
          val entryName = prefix + f.name
          if (f.isDirectory) {
            o.putArchiveEntry(o.createArchiveEntry(f, "$entryName/"))
            o.closeArchiveEntry()
            for (k in f.listFiles() ?: emptyArray()) add(k, "$entryName/")
          } else {
            if (f.canonicalPath == out.canonicalPath) return
            o.putArchiveEntry(o.createArchiveEntry(f, entryName))
            f.inputStream().use { i ->
              val buf = ByteArray(64 * 1024)
              while (true) { val n = i.read(buf); if (n < 0) break; o.write(buf, 0, n) }
            }
            o.closeArchiveEntry()
            files++
          }
        }
        for (f in srcs) add(f, "")
      }
      JSONObject().put("ok", true).put("path", PhoneControl.relOf(out)).put("files", files).toString()
    } catch (e: Throwable) {
      try { out.delete() } catch (x: Exception) { }
      err("The 7z file could not be made. There may not be enough space.")
    }
  }

  /** Makes one new password-protected .zip (AES-256) next to the first file. */
  fun zipProtected(pathsJson: String, name: String, password: String): String {
    if (!PhoneControl.hasAllFiles()) return err("needs_all_files")
    if (password.length < 4) return err("The password needs at least 4 characters.")
    val list = try { JSONArray(pathsJson) } catch (e: Exception) { return err("The list of files was not understood.") }
    val srcs = ArrayList<File>()
    for (i in 0 until list.length()) { val f = PhoneControl.safe(list.optString(i)) ?: continue; if (f.exists()) srcs.add(f) }
    if (srcs.isEmpty()) return err("There is nothing to zip.")
    val base = name.trim().ifEmpty { if (srcs.size == 1) srcs[0].nameWithoutExtension else "Protected" }.removeSuffix(".zip").replace("/", "_")
    val out = PhoneControl.uniqueTarget(srcs[0].parentFile ?: PhoneControl.root, "$base.zip")
    return try {
      val params = ZipParameters().apply {
        isEncryptFiles = true
        encryptionMethod = EncryptionMethod.AES
        aesKeyStrength = AesKeyStrength.KEY_STRENGTH_256
      }
      val z = ZipFile(out, password.toCharArray())
      for (f in srcs) if (f.isDirectory) z.addFolder(f, params) else z.addFile(f, params)
      JSONObject().put("ok", true).put("path", PhoneControl.relOf(out)).put("files", srcs.size).toString()
    } catch (e: Throwable) {
      try { out.delete() } catch (x: Exception) { }
      err("The protected zip could not be made.")
    }
  }
}

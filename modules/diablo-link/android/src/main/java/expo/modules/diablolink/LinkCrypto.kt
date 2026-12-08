package expo.modules.diablolink

import java.io.EOFException
import java.io.InputStream
import java.io.OutputStream
import java.nio.ByteBuffer
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** Every message between two paired phones is cut into frames and each frame is sealed with AES-256-GCM. Nothing is ever sent in the clear. */
object LinkCrypto {
  const val FRAME = 65536

  /** A fresh key for every connection, from the shared secret and a random salt. */
  fun key(secret: ByteArray, salt: ByteArray): ByteArray {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(secret, "HmacSHA256"))
    mac.update("diablo-link-v1".toByteArray())
    return mac.doFinal(salt)
  }
}

private fun nonce(dir: Int, counter: Long): ByteArray = ByteBuffer.allocate(12).putInt(dir).putLong(counter).array()

class FrameWriter(private val out: OutputStream, key: ByteArray, private val dir: Int) {
  private val sk = SecretKeySpec(key, "AES")
  private var counter = 0L

  fun write(data: ByteArray, off: Int = 0, len: Int = data.size) {
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.ENCRYPT_MODE, sk, GCMParameterSpec(128, nonce(dir, counter++)))
    val ct = c.doFinal(data, off, len)
    out.write(ByteBuffer.allocate(4).putInt(ct.size).array())
    out.write(ct)
  }

  /** An empty frame marks the end of a message. */
  fun end() {
    write(ByteArray(0))
    out.flush()
  }

  fun stream(input: InputStream, onBytes: (Int) -> Unit) {
    val buf = ByteArray(LinkCrypto.FRAME)
    while (true) {
      val n = input.read(buf)
      if (n < 0) break
      if (n == 0) continue
      write(buf, 0, n)
      onBytes(n)
    }
  }
}

class FrameReader(private val inp: InputStream, key: ByteArray, private val dir: Int) {
  private val sk = SecretKeySpec(key, "AES")
  private var counter = 0L

  private fun readFully(n: Int): ByteArray {
    val b = ByteArray(n)
    var got = 0
    while (got < n) {
      val r = inp.read(b, got, n - got)
      if (r < 0) throw EOFException("The other phone closed the connection.")
      got += r
    }
    return b
  }

  /** The next frame's plain bytes. An empty array means the message has ended. A bad or tampered frame throws. */
  fun read(): ByteArray {
    val len = ByteBuffer.wrap(readFully(4)).int
    if (len < 16 || len > LinkCrypto.FRAME + 16) throw IllegalStateException("Bad data from the other phone.")
    val ct = readFully(len)
    val c = Cipher.getInstance("AES/GCM/NoPadding")
    c.init(Cipher.DECRYPT_MODE, sk, GCMParameterSpec(128, nonce(dir, counter++)))
    return c.doFinal(ct)
  }

  fun stream(output: OutputStream, onBytes: (Int) -> Unit) {
    while (true) {
      val b = read()
      if (b.isEmpty()) break
      output.write(b)
      onBytes(b.size)
    }
  }
}

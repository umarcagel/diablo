package expo.modules.diablolink

import android.content.Context
import android.util.Base64
import org.json.JSONObject
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.X509EncodedKeySpec
import javax.crypto.KeyAgreement

/**
 * Pairs again with a phone that was already paired, when the saved key no longer works (one phone was reinstalled or unpaired the other).
 * The two phones agree a new key (ECDH) and each shows the same 6-digit code; the user checks the codes match and taps Reconnect on both, so a
 * stranger on the same Wi-Fi cannot slip in. Nothing else is kept or lost: the waiting list and history stay as they were.
 */
object LinkReconnect {
  const val REC_PID = "ffffffffffffffff"
  /** Only frames the channel; the security comes from the matching codes the user compares. */
  val recSecret: ByteArray = MessageDigest.getInstance("SHA-256").digest("diablo-reconnect-framing-v1".toByteArray())
  private const val EXPIRE_MS = 5L * 60 * 1000

  private class In(val name: String, val secret: ByteArray, val sas: String, val host: String, val port: Int, val created: Long, var state: String)
  private class Out(val secret: ByteArray, val sas: String, val host: String, val port: Int, val name: String)
  private val incoming = HashMap<String, In>()
  private val outgoing = HashMap<String, Out>()

  private fun sha(vararg parts: ByteArray): ByteArray { val m = MessageDigest.getInstance("SHA-256"); parts.forEach { m.update(it) }; return m.digest() }
  private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)

  private fun derive(priv: PrivateKey, otherPub: ByteArray): ByteArray {
    val pub = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(otherPub))
    val ka = KeyAgreement.getInstance("ECDH")
    ka.init(priv)
    ka.doPhase(pub, true)
    return ka.generateSecret()
  }
  private fun secretOf(shared: ByteArray) = sha("diablo-rec-secret-v1".toByteArray(), shared)
  private fun sasOf(pubA: ByteArray, pubB: ByteArray, shared: ByteArray): String {
    val d = sha("diablo-sas-v1".toByteArray(), pubA, pubB, shared)
    val n = ((d[0].toLong() and 0xff) shl 24 or ((d[1].toLong() and 0xff) shl 16) or ((d[2].toLong() and 0xff) shl 8) or (d[3].toLong() and 0xff)) % 1000000L
    return "%06d".format(n)
  }
  private fun spaced(s: String) = s.substring(0, 3) + " " + s.substring(3)

  // ---- The phone that is asked (answers on the shared channel) ----
  fun serve(ctx: Context, h: JSONObject, host: String, r: FrameReader, w: FrameWriter) {
    try { while (r.read().isNotEmpty()) { } } catch (e: Exception) { return }
    fun reply(o: JSONObject) { w.write(o.toString().toByteArray()); w.end() }
    val pid = h.optString("pid")
    if (!Regex("^[0-9a-f]{16}$").matches(pid) || pid == REC_PID || pid == "0000000000000000") { reply(JSONObject().put("ok", false).put("error", "Bad request.")); return }
    when (h.optString("op")) {
      "rec" -> {
        synchronized(incoming) {
          val now = System.currentTimeMillis()
          incoming.entries.removeAll { now - it.value.created > EXPIRE_MS }
          if (incoming.size >= 5 && !incoming.containsKey(pid)) { reply(JSONObject().put("ok", false).put("error", "Too many requests. Try again in a few minutes.")); return }
          val pubA = try { Base64.decode(h.optString("pub"), Base64.NO_WRAP) } catch (e: Exception) { null }
          if (pubA == null || pubA.size > 200) { reply(JSONObject().put("ok", false).put("error", "Bad request.")); return }
          val kp = KeyPairGenerator.getInstance("EC").also { it.initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
          val pubB = kp.public.encoded
          val shared = try { derive(kp.private, pubA) } catch (e: Exception) { reply(JSONObject().put("ok", false).put("error", "Bad key.")); return }
          val name = h.optString("name", "Phone").take(40).ifBlank { "Phone" }
          val sas = sasOf(pubA, pubB, shared)
          incoming[pid] = In(name, secretOf(shared), sas, host, h.optInt("port", LinkServer.TCP_PORT), now, "waiting")
          Inbox.add(JSONObject().put("kind", "reconnect").put("title", name).put("text", sas).put("pid", pid))
          Arrivals.alert(ctx, "$name wants to reconnect", "Open Diablo and check the code ${spaced(sas)} matches.")
          reply(JSONObject().put("ok", true).put("pub", b64(pubB)).put("name", LinkConfig.name()))
        }
      }
      "recpoll" -> {
        val st = synchronized(incoming) { incoming[pid]?.takeIf { System.currentTimeMillis() - it.created <= EXPIRE_MS }?.state ?: "none" }
        reply(JSONObject().put("ok", true).put("state", st))
      }
      else -> reply(JSONObject().put("ok", false).put("error", "Unknown request."))
    }
  }

  /** The user answered the card on this phone. */
  fun approve(ctx: Context, pid: String, yes: Boolean): Boolean {
    val req = synchronized(incoming) { incoming[pid] } ?: return false
    if (System.currentTimeMillis() - req.created > EXPIRE_MS) return false
    if (!yes) { req.state = "denied"; return true }
    LinkConfig.addPeer(pid, req.secret, LinkConfig.peerName(pid).ifBlank { req.name })
    LinkConfig.setHost(pid, req.host, req.port)
    req.state = "approved"
    LinkQueue.retry(ctx, "")
    return true
  }

  // ---- The phone that asks ----
  /** Finds the other phone and asks to reconnect. Returns the code to compare. */
  fun start(ctx: Context, pid: String): JSONObject {
    val peerName = LinkConfig.peerName(pid)
    val kp = KeyPairGenerator.getInstance("EC").also { it.initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    val pubA = kp.public.encoded
    val tried = HashSet<String>()
    val cands = ArrayList<Pair<String, Int>>()
    if (LinkConfig.hostOf(pid).isNotBlank()) cands.add(Pair(LinkConfig.hostOf(pid), LinkConfig.portOf(pid)))
    fun tryAll(): JSONObject? {
      for ((host, port) in cands.toList()) {
        if (!tried.add("$host:$port")) continue
        val hdr = JSONObject().put("op", "rec").put("pid", pid).put("name", LinkConfig.name()).put("pub", b64(pubA)).put("port", LinkServer.port)
        val r = LinkClient.exchange(ctx, recSecret, REC_PID, host, port, hdr, "", "")
        if (!r.optBoolean("ok")) continue
        val pubB = try { Base64.decode(r.optString("pub"), Base64.NO_WRAP) } catch (e: Exception) { continue }
        val shared = try { derive(kp.private, pubB) } catch (e: Exception) { continue }
        val sas = sasOf(pubA, pubB, shared)
        val name = r.optString("name", peerName).ifBlank { peerName }
        synchronized(outgoing) { outgoing[pid] = Out(secretOf(shared), sas, host, port, name) }
        return JSONObject().put("ok", true).put("sas", sas).put("name", name)
      }
      return null
    }
    tryAll()?.let { return it }
    val found = LinkClient.discover()
    for (i in 0 until found.length()) { val d = found.getJSONObject(i); if (d.optString("name") == peerName) cands.add(0, Pair(d.getString("host"), d.getInt("port"))) else cands.add(Pair(d.getString("host"), d.getInt("port"))) }
    tryAll()?.let { return it }
    val scan = LinkClient.scan()
    for (i in 0 until scan.length()) { val d = scan.getJSONObject(i); cands.add(Pair(d.getString("host"), d.getInt("port"))) }
    tryAll()?.let { return it }
    return JSONObject().put("ok", false).put("error", "Could not find ${peerName.ifBlank { "the other phone" }}. Open Diablo there, on the same Wi-Fi or hotspot, and try again.")
  }

  /** After the user saw matching codes: waits for the other phone to tap Reconnect, then saves the new key. */
  fun wait(ctx: Context, pid: String): JSONObject {
    val out = synchronized(outgoing) { outgoing[pid] } ?: return JSONObject().put("ok", false).put("error", "Start again.")
    val deadline = System.currentTimeMillis() + EXPIRE_MS - 20000L
    while (System.currentTimeMillis() < deadline) {
      val r = LinkClient.exchange(ctx, recSecret, REC_PID, out.host, out.port, JSONObject().put("op", "recpoll").put("pid", pid), "", "")
      if (r.optBoolean("ok")) {
        when (r.optString("state")) {
          "approved" -> {
            LinkConfig.addPeer(pid, out.secret, LinkConfig.peerName(pid).ifBlank { out.name })
            LinkConfig.setHost(pid, out.host, out.port)
            synchronized(outgoing) { outgoing.remove(pid) }
            LinkQueue.retry(ctx, "")
            return JSONObject().put("ok", true)
          }
          "denied" -> return JSONObject().put("ok", false).put("error", "The other phone said no.")
          "none" -> return JSONObject().put("ok", false).put("error", "The other phone no longer has the request. Start again.")
        }
      }
      try { Thread.sleep(2000) } catch (e: InterruptedException) { break }
    }
    return JSONObject().put("ok", false).put("error", "The other phone did not answer in time. Start again.")
  }
}

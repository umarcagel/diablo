package expo.modules.diablolink

import android.content.Context
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.SecureRandom

/** The paired phones, this phone's name and the folders the other phone may browse. Kept in one small private file. */
object LinkConfig {
  private var file: File? = null
  private var data = JSONObject()
  @Volatile var ctxApp: Context? = null

  @Synchronized fun init(ctx: Context) {
    ctxApp = ctx.applicationContext
    if (file != null) return
    val f = File(ctx.filesDir, "link-config.json")
    file = f
    data = try { JSONObject(f.readText()) } catch (e: Exception) { JSONObject() }
    if (!data.has("name")) data.put("name", Build.MODEL ?: "My phone")
    if (!data.has("peers")) data.put("peers", JSONArray())
    if (!data.has("roots")) data.put("roots", JSONArray())
  }

  @Synchronized private fun save() {
    try { file?.writeText(data.toString()) } catch (e: Exception) {}
  }

  @Synchronized fun name(): String = data.optString("name", "My phone")
  @Synchronized fun setName(n: String) { data.put("name", n.trim().take(40).ifBlank { "My phone" }); save() }
  @Synchronized fun on(): Boolean = data.optBoolean("on", false)
  @Synchronized fun setOn(v: Boolean) { data.put("on", v); save() }

  @Synchronized fun roots(): List<String> {
    val a = data.optJSONArray("roots") ?: return emptyList()
    return (0 until a.length()).map { a.getString(it) }
  }
  @Synchronized fun setRoots(list: List<String>) {
    val a = JSONArray(); list.forEach { a.put(it) }
    data.put("roots", a); save()
  }

  @Synchronized private fun peerObj(pid: String): JSONObject? {
    val a = data.getJSONArray("peers")
    for (i in 0 until a.length()) if (a.getJSONObject(i).getString("pid") == pid) return a.getJSONObject(i)
    return null
  }
  @Synchronized fun secretFor(pid: String): ByteArray? = peerObj(pid)?.let { android.util.Base64.decode(it.getString("secret"), android.util.Base64.NO_WRAP) }
  @Synchronized fun peerName(pid: String): String = peerObj(pid)?.optString("name", "") ?: ""

  @Synchronized fun addPeer(pid: String, secret: ByteArray, name: String) {
    val a = data.getJSONArray("peers")
    val old = peerObj(pid)
    if (old != null) {
      old.put("secret", android.util.Base64.encodeToString(secret, android.util.Base64.NO_WRAP)); old.put("name", name)
    } else {
      a.put(JSONObject().put("pid", pid).put("name", name).put("secret", android.util.Base64.encodeToString(secret, android.util.Base64.NO_WRAP)))
    }
    save()
  }
  @Synchronized fun removePeer(pid: String) {
    val a = data.getJSONArray("peers")
    val n = JSONArray()
    for (i in 0 until a.length()) if (a.getJSONObject(i).getString("pid") != pid) n.put(a.getJSONObject(i))
    data.put("peers", n); save()
  }
  @Synchronized fun setPeerName(pid: String, name: String) { peerObj(pid)?.put("name", name.take(40)); save() }
  @Synchronized fun setHost(pid: String, host: String, port: Int) { peerObj(pid)?.let { it.put("host", host); it.put("port", port) }; save() }

  /** What the app may see: never the secrets. */
  @Synchronized fun publicJson(): String {
    val o = JSONObject().put("name", name()).put("on", on()).put("roots", JSONArray(roots()))
    val peers = JSONArray()
    val a = data.getJSONArray("peers")
    for (i in 0 until a.length()) {
      val p = a.getJSONObject(i)
      peers.put(JSONObject().put("pid", p.getString("pid")).put("name", p.optString("name")).put("host", p.optString("host")).put("port", p.optInt("port", 0)))
    }
    o.put("peers", peers)
    return o.toString()
  }

  fun randomHex(bytes: Int): String {
    val b = ByteArray(bytes); SecureRandom().nextBytes(b)
    return b.joinToString("") { "%02x".format(it) }
  }
}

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
    data = SafeFile.read(f) { JSONObject(it) } ?: JSONObject()
    if (!data.has("name")) data.put("name", Build.MODEL ?: "My phone")
    if (!data.has("peers")) data.put("peers", JSONArray())
    if (!data.has("roots")) data.put("roots", JSONArray())
    if (!data.has("pcs")) data.put("pcs", JSONArray())
    // Paired phones see the usual shared folders by default (set once; the person can change it).
    if (!data.optBoolean("rootsInit", false)) {
      if (roots().isEmpty()) setRootsLocked(DEFAULT_ROOTS)
      data.put("rootsInit", true)
      // Phones that were already paired stay connected from now on.
      if (data.getJSONArray("peers").length() > 0) data.put("on", true)
      save()
    }
  }

  val DEFAULT_ROOTS = listOf("/storage/emulated/0/Download", "/storage/emulated/0/Documents", "/storage/emulated/0/Pictures", "/storage/emulated/0/DCIM", "/storage/emulated/0/Movies", "/storage/emulated/0/Music")
  private fun setRootsLocked(list: List<String>) {
    val a = JSONArray(); list.forEach { a.put(it) }
    data.put("roots", a)
  }

  @Synchronized private fun save() {
    try { file?.let { SafeFile.write(it, data.toString()) } } catch (e: Exception) { LinkLog.problem("saving pairing", e) }
  }

  @Synchronized fun name(): String = data.optString("name", "My phone")
  @Synchronized fun setName(n: String) { data.put("name", n.trim().take(40).ifBlank { "My phone" }); save() }
  /** Received pictures, videos and music go to their own Diablo Link folders (on by default). */
  @Synchronized fun sort(): Boolean = data.optBoolean("sort", true)
  @Synchronized fun setSort(v: Boolean) { data.put("sort", v); save() }
  /** Always on while anything is paired. Only removing the last device (or pairing in progress) changes that. */
  @Synchronized fun on(): Boolean = data.optBoolean("on", false) || data.optJSONArray("peers")?.length().let { (it ?: 0) > 0 } || data.optJSONArray("pcs")?.length().let { (it ?: 0) > 0 }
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
  @Synchronized fun hostOf(pid: String): String = peerObj(pid)?.optString("host", "") ?: ""
  @Synchronized fun portOf(pid: String): Int = peerObj(pid)?.optInt("port", LinkServer.TCP_PORT) ?: LinkServer.TCP_PORT
  /** The Diablo version code the other phone reported (0 = an older Diablo that does not say, -1 = never asked). */
  @Synchronized fun peerIds(): List<String> { val a = data.getJSONArray("peers"); return (0 until a.length()).map { a.getJSONObject(it).getString("pid") } }
  @Synchronized fun peerVersion(pid: String): Int = peerObj(pid)?.optInt("v", -1) ?: -1
  @Synchronized fun peerVersionName(pid: String): String = peerObj(pid)?.optString("ver", "") ?: ""
  @Synchronized fun setPeerVersion(pid: String, v: Int, name: String) { peerObj(pid)?.let { it.put("v", v); it.put("ver", name) }; save() }
  @Synchronized fun peerName(pid: String): String = peerObj(pid)?.optString("name", "") ?: ""

  @Synchronized fun addPeer(pid: String, secret: ByteArray, name: String) {
    val a = data.getJSONArray("peers")
    val old = peerObj(pid)
    if (old != null) {
      old.put("secret", android.util.Base64.encodeToString(secret, android.util.Base64.NO_WRAP)); old.put("name", name)
    } else {
      a.put(JSONObject().put("pid", pid).put("name", name).put("secret", android.util.Base64.encodeToString(secret, android.util.Base64.NO_WRAP)))
    }
    data.put("on", true)
    save()
  }
  @Synchronized fun removePeer(pid: String) {
    val a = data.getJSONArray("peers")
    val n = JSONArray()
    for (i in 0 until a.length()) if (a.getJSONObject(i).getString("pid") != pid) n.put(a.getJSONObject(i))
    data.put("peers", n)
    updateOn()
    save()
  }

  /** Listening is on while at least one phone or PC is paired, and off when the last one is removed. */
  private fun updateOn() {
    data.put("on", data.getJSONArray("peers").length() > 0 || data.getJSONArray("pcs").length() > 0)
  }

  // ---- PCs: a browser that paired once with a PIN and is recognised by a secret kept in a cookie ----
  @Synchronized fun addPc(name: String, tokenHash: String): String {
    val id = randomHex(4)
    data.getJSONArray("pcs").put(JSONObject().put("id", id).put("name", name.take(40).ifBlank { "PC" }).put("hash", tokenHash).put("created", System.currentTimeMillis()).put("seen", System.currentTimeMillis()))
    data.put("on", true)
    save()
    return id
  }
  @Synchronized fun pcForHash(hash: String): String? {
    val a = data.getJSONArray("pcs")
    for (i in 0 until a.length()) {
      val o = a.getJSONObject(i)
      if (o.getString("hash") == hash) { o.put("seen", System.currentTimeMillis()); return o.getString("name") }
    }
    return null
  }
  @Synchronized fun removePc(id: String) {
    val a = data.getJSONArray("pcs")
    val n = JSONArray()
    for (i in 0 until a.length()) if (a.getJSONObject(i).getString("id") != id) n.put(a.getJSONObject(i))
    data.put("pcs", n)
    updateOn()
    save()
  }
  @Synchronized fun setPeerName(pid: String, name: String) { peerObj(pid)?.put("name", name.take(40)); save() }
  @Synchronized fun setHost(pid: String, host: String, port: Int) { peerObj(pid)?.let { it.put("host", host); it.put("port", port); it.put("hostAt", System.currentTimeMillis()) }; save() }
  /** Every time an authenticated device contacts us, remember where it came from (saves only when the address changed). */
  @Synchronized fun learnHost(pid: String, host: String) {
    if (!Regex("^\\d{1,3}(\\.\\d{1,3}){3}$").matches(host)) return
    val p = peerObj(pid) ?: return
    val changed = p.optString("host") != host
    p.put("host", host); p.put("hostAt", System.currentTimeMillis())
    if (p.optInt("port", 0) <= 0) p.put("port", LinkServer.TCP_PORT)
    if (changed) save()
  }
  /** Where each paired device was last seen, to share with other paired devices that lost it. */
  @Synchronized fun addrs(): JSONArray {
    val out = JSONArray(); val a = data.getJSONArray("peers")
    for (i in 0 until a.length()) { val p = a.getJSONObject(i); if (p.optString("host").isNotBlank()) out.put(JSONObject().put("pid", p.getString("pid")).put("host", p.optString("host")).put("port", p.optInt("port", LinkServer.TCP_PORT)).put("at", p.optLong("hostAt", 0))) }
    return out
  }
  @Synchronized fun peerPids(): List<String> { val a = data.getJSONArray("peers"); return (0 until a.length()).map { a.getJSONObject(it).getString("pid") } }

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
    val pcs = JSONArray()
    val pa = data.getJSONArray("pcs")
    for (i in 0 until pa.length()) {
      val p = pa.getJSONObject(i)
      pcs.put(JSONObject().put("id", p.getString("id")).put("name", p.optString("name")).put("seen", p.optLong("seen")))
    }
    o.put("pcs", pcs)
    o.put("sort", sort())
    return o.toString()
  }

  fun randomHex(bytes: Int): String {
    val b = ByteArray(bytes); SecureRandom().nextBytes(b)
    return b.joinToString("") { "%02x".format(it) }
  }
}

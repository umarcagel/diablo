package expo.modules.diablolink

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

/** Private phone-to-phone sharing: file/note/link transfer, ringing, and browsing the folders the user chose to share. */
class DiabloLinkModule : Module() {
  private fun ctx(): Context = (appContext.reactContext ?: throw IllegalStateException("The app is not ready yet.")).also { LinkConfig.init(it) }

  private fun service(action: String) {
    val c = ctx()
    ContextCompat.startForegroundService(c, Intent(c, LinkService::class.java).setAction(action))
  }

  private fun fail(msg: String) = JSONObject().put("ok", false).put("error", msg).toString()

  private fun pairSecret(code: String) = LinkServer.codeSecret(code)

  override fun definition() = ModuleDefinition {
    Name("DiabloLink")

    Function("config") { -> ctx(); LinkConfig.publicJson() }
    /** What is on the clipboard right now (Android only lets the app in front read it). */
    Function("clipboardText") { ->
      val c = ctx()
      try {
        val cm = c.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
        cm.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(c)?.toString() ?: ""
      } catch (e: Exception) { "" }
    }
    /** Adds a file to the send list (it is sent in the background, even days later). */
    AsyncFunction("queueFile") { pid: String, uri: String, name: String, size: Long, rel: String, mt: Long, tid: String ->
      val c = ctx()
      if (LinkConfig.secretFor(pid) == null) return@AsyncFunction fail("This phone is no longer paired.")
      val r = LinkQueue.addFile(c, pid, uri, name, size, rel, mt, tid)
      if (r.optBoolean("ok")) { LinkConfig.setOn(true); service(LinkService.ACTION_START); LinkQueue.start(c) }
      r.toString()
    }
    Function("queueItem") { pid: String, kind: String, title: String, text: String ->
      val c = ctx()
      if (LinkConfig.secretFor(pid) == null) return@Function fail("This phone is no longer paired.")
      val r = LinkQueue.addItem(c, pid, kind, title, text)
      LinkConfig.setOn(true); service(LinkService.ACTION_START); LinkQueue.start(c)
      r.toString()
    }
    Function("queueList") { -> LinkQueue.list(ctx()).toString() }
    Function("queueRemove") { id: String -> LinkQueue.remove(ctx(), id) }
    Function("takeTileRequest") { ->
      val sp = ctx().getSharedPreferences("diablo-tile", android.content.Context.MODE_PRIVATE)
      val t = sp.getLong("asked", 0L)
      if (t > 0L) sp.edit().remove("asked").apply()
      return@Function t > 0L && System.currentTimeMillis() - t < 60_000L
    }
    Function("queueRetry") { id: String -> LinkQueue.retry(ctx(), id) }
    Function("setSort") { on: Boolean -> ctx(); LinkConfig.setSort(on) }
    Function("setName") { name: String -> ctx(); LinkConfig.setName(name) }
    Function("setRoots") { json: String ->
      ctx()
      val a = JSONArray(json)
      LinkConfig.setRoots((0 until a.length()).map { a.getString(it) })
    }
    Function("removePeer") { pid: String -> val c = ctx(); LinkQueue.dropPeer(c, pid); LinkConfig.removePeer(pid) }
    Function("setPeerName") { pid: String, name: String -> ctx(); LinkConfig.setPeerName(pid, name) }
    /** A fresh pairing code like K7M29QPX, from the phone's secure random generator. */
    Function("randomCode") { ->
      val alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
      val r = java.security.SecureRandom()
      (1..8).map { alphabet[r.nextInt(alphabet.length)] }.joinToString("")
    }
    Function("localIp") { -> LinkClient.localIp() }

    /** Starts listening, and keeps listening until the person turns it off. */
    Function("start") { -> ctx(); LinkConfig.setOn(true); service(LinkService.ACTION_START) }
    Function("stop") { -> ctx(); service(LinkService.ACTION_STOP) }
    Function("status") { ->
      JSONObject().put("running", LinkServer.isRunning()).put("port", LinkServer.port).put("ringing", Ringer.ringing)
        .put("pairing", LinkServer.pairingActive()).put("pairingUntil", LinkServer.pairingUntil).toString()
    }

    /** For two minutes this phone accepts one new phone that knows the code. */
    Function("pairingStart") { code: String ->
      ctx()
      LinkServer.pairingSecret = pairSecret(code)
      LinkServer.pairingUntil = System.currentTimeMillis() + 120000
      service(LinkService.ACTION_START)
    }
    Function("pairingStop") { ->
      val c = ctx()
      LinkServer.pairingSecret = null
      if (!LinkConfig.on()) service(LinkService.ACTION_STOP)
    }

    AsyncFunction("discover") { -> LinkClient.discover().toString() }

    AsyncFunction("pairJoin") { host: String, port: Int, code: String, myName: String ->
      val c = ctx()
      val r = LinkClient.exchange(c, pairSecret(code), "0000000000000000", host, port, JSONObject().put("op", "pair").put("name", myName.take(40)), "", "")
      if (r.optBoolean("ok")) {
        val pid = r.getString("pid")
        LinkConfig.addPeer(pid, android.util.Base64.decode(r.getString("secret"), android.util.Base64.NO_WRAP), r.optString("name", "Phone"))
        LinkConfig.setHost(pid, host, port)
        r.remove("secret")
      }
      r.toString()
    }

    /** One request to a paired phone. */
    AsyncFunction("call") { pid: String, host: String, port: Int, header: String, bodyUri: String, saveTo: String ->
      val c = ctx()
      val secret = LinkConfig.secretFor(pid) ?: return@AsyncFunction fail("This phone is no longer paired.")
      val h = JSONObject(header)
      if (bodyUri.isNotBlank()) Xfer.begin(h.optString("name", "file"), h.optLong("size", 0), "send", LinkConfig.peerName(pid))
      try {
        LinkClient.exchange(c, secret, pid, host, port, h, bodyUri, saveTo).toString()
      } finally {
        if (bodyUri.isNotBlank()) Xfer.finish()
      }
    }

    /** Finds a paired phone on the network again (its address can change). Returns {host, port} or "". */
    AsyncFunction("find") { pid: String ->
      val c = ctx()
      val secret = LinkConfig.secretFor(pid) ?: return@AsyncFunction ""
      val list = LinkClient.discover()
      for (i in 0 until list.length()) {
        val d = list.getJSONObject(i)
        val r = LinkClient.exchange(c, secret, pid, d.getString("host"), d.getInt("port"), JSONObject().put("op", "hello"), "", "")
        if (r.optBoolean("ok")) {
          LinkConfig.setHost(pid, d.getString("host"), d.getInt("port"))
          return@AsyncFunction JSONObject().put("host", d.getString("host")).put("port", d.getInt("port")).toString()
        }
      }
      ""
    }

    /** A PIN for the user's PC. Returns {pin, port}. */
    Function("pcPairStart") { ->
      ctx(); service(LinkService.ACTION_START)
      val p = PcServer.newPin()
      JSONObject().put("pin", p).put("port", if (PcServer.port > 0) PcServer.port else PcServer.PORT).toString()
    }
    Function("pcPairStop") { ->
      PcServer.pin = null
      ctx()
      if (!LinkConfig.on()) service(LinkService.ACTION_STOP)
    }
    /** The phone scanned the QR code on a PC page: that browser is now paired. Returns its name or "". */
    Function("pcApprove") { token: String -> ctx(); PcServer.approve(token) ?: "" }
    Function("pcStatus") { ->
      JSONObject().put("port", PcServer.port).put("pairing", PcServer.pairingActive()).put("pairingUntil", PcServer.pinUntil).toString()
    }
    Function("removePc") { id: String ->
      ctx(); LinkConfig.removePc(id)
      if (!LinkConfig.on()) service(LinkService.ACTION_STOP)
    }
    /** Puts a note, link or file where the PC page can pick it up. */
    Function("outboxAdd") { kind: String, title: String, text: String, uri: String, size: Long ->
      val c = ctx()
      PcOutbox.add(c, JSONObject().put("kind", kind.take(12)).put("title", title.take(200)).put("text", text.take(200000)).put("uri", uri).put("size", size))
    }
    Function("outboxClear") { -> PcOutbox.clear(ctx()) }
    Function("setSnapshot") { json: String ->
      val c = ctx()
      try { java.io.File(c.filesDir, "pc-snapshot.json").writeText(json) } catch (e: Exception) {}
    }
    /** Turns the connection back on after the app starts, if anything is paired. */
    Function("ensure") { ->
      val c = ctx()
      if (LinkConfig.on()) { service(LinkService.ACTION_START); LinkQueue.start(c) }
      LinkConfig.on()
    }

    Function("progress") { -> Xfer.json() }
    Function("takeInbox") { -> Inbox.take(ctx()) }
    Function("stopRing") { -> Ringer.stop(ctx()) }
  }
}

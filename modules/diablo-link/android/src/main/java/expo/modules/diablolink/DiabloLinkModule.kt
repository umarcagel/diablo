package expo.modules.diablolink

import android.content.Context
import android.content.Intent
import java.io.File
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
    // ---- data meter (see Meter.kt) ----
    Function("shareStart") { -> return@Function Share.start(ctx()) }
    Function("shareStop") { -> Share.stop(); return@Function "{\"ok\":true}" }
    AsyncFunction("lanScan") { -> LanScan.scan(ctx()) }
    Function("overlayInfo") { -> val c = ctx(); return@Function "{\"on\":${Meter.overlayOn(c)},\"size\":${Meter.overlaySize(c)},\"pos\":${Meter.overlayPos(c)},\"can\":${SpeedOverlay.canDraw(c)}}" }
    Function("overlaySet") { on: Boolean, size: Int, pos: Int -> val c = ctx(); Meter.setOverlay(c, on, size, pos); if (!on) SpeedOverlay.hide(c); return@Function true }
    Function("overlayOpenSettings") { ->
      val c = ctx()
      try { c.startActivity(android.content.Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION, android.net.Uri.parse("package:" + c.packageName)).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Throwable) {}
      return@Function true
    }
    Function("meterRestore") { json: String -> return@Function Meter.restore(ctx(), json) }
    Function("logHealth") { -> return@Function "{\"boot\":" + (System.currentTimeMillis() - android.os.SystemClock.elapsedRealtime()) + ",\"days\":" + Meter.dayCount(ctx()) + "}" }
    Function("activityTake") { -> return@Function NativeLog.take(ctx()) }
    Function("activityConfirm") { -> return@Function NativeLog.confirm(ctx()) }
    Function("meterDetails") { -> return@Function Meter.details(ctx()) }
    Function("meterSetDetails") { on: Boolean -> Meter.setDetails(ctx(), on); return@Function true }
    Function("meterTapped") { -> return@Function Meter.takeTapped(ctx()) }
    Function("meterOn") { -> return@Function Meter.on(ctx()) }
    Function("meterSet") { on: Boolean -> val c = ctx(); Meter.setOn(c, on); if (on) MeterService.start(c) else MeterService.stop(c); return@Function true }
    Function("meterEnsure") { -> val c = ctx(); if (Meter.on(c)) MeterService.start(c); return@Function Meter.on(c) }
    Function("meterStats") { -> return@Function Meter.stats(ctx()) }
    Function("meterLive") { -> return@Function Meter.live() }
    Function("meterBoot") { -> return@Function Meter.sinceBoot() }
    Function("meterPlan") { json: String -> return@Function Meter.setPlan(ctx(), json) }
    Function("meterPlanUsed") { -> val c = ctx(); val p = Meter.plan(c); return@Function if (p.optLong("limit", 0) > 0) Meter.planUsed(c, p) else -1L }
    Function("meterApps") { days: Int -> return@Function Meter.apps(ctx(), days) }
    Function("meterHasUsage") { -> return@Function Meter.hasUsageAccess(ctx()) }
    Function("queueItem") { pid: String, kind: String, title: String, text: String ->
      val c = ctx()
      if (LinkConfig.secretFor(pid) == null) return@Function fail("This phone is no longer paired.")
      val r = LinkQueue.addItem(c, pid, kind, title, text)
      LinkConfig.setOn(true); service(LinkService.ACTION_START); LinkQueue.start(c)
      r.toString()
    }
    Function("queueList") { -> LinkQueue.list(ctx()).toString() }
    Function("queueRemove") { id: String -> LinkQueue.remove(ctx(), id) }
    AsyncFunction("checkPeer") { pid: String -> LinkQueue.ping(ctx(), pid).toString() }
    Function("networkInfo") { ->
      val ips = JSONArray()
      try { for (ni in java.net.NetworkInterface.getNetworkInterfaces()) { if (!ni.isUp || ni.isLoopback) continue; for (ia in ni.inetAddresses) { val a = ia as? java.net.Inet4Address ?: continue; if (a.isSiteLocalAddress) ips.put(ni.name + " " + a.hostAddress) } } } catch (e: Exception) {}
      return@Function JSONObject().put("ips", ips).put("free", try { android.os.Environment.getExternalStorageDirectory().usableSpace } catch (e: Exception) { -1L }).toString()
    }
    Function("batteryOk") { ->
      val pm = ctx().getSystemService(android.content.Context.POWER_SERVICE) as android.os.PowerManager
      return@Function pm.isIgnoringBatteryOptimizations(ctx().packageName)
    }
    Function("manufacturer") { -> return@Function android.os.Build.MANUFACTURER ?: "" }
    Function("openBatterySettings") { ->
      val c = ctx()
      val tries = listOf(
        android.content.Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
        android.content.Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS).setData(android.net.Uri.parse("package:" + c.packageName)),
      )
      for (i in tries) { try { i.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK); c.startActivity(i); return@Function true } catch (e: Exception) {} }
      return@Function false
    }
    Function("logTail") { n: Int -> return@Function LinkLog.tail(n.coerceIn(1, 250)) }
    Function("logClear") { -> LinkLog.clear() }
    /** Packs many files into one zip in the send folder (folder structure kept). */
    AsyncFunction("packZip") { json: String, name: String ->
      val c = ctx()
      val arr = JSONArray(json)
      val dir = File(c.filesDir, "link-outbox").apply { mkdirs() }
      val out = File(dir, LinkConfig.randomHex(8))
      val missing = ArrayList<String>()
      try {
        java.util.zip.ZipOutputStream(java.io.BufferedOutputStream(java.io.FileOutputStream(out))).use { z ->
          z.setLevel(java.util.zip.Deflater.NO_COMPRESSION)
          val buf = ByteArray(65536)
          for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            val src = try { LinkClient.openBody(c, o.getString("path")) } catch (e: Exception) { null }
            if (src == null) { missing.add(o.optString("name")); continue }
            val rel = o.optString("rel").trim('/')
            z.putNextEntry(java.util.zip.ZipEntry((if (rel.isBlank()) "" else "$rel/") + o.optString("name")))
            src.use { ins -> while (true) { val n = ins.read(buf); if (n < 0) break; z.write(buf, 0, n) } }
            z.closeEntry()
          }
        }
        if (missing.isNotEmpty()) { out.delete(); return@AsyncFunction JSONObject().put("ok", false).put("error", "Could not find ${missing.size} of those files (${missing.first()}${if (missing.size > 1) " and more" else ""}). Nothing was packed, so nothing is missing from the other phone.").toString() }
        return@AsyncFunction JSONObject().put("ok", true).put("path", out.absolutePath).put("size", out.length()).put("name", name).toString()
      } catch (e: Exception) {
        out.delete()
        return@AsyncFunction JSONObject().put("ok", false).put("error", "Not enough space to pack those files.").toString()
      }
    }
    Function("setOffers") { on: Boolean -> NewFileWatcher.setEnabled(ctx(), on) }
    Function("setAutoSend") { mode: String -> NewFileWatcher.setAutoMode(ctx(), mode) }
    Function("getAutoSend") { return@Function NewFileWatcher.autoMode(ctx()) }
    Function("setAutoTargets") { csv: String -> NewFileWatcher.setAutoTargets(ctx(), csv) }
    Function("getAutoTargets") { return@Function NewFileWatcher.autoTargets(ctx()) }
    Function("takeTileRequest") { ->
      val sp = ctx().getSharedPreferences("diablo-tile", android.content.Context.MODE_PRIVATE)
      val t = sp.getLong("asked", 0L)
      if (t > 0L) sp.edit().remove("asked").apply()
      return@Function t > 0L && System.currentTimeMillis() - t < 60_000L
    }
    AsyncFunction("refreshPeer") { pid: String -> LinkQueue.refresh(ctx(), pid).toString() }
    AsyncFunction("reconnectStart") { pid: String -> try { LinkReconnect.start(ctx(), pid).toString() } catch (e: Exception) { JSONObject().put("ok", false).put("error", "Could not start.").toString() } }
    AsyncFunction("reconnectWait") { pid: String -> try { LinkReconnect.wait(ctx(), pid).toString() } catch (e: Exception) { JSONObject().put("ok", false).put("error", "Could not finish.").toString() } }
    Function("reconnectApprove") { pid: String, yes: Boolean -> return@Function LinkReconnect.approve(ctx(), pid, yes) }
    AsyncFunction("selfCheck") { pid: String -> try { LinkQueue.selfCheck(ctx(), pid) } catch (e: Exception) { "[]" } }
    AsyncFunction("pullNow") { pid: String -> LinkQueue.pullNow(ctx(), pid).toString() }
    AsyncFunction("testFile") { pid: String -> LinkQueue.testFile(ctx(), pid).toString() }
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
      LinkServer.pairingUntil = System.currentTimeMillis() + 180000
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
      Finder.quick(c, pid)?.let { return@AsyncFunction JSONObject().put("host", it.first).put("port", it.second).toString() }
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
      try { SafeFile.write(java.io.File(c.filesDir, "pc-snapshot.json"), json) } catch (e: Exception) { LinkLog.problem("saving PC snapshot", e) }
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

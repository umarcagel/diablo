package expo.modules.diablopeople

import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.provider.CallLog
import android.provider.ContactsContract
import android.telephony.SmsManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject

/** Reads the phone's own contacts, text messages and call history. Nothing is copied anywhere: every call reads fresh and returns JSON. */
class DiabloPeopleModule : Module() {
  private fun ctx(): Context = appContext.reactContext ?: throw IllegalStateException("The app is not ready yet.")

  private fun str(c: Cursor, col: String): String {
    val i = c.getColumnIndex(col)
    return if (i >= 0 && !c.isNull(i)) c.getString(i) ?: "" else ""
  }
  private fun lng(c: Cursor, col: String): Long {
    val i = c.getColumnIndex(col)
    return if (i >= 0 && !c.isNull(i)) c.getLong(i) else 0L
  }

  /** Every contact from every account, numbers and emails merged per contact. */
  private fun contacts(): String {
    val r = ctx().contentResolver
    val byId = LinkedHashMap<Long, JSONObject>()
    r.query(
      ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
      arrayOf(ContactsContract.CommonDataKinds.Phone.CONTACT_ID, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER, ContactsContract.CommonDataKinds.Phone.TYPE),
      null, null, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " COLLATE NOCASE ASC",
    )?.use { c ->
      while (c.moveToNext()) {
        val id = lng(c, ContactsContract.CommonDataKinds.Phone.CONTACT_ID)
        val o = byId.getOrPut(id) { JSONObject().put("id", id).put("name", str(c, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)).put("numbers", JSONArray()).put("emails", JSONArray()) }
        val n = str(c, ContactsContract.CommonDataKinds.Phone.NUMBER)
        val arr = o.getJSONArray("numbers")
        var have = false
        for (k in 0 until arr.length()) if (arr.getJSONObject(k).getString("n") == n) have = true
        if (n.isNotBlank() && !have) arr.put(JSONObject().put("n", n).put("t", c.getInt(c.getColumnIndex(ContactsContract.CommonDataKinds.Phone.TYPE))))
      }
    }
    r.query(
      ContactsContract.CommonDataKinds.Email.CONTENT_URI,
      arrayOf(ContactsContract.CommonDataKinds.Email.CONTACT_ID, ContactsContract.CommonDataKinds.Email.DISPLAY_NAME, ContactsContract.CommonDataKinds.Email.ADDRESS),
      null, null, null,
    )?.use { c ->
      while (c.moveToNext()) {
        val id = lng(c, ContactsContract.CommonDataKinds.Email.CONTACT_ID)
        val o = byId.getOrPut(id) { JSONObject().put("id", id).put("name", str(c, ContactsContract.CommonDataKinds.Email.DISPLAY_NAME)).put("numbers", JSONArray()).put("emails", JSONArray()) }
        val e = str(c, ContactsContract.CommonDataKinds.Email.ADDRESS)
        val arr = o.getJSONArray("emails")
        var have = false
        for (k in 0 until arr.length()) if (arr.getString(k) == e) have = true
        if (e.isNotBlank() && !have) arr.put(e)
      }
    }
    val out = JSONArray()
    for (o in byId.values) out.put(o)
    return out.toString()
  }

  /** Text messages (SMS), newest first. `address` limits to one number; `limit` 0 means all. */
  private fun messages(address: String, limit: Int, offset: Int): String {
    val out = JSONArray()
    val sel = if (address.isBlank()) null else "address = ?"
    val args = if (address.isBlank()) null else arrayOf(address)
    val lim = if (limit > 0) " LIMIT $limit OFFSET $offset" else ""
    ctx().contentResolver.query(
      Uri.parse("content://sms"),
      arrayOf("_id", "address", "body", "date", "type", "read", "thread_id"),
      sel, args, "date DESC$lim",
    )?.use { c ->
      while (c.moveToNext()) {
        out.put(JSONObject().put("id", lng(c, "_id")).put("a", str(c, "address")).put("b", str(c, "body")).put("d", lng(c, "date")).put("t", lng(c, "type").toInt()).put("r", lng(c, "read").toInt()))
      }
    }
    return out.toString()
  }

  private fun calls(limit: Int): String {
    val out = JSONArray()
    val lim = if (limit > 0) " LIMIT $limit" else ""
    ctx().contentResolver.query(
      CallLog.Calls.CONTENT_URI,
      arrayOf(CallLog.Calls._ID, CallLog.Calls.NUMBER, CallLog.Calls.CACHED_NAME, CallLog.Calls.DATE, CallLog.Calls.DURATION, CallLog.Calls.TYPE),
      null, null, CallLog.Calls.DATE + " DESC$lim",
    )?.use { c ->
      while (c.moveToNext()) {
        out.put(JSONObject().put("id", lng(c, CallLog.Calls._ID)).put("n", str(c, CallLog.Calls.NUMBER)).put("name", str(c, CallLog.Calls.CACHED_NAME)).put("d", lng(c, CallLog.Calls.DATE)).put("s", lng(c, CallLog.Calls.DURATION)).put("t", lng(c, CallLog.Calls.TYPE).toInt()))
      }
    }
    return out.toString()
  }

  @Suppress("DEPRECATION")
  private fun smsManager(): SmsManager =
    if (android.os.Build.VERSION.SDK_INT >= 31) ctx().getSystemService(SmsManager::class.java) else SmsManager.getDefault()

  override fun definition() = ModuleDefinition {
    Name("DiabloPeople")

    AsyncFunction("contacts") { -> contacts() }
    AsyncFunction("messages") { address: String, limit: Int, offset: Int -> messages(address, limit, offset) }
    AsyncFunction("calls") { limit: Int -> calls(limit) }

    /** Sends one text. The app only calls this after the person has approved the exact message. */
    Function("sendSms") { number: String, text: String ->
      try {
        val sms = smsManager()
        val parts = sms.divideMessage(text)
        if (parts.size > 1) sms.sendMultipartTextMessage(number, null, parts, null, null) else sms.sendTextMessage(number, null, text, null, null)
        "ok"
      } catch (e: Exception) {
        "error: " + (e.message ?: "could not send")
      }
    }
  }
}

package expo.modules.diabloalarm

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Diablo's study session with the app closed. The app hands over a list of general questions and the person's own AI providers
 * (keys sealed with the phone's key store). About every 6 hours the phone asks those questions and keeps the answers in a queue;
 * the app checks them and learns from them the next time it opens. Only general questions are ever sent, never the person's own text.
 */
object Study {
  const val JOB_ID = 7306
  private const val PREFS = "diablo_study"
  private const val EVERY = 6 * 3600 * 1000L
  private const val PER_RUN = 12
  private val HOSTS = setOf("api.groq.com", "api.mistral.ai", "openrouter.ai", "generativelanguage.googleapis.com")

  private fun prefs(c: Context) = c.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
  private fun js(c: Context) = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler

  /** json: {"providers":[{"id","url","model","key"}],"plan":[{"k":"verify"|"learn","q":"...","avoid":["groq"]}]} */
  fun setup(c: Context, json: String): String {
    return try {
      val o = JSONObject(json)
      val provs = JSONArray()
      val src = o.optJSONArray("providers") ?: JSONArray()
      for (i in 0 until minOf(src.length(), 4)) {
        val p = src.getJSONObject(i)
        val url = p.getString("url"); val key = p.getString("key").trim(); val model = p.getString("model").trim()
        if (!url.startsWith("https://") || URL(url).host !in HOSTS || key.length < 8 || model.isEmpty()) continue
        provs.put(JSONObject().put("id", p.getString("id").take(20)).put("url", url).put("model", model).put("key", SecretBox.seal(key)))
      }
      val plan = JSONArray()
      val pl = o.optJSONArray("plan") ?: JSONArray()
      for (i in 0 until minOf(pl.length(), 40)) {
        val j = pl.getJSONObject(i)
        val q = j.getString("q").trim().take(200)
        if (q.length < 8) continue
        plan.put(JSONObject().put("k", if (j.optString("k") == "verify") "verify" else "learn").put("q", q).put("avoid", j.optJSONArray("avoid") ?: JSONArray()))
      }
      prefs(c).edit().putString("providers", provs.toString()).putString("plan", plan.toString()).apply()
      if (provs.length() > 0 && plan.length() > 0) schedule(c) else cancel(c)
      status(c)
    } catch (e: Throwable) {
      JSONObject().put("ok", false).toString()
    }
  }

  fun status(c: Context): String {
    val p = prefs(c)
    val results = try { JSONArray(p.getString("results", "[]")).length() } catch (e: Throwable) { 0 }
    val plan = try { JSONArray(p.getString("plan", "[]")).length() } catch (e: Throwable) { 0 }
    return JSONObject().put("ok", true).put("last", p.getLong("last", 0L)).put("waiting", results).put("plan", plan)
      .put("scheduled", try { js(c).allPendingJobs.any { it.id == JOB_ID } } catch (e: Throwable) { false }).toString()
  }

  /** The answers collected in the background, handed to the app once. */
  fun takeResults(c: Context): String {
    val p = prefs(c)
    val r = p.getString("results", "[]") ?: "[]"
    p.edit().putString("results", "[]").apply()
    return JSONObject().put("results", JSONArray(r)).put("last", p.getLong("last", 0L)).toString()
  }

  fun schedule(c: Context) {
    try {
      if (js(c).allPendingJobs.any { it.id == JOB_ID }) return
      js(c).schedule(
        JobInfo.Builder(JOB_ID, ComponentName(c, StudyJobService::class.java))
          .setPeriodic(3600 * 1000L).setPersisted(true).setRequiresBatteryNotLow(true)
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build()
      )
    } catch (e: Throwable) { }
  }

  fun cancel(c: Context) { try { js(c).cancel(JOB_ID) } catch (e: Throwable) { } }

  fun rearm(c: Context) {
    val p = prefs(c)
    if ((p.getString("providers", "[]") ?: "[]").length > 2 && (p.getString("plan", "[]") ?: "[]").length > 2) schedule(c)
  }

  private fun ask(prov: JSONObject, question: String): String? {
    val key = SecretBox.open(prov.optString("key")) ?: return null
    val conn = URL(prov.getString("url")).openConnection() as HttpURLConnection
    return try {
      conn.requestMethod = "POST"
      conn.connectTimeout = 20000; conn.readTimeout = 45000
      conn.doOutput = true
      conn.setRequestProperty("Content-Type", "application/json")
      conn.setRequestProperty("Authorization", "Bearer $key")
      val prompt = "Answer in two to four plain sentences, factual and general, no greeting and no questions back: $question"
      val body = JSONObject().put("model", prov.getString("model")).put("temperature", 0.2).put("max_tokens", 300)
        .put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", prompt))).toString()
      conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
      if (conn.responseCode !in 200..299) return null
      val text = conn.inputStream.bufferedReader().use { it.readText() }
      JSONObject(text).getJSONArray("choices").getJSONObject(0).getJSONObject("message").optString("content").trim().take(1500)
    } catch (e: Throwable) {
      null
    } finally {
      conn.disconnect()
    }
  }

  /** One session: answers up to a dozen questions from the plan. Returns how many answers were collected. */
  fun runOnce(c: Context, force: Boolean = false): Int {
    val app = c.applicationContext
    val p = prefs(app)
    val now = System.currentTimeMillis()
    if (!force && now - p.getLong("last", 0L) < EVERY) return 0
    val provs = try { JSONArray(p.getString("providers", "[]")) } catch (e: Throwable) { return 0 }
    val plan = try { JSONArray(p.getString("plan", "[]")) } catch (e: Throwable) { return 0 }
    if (provs.length() == 0 || plan.length() == 0) return 0
    val results = try { JSONArray(p.getString("results", "[]")) } catch (e: Throwable) { JSONArray() }
    var got = 0
    var failed = false
    var used = 0
    while (plan.length() > 0 && used < PER_RUN) {
      val job = plan.getJSONObject(0)
      val avoid = job.optJSONArray("avoid") ?: JSONArray()
      val avoidIds = (0 until avoid.length()).map { avoid.optString(it) }
      val pool = (0 until provs.length()).map { provs.getJSONObject(it) }.filter { job.optString("k") != "verify" || it.optString("id") !in avoidIds }
      val prov = if (pool.isEmpty()) null else if (job.optString("k") == "verify") pool[0] else pool[(results.length() + used) % pool.size]
      used++
      if (prov == null) { plan.remove(0); continue }
      val answer = ask(prov, job.getString("q"))
      if (answer == null) { failed = true; break }
      if (results.length() >= 200) results.remove(0)
      results.put(JSONObject().put("k", job.optString("k")).put("q", job.getString("q")).put("a", answer).put("by", prov.optString("id")).put("at", System.currentTimeMillis()))
      plan.remove(0)
      got++
    }
    // After a limit or an outage, try again in about an hour instead of waiting the full six.
    p.edit().putString("results", results.toString()).putString("plan", plan.toString()).putLong("last", if (failed) now - EVERY + 3600 * 1000L else now).apply()
    return got
  }
}

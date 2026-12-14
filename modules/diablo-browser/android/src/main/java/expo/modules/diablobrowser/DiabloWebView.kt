package expo.modules.diablobrowser

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.os.Message
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.json.JSONObject

@SuppressLint("SetJavaScriptEnabled")
class DiabloWebView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  companion object {
    private val live = java.util.Collections.newSetFromMap(java.util.WeakHashMap<WebView, Boolean>())
    const val DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"

    fun clearCaches() {
      for (w in live.toList()) {
        try { w.clearCache(true); w.clearHistory() } catch (e: Exception) { /* view is going away */ }
      }
    }
  }

  private val onLoadStart by EventDispatcher()
  private val onLoadEnd by EventDispatcher()
  private val onTitle by EventDispatcher()
  private val onNewWindow by EventDispatcher()
  private val onDownload by EventDispatcher()
  private val onResult by EventDispatcher()
  private val onBlocked by EventDispatcher()
  private val onScroll by EventDispatcher()

  private var lastUrl: String? = null
  private var lastCommand: String? = null

  private fun state(url: String?): Map<String, Any> = mapOf(
    "url" to (url ?: ""),
    "title" to (webView.title ?: ""),
    "canGoBack" to webView.canGoBack(),
    "canGoForward" to webView.canGoForward(),
  )

  internal val webView = WebView(context).also { w ->
    w.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    live.add(w)
  }

  init {
    addView(webView)
    val s = webView.settings
    s.javaScriptEnabled = true
    s.domStorageEnabled = true
    s.allowFileAccess = false
    s.allowContentAccess = false
    s.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
    s.setSupportMultipleWindows(true)
    s.javaScriptCanOpenWindowsAutomatically = false
    s.builtInZoomControls = true
    s.displayZoomControls = false
    s.loadWithOverviewMode = true
    s.useWideViewPort = true
    CookieManager.getInstance().setAcceptCookie(true)
    CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

    webView.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val u = request.url.toString()
        if (u.startsWith("https://") || u.startsWith("http://")) return false
        // Other schemes (apps, phone numbers, files) are never opened by a page on its own.
        onBlocked(mapOf("url" to u))
        return true
      }

      override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
        onLoadStart(state(url))
      }

      override fun onPageFinished(view: WebView, url: String?) {
        onLoadEnd(state(url))
      }

      override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
        onLoadEnd(state(url))
      }
    }

    webView.webChromeClient = object : WebChromeClient() {
      override fun onReceivedTitle(view: WebView, title: String?) {
        onTitle(mapOf("title" to (title ?: ""), "url" to (view.url ?: "")))
      }

      // Links that want a new window become a new tab in the app.
      override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
        // A window the page opens by itself (a pop-up) is blocked; only taps open new tabs.
        if (!isUserGesture) {
          onBlocked(mapOf("url" to "popup"))
          return false
        }
        val temp = WebView(view.context)
        temp.webViewClient = object : WebViewClient() {
          override fun shouldOverrideUrlLoading(v: WebView, request: WebResourceRequest): Boolean {
            onNewWindow(mapOf("url" to request.url.toString()))
            v.destroy()
            return true
          }
        }
        val transport = resultMsg.obj as WebView.WebViewTransport
        transport.webView = temp
        resultMsg.sendToTarget()
        return true
      }
    }

    webView.setOnScrollChangeListener { _, _, y, _, oldY ->
      if (y != oldY) onScroll(mapOf("y" to y, "dy" to (y - oldY)))
    }

    webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, length ->
      onDownload(mapOf("url" to url, "userAgent" to userAgent, "contentDisposition" to (contentDisposition ?: ""), "mimeType" to (mimeType ?: ""), "length" to length))
    }
  }

  private var desktop = false

  /** Asks sites for their desktop version (and back again). The page is reloaded so the change shows. */
  fun setDesktop(on: Boolean) {
    if (on == desktop) return
    desktop = on
    webView.settings.userAgentString = if (on) DESKTOP_UA else null
    webView.reload()
  }

  fun openUrl(url: String?) {
    if (url.isNullOrEmpty() || url == lastUrl) return
    if (!url.startsWith("https://") && !url.startsWith("http://")) return
    lastUrl = url
    webView.loadUrl(url)
  }

  fun runCommand(json: String?) {
    if (json.isNullOrEmpty() || json == lastCommand) return
    lastCommand = json
    try {
      val o = JSONObject(json)
      val id = o.optString("id")
      when (o.optString("type")) {
        "back" -> if (webView.canGoBack()) webView.goBack()
        "forward" -> if (webView.canGoForward()) webView.goForward()
        "reload" -> webView.reload()
        "stop" -> webView.stopLoading()
        "eval" -> webView.evaluateJavascript(o.optString("js")) { value ->
          onResult(mapOf("id" to id, "value" to (value ?: "null")))
        }
      }
    } catch (e: Exception) {
      // a malformed command is ignored
    }
  }

  fun setActive(active: Boolean) {
    if (active) webView.onResume() else webView.onPause()
  }

  fun destroyWeb() {
    try {
      live.remove(webView)
      webView.stopLoading()
      removeView(webView)
      webView.destroy()
    } catch (e: Exception) {
      // already gone
    }
  }
}

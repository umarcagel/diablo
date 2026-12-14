package expo.modules.diablobrowser

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.WebStorage
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** Diablo's own browser view, built on Android System WebView (the phone's Chrome engine). */
class DiabloBrowserModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DiabloBrowser")

    // Wipes cookies, site storage and the cache: signs the user out of every site.
    Function("clearBrowsingData") {
      val cm = CookieManager.getInstance()
      cm.removeAllCookies(null)
      cm.flush()
      WebStorage.getInstance().deleteAllData()
      DiabloWebView.clearCaches()
      return@Function true
    }

    // Hands a download to Android's download manager (visible notification, saved in Downloads).
    Function("download") { url: String, userAgent: String?, contentDisposition: String?, mimeType: String? ->
      val ctx: Context = appContext.reactContext ?: return@Function ""
      if (!url.startsWith("https://") && !url.startsWith("http://")) return@Function ""
      val name = URLUtil.guessFileName(url, contentDisposition, mimeType)
      val req = DownloadManager.Request(Uri.parse(url))
      req.setTitle(name)
      req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
      req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
      if (!userAgent.isNullOrEmpty()) req.addRequestHeader("User-Agent", userAgent)
      val cookie = CookieManager.getInstance().getCookie(url)
      if (!cookie.isNullOrEmpty()) req.addRequestHeader("Cookie", cookie)
      if (!mimeType.isNullOrEmpty()) req.setMimeType(mimeType)
      (ctx.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(req)
      return@Function name
    }

    View(DiabloWebView::class) {
      Events("onLoadStart", "onLoadEnd", "onTitle", "onNewWindow", "onDownload", "onResult", "onBlocked", "onScroll")

      // The address to show. Changing it loads that page.
      Prop("url") { view: DiabloWebView, url: String? ->
        view.openUrl(url)
      }

      // A one-off instruction as JSON: {"id":"..","type":"eval|back|forward|reload|stop","js":".."}.
      Prop("command") { view: DiabloWebView, command: String? ->
        view.runCommand(command)
      }

      Prop("desktop") { view: DiabloWebView, on: Boolean? ->
        view.setDesktop(on == true)
      }

      Prop("active") { view: DiabloWebView, active: Boolean? ->
        view.setActive(active != false)
      }

      OnViewDestroys { view: DiabloWebView ->
        view.destroyWeb()
      }
    }
  }
}

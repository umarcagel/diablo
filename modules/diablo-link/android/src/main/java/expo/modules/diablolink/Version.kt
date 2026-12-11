package expo.modules.diablolink

import android.content.Context

/** This app's own version, sent in the hello so a phone on an older Diablo can be recognised. */
object Version {
  fun code(ctx: Context): Int = try {
    val p = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
    if (android.os.Build.VERSION.SDK_INT >= 28) p.longVersionCode.toInt() else @Suppress("DEPRECATION") p.versionCode
  } catch (e: Exception) { 0 }
  fun name(ctx: Context): String = try { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "" } catch (e: Exception) { "" }
}

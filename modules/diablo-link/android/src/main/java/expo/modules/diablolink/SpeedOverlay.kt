package expo.modules.diablolink

import android.content.Context
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.os.Build
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.WindowManager
import android.widget.TextView

/** The speed number drawn on top of the status bar. It is not a notification, so Samsung cannot merge it into the Diablo logo. */
object SpeedOverlay {
  private var view: TextView? = null
  private var shown = ""

  fun canDraw(c: Context): Boolean = Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(c)
  fun active(c: Context): Boolean = Meter.overlayOn(c) && canDraw(c)

  private fun barHeight(c: Context): Int {
    val id = c.resources.getIdentifier("status_bar_height", "dimen", "android")
    return if (id > 0) c.resources.getDimensionPixelSize(id) else (24 * c.resources.displayMetrics.density).toInt()
  }

  fun show(c: Context, text: String) {
    val ctx = c.applicationContext
    if (!active(ctx)) { hide(ctx); return }
    try {
      val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
      val size = Meter.overlaySize(ctx); val pos = Meter.overlayPos(ctx)
      val cfg = "$size/$pos"
      val d = ctx.resources.displayMetrics.density
      val lp = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT, barHeight(ctx),
        if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
        PixelFormat.TRANSLUCENT)
      lp.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
      lp.x = ((pos - 1) * 62 * d).toInt()   // left of the camera notch, centre, or right of it
      lp.y = 0
      var v = view
      if (v == null) {
        v = TextView(ctx).also {
          it.setTextColor(Color.WHITE)
          it.typeface = Typeface.create("sans-serif-condensed", Typeface.BOLD)
          it.gravity = Gravity.CENTER
          it.setShadowLayer(3f, 0f, 0f, Color.argb(190, 0, 0, 0))
          it.includeFontPadding = false
        }
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, size.toFloat())
        v.text = text
        wm.addView(v, lp)
        view = v; shown = "$cfg|$text"
        return
      }
      if (!shown.startsWith("$cfg|")) {
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, size.toFloat())
        wm.updateViewLayout(v, lp)
      }
      if (v.text.toString() != text) v.text = text
      shown = "$cfg|$text"
    } catch (e: Throwable) { view = null }
  }

  fun hide(c: Context) {
    val v = view ?: return
    try { (c.applicationContext.getSystemService(Context.WINDOW_SERVICE) as WindowManager).removeView(v) } catch (e: Throwable) {}
    view = null; shown = ""
  }
}

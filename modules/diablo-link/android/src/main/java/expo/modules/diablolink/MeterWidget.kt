package expo.modules.diablolink

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.widget.RemoteViews

/** Small home-screen widget: today's data use. Tapping it opens the app. */
class MeterWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) { update(context) }

  companion object {
    fun update(c: Context) {
      try {
        val m = AppWidgetManager.getInstance(c)
        val ids = m.getAppWidgetIds(ComponentName(c, MeterWidget::class.java))
        if (ids.isEmpty()) return
        val t = Meter.today(c)
        val v = RemoteViews(c.packageName, c.resources.getIdentifier("meter_widget", "layout", c.packageName))
        v.setTextViewText(c.resources.getIdentifier("meter_total", "id", c.packageName), Meter.bytes(t[0] + t[1] + t[2] + t[3]))
        v.setTextViewText(c.resources.getIdentifier("meter_split", "id", c.packageName), "Wi-Fi ${Meter.bytes(t[0] + t[1])} · Mobile ${Meter.bytes(t[2] + t[3])}")
        val launch = c.packageManager.getLaunchIntentForPackage(c.packageName)
        if (launch != null) v.setOnClickPendingIntent(c.resources.getIdentifier("meter_root", "id", c.packageName), PendingIntent.getActivity(c, 2, launch, PendingIntent.FLAG_IMMUTABLE))
        m.updateAppWidget(ids, v)
      } catch (e: Throwable) {}
    }
  }
}

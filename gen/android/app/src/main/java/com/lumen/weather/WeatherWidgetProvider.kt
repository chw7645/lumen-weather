package com.lumen.weather

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import org.json.JSONObject
import java.util.Locale
import kotlin.math.roundToInt

/** Android 桌面小组件：读取最近一次天气快照，展示当前温度、天气、高低温与更新时间。 */
class WeatherWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
    for (id in appWidgetIds) {
      appWidgetManager.updateAppWidget(id, buildViews(context))
    }
  }

  companion object {
    fun updateAll(context: Context) {
      try {
        val manager = AppWidgetManager.getInstance(context)
        val ids = manager.getAppWidgetIds(ComponentName(context, WeatherWidgetProvider::class.java))
        if (ids.isEmpty()) return
        val views = buildViews(context)
        for (id in ids) manager.updateAppWidget(id, views)
      } catch (_: Exception) {
      }
    }

    private fun buildViews(context: Context): RemoteViews {
      val views = RemoteViews(context.packageName, R.layout.widget_weather)
      val prefs = context.getSharedPreferences(NotifyHelper.PREFS, Context.MODE_PRIVATE)
      val raw = prefs.getString("widget_json", "")
      val unit = prefs.getString("temp_unit", "c") ?: "c"
      val unitLetter = if (unit == "f") "F" else "C"

      var name = "Lumen Weather"
      var tempText = "—°"
      var cap = "打开应用获取天气"
      var range = ""
      var updated = ""
      var symbol = "☁"

      if (!raw.isNullOrBlank()) {
        try {
          val j = JSONObject(raw)
          name = j.optString("name").ifBlank { name }
          val tempC = if (j.isNull("temp")) null else j.optDouble("temp", Double.NaN)
          val highC = if (j.isNull("high")) null else j.optDouble("high", Double.NaN)
          val lowC = if (j.isNull("low")) null else j.optDouble("low", Double.NaN)
          cap = j.optString("cap").ifBlank { "—" }
          if (tempC != null && tempC.isFinite()) tempText = "${fmtTemp(tempC, unit)}°$unitLetter"
          val hi = if (highC != null && highC.isFinite()) "${fmtTemp(highC, unit)}°" else "—"
          val lo = if (lowC != null && lowC.isFinite()) "${fmtTemp(lowC, unit)}°" else "—"
          range = if (highC != null || lowC != null) "高 $hi · 低 $lo" else ""
          val ts = j.optString("updated")
          updated = if (ts.length >= 16 && ts[13] == ':') ts.substring(11, 16) + " 更新" else ""
          symbol = glyph(j.optString("symbol"))
        } catch (_: Exception) {
        }
      }
      views.setTextViewText(R.id.widget_city, name)
      views.setTextViewText(R.id.widget_symbol, symbol)
      views.setTextViewText(R.id.widget_temp, tempText)
      views.setTextViewText(R.id.widget_cap, cap)
      views.setTextViewText(R.id.widget_range, range)
      views.setTextViewText(R.id.widget_updated, updated)

      val intent = Intent(context, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      val pi = PendingIntent.getActivity(context, 42001, intent, flags)
      views.setOnClickPendingIntent(R.id.widget_root, pi)
      return views
    }

    private fun fmtTemp(c: Double, unit: String): String {
      val v = if (unit == "f") c * 9.0 / 5.0 + 32.0 else c
      return String.format(Locale.US, "%d", v.roundToInt())
    }

    private fun glyph(symbol: String): String {
      val s = symbol.trim()
      if (s.isEmpty()) return "☁"
      val night = s.startsWith("n", ignoreCase = true)
      val n = s.dropWhile { it.isLetter() }.toIntOrNull() ?: return "☁"
      return when {
        n <= 100 -> if (night) "☾" else "☀"
        n == 200 || n == 300 -> "⛅"
        n == 210 || n == 310 -> "☂"
        n == 400 -> "☁"
        n >= 440 -> "⚡"
        n >= 410 -> when (n % 10) {
          2 -> "❄"
          1, 3 -> "☂"
          4 -> "⚡"
          else -> "☂"
        }
        else -> "⛅"
      }
    }
  }
}
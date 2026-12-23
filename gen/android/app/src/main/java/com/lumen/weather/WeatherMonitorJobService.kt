package com.lumen.weather

import android.app.job.JobParameters
import android.app.job.JobService
import android.content.Context
import android.content.SharedPreferences
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.Calendar
import java.util.Locale

/** 系统 JobScheduler 服务：约每 15 分钟同步天气、更新小组件并检查预警/降雨/每日简报/明日预报提醒。 */
class WeatherMonitorJobService : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    val prefs = getSharedPreferences(NotifyHelper.PREFS, Context.MODE_PRIVATE)
    val enabled = prefs.getBoolean("alerts", false) || prefs.getBoolean("rain", false) ||
      prefs.getBoolean("daily", false) || prefs.getBoolean("tomorrow", false)
    if (!enabled) {
      jobFinished(params, false)
      return false
    }
    Thread {
      var retry = false
      try {
        WeatherBackgroundRunner.run(applicationContext)
      } catch (_: IOException) {
        retry = true
      } catch (_: Exception) {
        retry = false
      }
      jobFinished(params, retry)
    }.start()
    return true
  }

  override fun onStopJob(params: JobParameters): Boolean = false
}

object WeatherBackgroundRunner {
  private const val UA =
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
  private const val REDUX_MARKER = "<script id=\"redux-data\" type=\"application/json\">"

  fun run(context: Context) {
    val prefs = context.getSharedPreferences(NotifyHelper.PREFS, Context.MODE_PRIVATE)
    val alertsOn = prefs.getBoolean("alerts", false)
    val rainOn = prefs.getBoolean("rain", false)
    val dailyOn = prefs.getBoolean("daily", false)
    val tomorrowOn = prefs.getBoolean("tomorrow", false)
    if (!alertsOn && !rainOn && !dailyOn && !tomorrowOn) return
    val lat = prefs.getFloat("lat", 0f).toDouble()
    val lon = prefs.getFloat("lon", 0f).toDouble()
    if (lat == 0.0 && lon == 0.0) return
    val placeName = prefs.getString("place_name", "") ?: ""
    val tempUnit = prefs.getString("temp_unit", "c") ?: "c"

    val html = fetch(lat, lon, placeName)
    val state = extractState(html) ?: return
    val weatherRoot = state.optJSONObject("WeatherData")?.optJSONObject("_@STATE@_") ?: return

    val cc = weatherRoot.optJSONObject("currentCondition") ?: JSONObject()
    val raw = cc.optJSONObject("currentRaw") ?: JSONObject()
    val forecast = weatherRoot.optJSONArray("forecast")
    val today = forecast?.optJSONObject(0) ?: JSONObject()
    val temp = finite(raw.optDouble("temp", Double.NaN))
      ?: finite(cc.optDouble("currentTemperature", Double.NaN))
    val cap = raw.optString("cap").ifBlank { cc.optString("shortCap") }
    val high = finite(today.optDouble("highTemp", Double.NaN))
    val low = finite(today.optDouble("lowTemp", Double.NaN))
    val symbol = raw.optString("symbol")
    val updated = weatherRoot.optString("lastUpdated")

    // ---- 写入桌面小组件快照 ----
    val alertsArr = weatherRoot.optJSONArray("alertsInfoList") ?: JSONArray()
    val snap = JSONObject()
    snap.put("name", placeName)
    if (temp != null) snap.put("temp", temp) else snap.put("temp", JSONObject.NULL)
    if (high != null) snap.put("high", high) else snap.put("high", JSONObject.NULL)
    if (low != null) snap.put("low", low) else snap.put("low", JSONObject.NULL)
    snap.put("cap", cap)
    snap.put("symbol", symbol)
    snap.put("updated", updated)
    snap.put("alertCount", alertsArr.length())
    snap.put("ts", System.currentTimeMillis())
    prefs.edit().putString("widget_json", snap.toString()).apply()
    WeatherWidgetProvider.updateAll(context)

    // ---- 气象预警 ----
    if (alertsOn) {
      val currentKeys = ArrayList<String>()
      val newAlerts = ArrayList<Pair<String, String>>()
      val seen = readStringList(prefs.getString("seen_alerts", "[]") ?: "[]")
      for (i in 0 until alertsArr.length()) {
        val a = alertsArr.optJSONObject(i) ?: continue
        val title = a.optString("title").ifBlank { a.optString("event") }.ifBlank { "气象预警" }
        val start = a.optString("start")
        val key = "$title|$start"
        currentKeys.add(key)
        if (!seen.contains(key)) {
          val guide = a.optString("safetyGuide").ifBlank { a.optString("shortCap") }
          newAlerts.add(key to (if (guide.isBlank() || guide == title) title else "$title：$guide"))
        }
      }
      newAlerts.take(2).forEach { (_, body) ->
        NotifyHelper.show(
          context,
          "alert",
          "气象预警 · ${placeName.ifBlank { "当前位置" }}",
          body.take(180)
        )
      }
      prefs.edit().putString("seen_alerts", JSONArray(currentKeys).toString()).apply()
    }

    val cal = Calendar.getInstance()
    val todayKey = String.format(Locale.US, "%04d-%02d-%02d", cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH))
    val nowMinutes = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)

    // ---- 每日天气简报 ----
    if (dailyOn) {
      val (dh, dm) = parseTime(prefs.getString("daily_time", "07:30"), 7, 30)
      val sentDate = prefs.getString("last_daily_date", "") ?: ""
      if (nowMinutes >= dh * 60 + dm && sentDate != todayKey) {
        val feels = finite(raw.optDouble("feels", Double.NaN))
        val pop = finite(today.optDouble("precipitation", Double.NaN))
        val parts = ArrayList<String>()
        if (cap.isNotBlank()) parts.add(cap)
        if (low != null && high != null) parts.add("${fmtTemp(low, tempUnit)}~${fmtTemp(high, tempUnit)}")
        if (feels != null) parts.add("体感 ${fmtTemp(feels, tempUnit)}")
        if (pop != null) parts.add("降水概率 ${Math.round(pop)}%")
        if (alertsArr.length() > 0) parts.add("有 ${alertsArr.length()} 条气象预警")
        val brief = parts.joinToString("，").ifBlank { "今天天气以实况为准，出门前记得查看最新预报。" }
        NotifyHelper.show(context, "daily", "每日天气 · ${placeName.ifBlank { "当前位置" }}", brief.take(200))
        prefs.edit().putString("last_daily_date", todayKey).apply()
      }
    }

    // ---- 明日预报提醒 ----
    if (tomorrowOn) {
      val (th, tm) = parseTime(prefs.getString("tomorrow_time", "20:30"), 20, 30)
      val sentDate = prefs.getString("last_tomorrow_date", "") ?: ""
      val tom = forecast?.optJSONObject(1)
      if (tom != null && nowMinutes >= th * 60 + tm && sentDate != todayKey) {
        val tCap = tom.optString("dayCap").ifBlank { tom.optString("nightCap") }.ifBlank { "多云" }
        val tHigh = finite(tom.optDouble("highTemp", Double.NaN))
        val tLow = finite(tom.optDouble("lowTemp", Double.NaN))
        val tPop = finite(tom.optDouble("precipitation", Double.NaN))
        val parts = ArrayList<String>()
        parts.add(tCap)
        if (tLow != null && tHigh != null) parts.add("${fmtTemp(tLow, tempUnit)}~${fmtTemp(tHigh, tempUnit)}")
        if (tPop != null) parts.add("降水概率 ${Math.round(tPop)}%")
        if (high != null && tHigh != null) {
          val diff = tHigh - high
          if (diff <= -3.0) parts.add("较今日降温 ${Math.round(Math.abs(diff))}°")
          else if (diff >= 3.0) parts.add("较今日升温 ${Math.round(diff)}°")
        }
        NotifyHelper.show(context, "tomorrow", "明日预报 · ${placeName.ifBlank { "当前位置" }}", parts.joinToString("，").take(200))
        prefs.edit().putString("last_tomorrow_date", todayKey).apply()
      }
    }

    // ---- 短时降雨提醒 ----
    if (rainOn) checkRain(context, prefs, weatherRoot, placeName)
  }

  private fun parseTime(raw: String?, defH: Int, defM: Int): Pair<Int, Int> {
    val m = Regex("^(\\d{1,2}):(\\d{2})$").find(raw ?: "")
    if (m != null) {
      val h = m.groupValues[1].toIntOrNull() ?: defH
      val mi = m.groupValues[2].toIntOrNull() ?: defM
      if (h in 0..23 && mi in 0..59) return h to mi
    }
    return defH to defM
  }

  private fun fmtTemp(v: Double?, unit: String): String {
    if (v == null) return "--"
    val n = if (unit == "f") v * 9.0 / 5.0 + 32.0 else v
    return "${Math.round(n)}°"
  }

  private fun checkRain(context: Context, prefs: SharedPreferences, weatherRoot: JSONObject, placeName: String) {
    val nc = weatherRoot.optJSONObject("nowcasting") ?: return
    val arr = nc.optJSONArray("precipitation") ?: return
    if (arr.length() < 2) return
    val values = ArrayList<Double>()
    for (i in 0 until arr.length()) {
      val v = arr.optDouble(i, 0.0)
      values.add(if (v.isFinite()) v else 0.0)
    }
    val step = finite(nc.optDouble("minutesBetweenHorrizons", 4.0)) ?: 4.0
    val nowRain = values[0] > 0.08 || nc.optBoolean("isRaining", false)
    if (nowRain) return
    val window = maxOf(2, minOf(values.size, Math.ceil(30.0 / step).toInt() + 1))
    var maxFuture = 0.0
    var firstIndex = -1
    for (i in 1 until window) {
      if (values[i] > maxFuture) maxFuture = values[i]
      if (values[i] >= 0.1 && firstIndex < 0) firstIndex = i
    }
    if (maxFuture < 0.1 || firstIndex < 0) return
    val now = System.currentTimeMillis()
    val last = prefs.getLong("last_rain_at", 0L)
    if (now - last < 2 * 60 * 60 * 1000L) return
    val summary = nc.optString("summary").ifBlank { nc.optString("shortSummary") }
      .ifBlank { "约 ${Math.round(firstIndex * step).toInt()} 分钟后有降水，请带好雨具" }
    NotifyHelper.show(
      context,
      "rain",
      "降雨提醒 · ${placeName.ifBlank { "当前位置" }}",
      summary
    )
    prefs.edit().putLong("last_rain_at", now).apply()
  }

  private fun finite(v: Double): Double? = if (v.isFinite()) v else null

  private fun readStringList(raw: String): List<String> {
    return try {
      val arr = JSONArray(raw)
      (0 until arr.length()).map { arr.optString(it) }
    } catch (_: Exception) {
      emptyList()
    }
  }

  private fun fetch(lat: Double, lon: Double, label: String): String {
    val loc = JSONObject()
      .put("l", label)
      .put("r", "")
      .put("r2", "")
      .put("c", "中华人民共和国")
      .put("i", "CN")
      .put("g", "zh-cn")
      .put("x", lon.toString())
      .put("y", lat.toString())
      .toString()
    val b64 = Base64.encodeToString(loc.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
    val encoded = URLEncoder.encode(b64, "UTF-8")
    val url = URL("https://www.msn.cn/zh-cn/weather/forecast/in-loc?loc=$encoded&weadegreetype=C")
    val conn = (url.openConnection() as HttpURLConnection).apply {
      requestMethod = "GET"
      connectTimeout = 15000
      readTimeout = 20000
      setRequestProperty("User-Agent", UA)
      setRequestProperty("Accept-Language", "zh-CN,zh;q=0.9")
      setRequestProperty("Accept", "text/html,application/xhtml+xml")
    }
    try {
      val code = conn.responseCode
      if (code !in 200..299) throw IOException("MSN HTTP $code")
      return conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
    } finally {
      conn.disconnect()
    }
  }

  private fun extractState(html: String): JSONObject? {
    val start = html.indexOf(REDUX_MARKER)
    if (start < 0) return null
    val from = start + REDUX_MARKER.length
    val end = html.indexOf("</script>", from)
    if (end < 0) return null
    return try {
      JSONObject(html.substring(from, end))
    } catch (_: Exception) {
      null
    }
  }
}
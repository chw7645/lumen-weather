package com.lumen.weather

import android.app.Activity
import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONArray

@InvokeArg
class SetDarkArgs {
  var dark: Boolean = false
}

@InvokeArg
class NotifyArgs {
  var title: String = ""
  var body: String = ""
  var kind: String = "general"
}

@InvokeArg
class MonitorArgs {
  var alerts: Boolean = true
  var rain: Boolean = true
  var daily: Boolean = false
  var dailyTime: String = "07:30"
  var tomorrow: Boolean = false
  var tomorrowTime: String = "20:30"
  var placeName: String = ""
  var lat: Double = 0.0
  var lon: Double = 0.0
  var tempUnit: String = "c"
}

@InvokeArg
class WidgetArgs {
  var payload: String = ""
}

@InvokeArg
class MarkArgs {
  var alertKeys: List<String>? = null
  var lastRainAt: Long? = null
}

/**
 * Android 原生桥接：
 * 1. 系统深浅色 / 系统栏图标同步；
 * 2. 通知权限、前台通知；
 * 3. 后台预警/降雨监测（JobScheduler 约 15 分钟一次）；
 * 4. 桌面小组件快照同步与通知去重状态同步。
 */
@TauriPlugin
class SystemBarsPlugin(private val activity: Activity) : Plugin(activity) {
  private val prefs by lazy {
    activity.getSharedPreferences(NotifyHelper.PREFS, Context.MODE_PRIVATE)
  }

  private fun isSystemDark(): Boolean {
    val mode = activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
    return mode == Configuration.UI_MODE_NIGHT_YES
  }

  @Command
  fun getSystemDark(invoke: Invoke) {
    val result = JSObject()
    result.put("dark", isSystemDark())
    invoke.resolve(result)
  }

  @Command
  fun setDark(invoke: Invoke) {
    val args = invoke.parseArgs(SetDarkArgs::class.java)
    activity.runOnUiThread {
      try {
        val window = activity.window
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = !args.dark
        controller.isAppearanceLightNavigationBars = !args.dark
        invoke.resolve()
      } catch (e: Exception) {
        invoke.reject(e.message ?: "无法设置系统栏样式")
      }
    }
  }

  @Command
  fun requestNotificationPermission(invoke: Invoke) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        ContextCompat.checkSelfPermission(activity, android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
      ) {
        activity.runOnUiThread {
          ActivityCompat.requestPermissions(
            activity,
            arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),
            9401
          )
        }
      }
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message ?: "无法请求通知权限")
    }
  }

  @Command
  fun notify(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(NotifyArgs::class.java)
      NotifyHelper.show(activity.applicationContext, args.kind, args.title, args.body)
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message ?: "发送通知失败")
    }
  }

  @Command
  fun configureBackground(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(MonitorArgs::class.java)
      prefs.edit()
        .putBoolean("alerts", args.alerts)
        .putBoolean("rain", args.rain)
        .putBoolean("daily", args.daily)
        .putString("daily_time", args.dailyTime)
        .putBoolean("tomorrow", args.tomorrow)
        .putString("tomorrow_time", args.tomorrowTime)
        .putString("place_name", args.placeName)
        .putFloat("lat", args.lat.toFloat())
        .putFloat("lon", args.lon.toFloat())
        .putString("temp_unit", args.tempUnit)
        .apply()
      scheduleJobs(args.alerts || args.rain || args.daily || args.tomorrow)
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message ?: "无法配置后台提醒")
    }
  }

  private fun scheduleJobs(enabled: Boolean) {
    val scheduler = activity.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
    val component = ComponentName(activity, WeatherMonitorJobService::class.java)
    scheduler.cancel(41001)
    scheduler.cancel(41002)
    if (!enabled) return
    try {
      val periodic = JobInfo.Builder(41001, component)
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setPeriodic(15 * 60 * 1000L)
        .setPersisted(true)
        .build()
      scheduler.schedule(periodic)
      // 配置变化（开启提醒 / 切换城市）后尽快同步一次
      val immediate = JobInfo.Builder(41002, component)
        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
        .setOverrideDeadline(3000)
        .build()
      scheduler.schedule(immediate)
    } catch (_: Exception) {
      // 部分系统限制 JobScheduler 时忽略，不影响前台使用
    }
  }

  @Command
  fun syncWidget(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(WidgetArgs::class.java)
      prefs.edit().putString("widget_json", args.payload).apply()
      WeatherWidgetProvider.updateAll(activity.applicationContext)
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message ?: "更新桌面小组件失败")
    }
  }

  @Command
  fun markNotified(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(MarkArgs::class.java)
      val editor = prefs.edit()
      args.alertKeys?.let { keys ->
        editor.putString("seen_alerts", JSONArray(keys).toString())
      }
      val rainAt = args.lastRainAt ?: 0L
      if (rainAt > 0L) editor.putLong("last_rain_at", rainAt)
      editor.apply()
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message ?: "同步通知状态失败")
    }
  }
}
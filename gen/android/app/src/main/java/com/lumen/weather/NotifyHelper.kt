package com.lumen.weather

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/** 原生通知统一入口：插件前台提醒与后台 JobService 共用。 */
object NotifyHelper {
  const val PREFS = "lumen_monitor"

  fun ensureChannels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val alerts = NotificationChannel("lumen_alerts", "气象预警", NotificationManager.IMPORTANCE_HIGH).apply {
      description = "寒潮、暴雨、大风等气象预警"
    }
    val rain = NotificationChannel("lumen_rain", "降雨提醒", NotificationManager.IMPORTANCE_DEFAULT).apply {
      description = "未来短时降水提醒"
    }
    val general = NotificationChannel("lumen_general", "应用通知", NotificationManager.IMPORTANCE_DEFAULT)
    nm.createNotificationChannel(alerts)
    nm.createNotificationChannel(rain)
    nm.createNotificationChannel(general)
  }

  fun show(context: Context, kind: String, title: String, body: String) {
    ensureChannels(context)
    val channel = when (kind) {
      "alert" -> "lumen_alerts"
      "rain" -> "lumen_rain"
      else -> "lumen_general"
    }
    val id = when (kind) {
      "alert" -> 41001
      "rain" -> 41002
      "daily" -> 41004
      "tomorrow" -> 41005
      else -> 41003
    }
    val intent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    } else {
      PendingIntent.FLAG_UPDATE_CURRENT
    }
    val pi = PendingIntent.getActivity(context, id, intent, flags)
    val builder = NotificationCompat.Builder(context, channel)
      .setSmallIcon(R.drawable.ic_stat_lumen)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setContentIntent(pi)
      .setAutoCancel(true)
      .setOnlyAlertOnce(false)
      .setPriority(if (kind == "alert") NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
    try {
      NotificationManagerCompat.from(context).notify(id, builder.build())
    } catch (_: SecurityException) {
      // Android 13+ 未授予通知权限时静默失败，前端设置页会引导授权
    }
  }
}
package cn.bird88.birdtodo

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat

/**
 * 闹钟到点后的通知投递。
 * 点击通知带着目标回到 MainActivity，前端再去定位到具体待办或日程。
 */
class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != ACTION) return
    val id = intent.getStringExtra("id") ?: return
    val title = intent.getStringExtra("title") ?: "玄鸟待办"
    val body = intent.getStringExtra("body") ?: ""
    val target = intent.getStringExtra("target") ?: ""

    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      if (manager.getNotificationChannel(CHANNEL_ID) == null) {
        val channel = NotificationChannel(CHANNEL_ID, "到点提醒", NotificationManager.IMPORTANCE_HIGH).apply {
          description = "玄鸟待办的待办与日程提醒"
        }
        manager.createNotificationChannel(channel)
      }
    }

    val contentIntent = Intent(context, MainActivity::class.java).apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
      putExtra(MainActivity.EXTRA_TARGET, target)
      data = Uri.parse("birdtodo://reminder/${Uri.encode(id)}")
    }
    val launch = PendingIntent.getActivity(
      context,
      id.hashCode(),
      contentIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val notification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setAutoCancel(true)
      .setContentIntent(launch)
      .build()

    try {
      manager.notify(id.hashCode(), notification)
    } catch (err: SecurityException) {
      // Android 13+ 未授权通知：应用内仍能看到提醒列表，不重复打扰
    }
  }

  companion object {
    private const val ACTION = "cn.bird88.birdtodo.REMINDER"
    private const val CHANNEL_ID = "birdtodo_reminders"
  }
}

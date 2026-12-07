package cn.bird88.birdtodo

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log

/**
 * 用系统 AlarmManager 排期「已同步提醒」。
 *
 * - 每次同步整体覆盖：先撤掉上一轮排的闹钟，再挂新的，服务端取消的计划随之消失；
 * - Android 12+ 若没有精确闹钟权限，退化为 setAndAllowWhileIdle，仍然会响，只是时间可能有几分钟偏差；
 * - 计划存在 SharedPreferences 里，进程被杀后依然能撤销。
 */
object ReminderAlarm {
  private const val TAG = "birdtodo"
  private const val PREFS = "birdtodo_reminders"
  private const val KEY_IDS = "scheduled_ids"
  private const val ACTION = "cn.bird88.birdtodo.REMINDER"

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun pendingIntent(context: Context, id: String, flags: Int): PendingIntent {
    val intent = Intent(context, ReminderReceiver::class.java).apply {
      action = ACTION
      putExtra("id", id)
    }
    return PendingIntent.getBroadcast(context, id.hashCode(), intent, flags or PendingIntent.FLAG_IMMUTABLE)
  }

  @JvmStatic
  fun scheduleAll(
    context: Context,
    ids: Array<String>,
    titles: Array<String>,
    bodies: Array<String>,
    targets: Array<String>,
    times: LongArray
  ) {
    cancelAll(context, emptyArray())
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val scheduled = mutableSetOf<String>()
    for (index in ids.indices) {
      val fireAt = times.getOrNull(index) ?: 0L
      if (fireAt <= System.currentTimeMillis()) continue
      val id = ids[index]
      val intent = Intent(context, ReminderReceiver::class.java).apply {
        action = ACTION
        putExtra("id", id)
        putExtra("title", titles.getOrElse(index) { "提醒" })
        putExtra("body", bodies.getOrElse(index) { "" })
        putExtra("target", targets.getOrElse(index) { "" })
      }
      val pending = PendingIntent.getBroadcast(
        context,
        id.hashCode(),
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
      try {
        val canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || alarmManager.canScheduleExactAlarms()
        if (canExact) {
          alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fireAt, pending)
        } else {
          alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, fireAt, pending)
        }
        scheduled.add(id)
      } catch (err: SecurityException) {
        Log.w(TAG, "排期提醒失败：$id", err)
      }
    }
    prefs(context).edit().putStringSet(KEY_IDS, scheduled).apply()
    Log.i(TAG, "已排期提醒 ${scheduled.size} 条")
  }

  @JvmStatic
  fun cancelAll(context: Context, ids: Array<String>) {
    val store = prefs(context)
    val known = store.getStringSet(KEY_IDS, emptySet()) ?: emptySet()
    val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    for (id in known + ids) {
      val pending = pendingIntent(context, id, PendingIntent.FLAG_UPDATE_CURRENT)
      alarmManager.cancel(pending)
      pending.cancel()
    }
    store.edit().remove(KEY_IDS).apply()
  }
}

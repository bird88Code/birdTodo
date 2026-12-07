package cn.bird88.birdtodo

import android.content.Intent
import android.os.Bundle
import androidx.activity.enableEdgeToEdge

/**
 * 唯一入口 Activity。
 *
 * 提醒通知被点时，ReminderReceiver 会把目标（type:uid:fireAt）写进 Intent；
 * 这里先把它暂存下来，前端启动/回到前台后通过 reminder_take_opened 取走并跳转。
 * 用 singleTask + onNewIntent，应用已在后台时不会重建页面。
 */
class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    AppContextHolder.context = applicationContext
    captureTarget(intent)
    super.onCreate(savedInstanceState)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    captureTarget(intent)
  }

  private fun captureTarget(intent: Intent?) {
    val target = intent?.getStringExtra(EXTRA_TARGET) ?: return
    pendingTarget = target
    intent.removeExtra(EXTRA_TARGET)
  }

  companion object {
    const val EXTRA_TARGET = "cn.bird88.birdtodo.REMINDER_TARGET"

    @Volatile
    private var pendingTarget: String? = null

    /** 只返回一次，避免每次回到前台都重复跳转。 */
    @JvmStatic
    fun takeTarget(): String? {
      val value = pendingTarget
      pendingTarget = null
      return value
    }
  }
}

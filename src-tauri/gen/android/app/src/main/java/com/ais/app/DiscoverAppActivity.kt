package com.ais.app

import android.content.Intent

/**
 * 发现模块小应用的独立窗口 Activity：由前端通过
 * `new WebviewWindow(label, { activityName: 'DiscoverAppActivity' })` 启动。
 * 每次都以独立任务出现在系统最近任务列表中，可与主窗口自由切换。
 */
class DiscoverAppActivity : BaseTauriActivity() {
  private var windowLabel: String? = null

  /** 记录当前应用窗口标签与所在任务，便于主窗口再次打开时前置已有任务 */
  fun registerWindowTask(label: String) {
    windowLabel = label
    taskIds[label] = taskId
  }

  /** 独立任务关闭时切回主窗口任务，保持返回行为与主窗口一致 */
  override fun finishAppWindow() {
    if (intent.getBooleanExtra(EXTRA_APP_TASK, false)) {
      val main = Intent(this, MainActivity::class.java)
      main.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      startActivity(main)
    }
    finish()
  }

  override fun onDestroy() {
    val label = windowLabel
    if (label != null && taskIds[label] == taskId) {
      taskIds.remove(label)
    }
    super.onDestroy()
  }

  companion object {
    private val taskIds = mutableMapOf<String, Int>()

    /** 查询指定应用窗口当前所在的任务 id */
    fun findTaskId(label: String): Int? = taskIds[label]
  }
}

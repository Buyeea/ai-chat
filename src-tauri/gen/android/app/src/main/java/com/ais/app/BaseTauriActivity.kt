package com.ais.app

import android.app.ActivityManager
import android.content.Intent
import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Tauri Activity 公共基类：主窗口与发现应用独立窗口共用同一套
 * 边到边 insets 适配、系统文件选择器（SAF）授权结果转发与跨任务切换。
 */
abstract class BaseTauriActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    applyWindowInsets()
  }

  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    if (SafFs.onActivityResult(this, requestCode, resultCode, data)) {
      return
    }
    super.onActivityResult(requestCode, resultCode, data)
  }

  /** 发现应用以独立任务启动，在最近任务列表中与主窗口并列显示，便于相互切换 */
  override fun startActivity(intent: Intent) {
    if (intent.component?.className == DiscoverAppActivity::class.java.name) {
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK)
      intent.putExtra(EXTRA_APP_TASK, true)
    }
    super.startActivity(intent)
  }

  /** 关闭当前独立应用窗口：默认直接结束当前 Activity，发现应用窗口会先切回主窗口任务 */
  open fun finishAppWindow() {
    finish()
  }

  /** 记录发现应用窗口与系统任务的对应关系，供主窗口再次打开时前置已有任务 */
  fun registerDiscoverTask(label: String) {
    (this as? DiscoverAppActivity)?.registerWindowTask(label)
  }

  /** 把指定发现应用窗口所在任务移到前台；任务已不存在时忽略 */
  fun focusDiscoverTask(label: String) {
    val taskId = DiscoverAppActivity.findTaskId(label) ?: return
    val manager = getSystemService(ActivityManager::class.java)
    manager.appTasks.firstOrNull { it.taskInfo?.taskId == taskId }?.moveToFront()
  }

  /**
   * 边到边模式（Android 15+ 强制）下系统栏与软键盘会覆盖页面：
   * 为内容区预留状态栏、导航栏与键盘高度，Web 页面始终在可见区域内布局，
   * 并返回 CONSUMED 避免 WebView 再按系统栏二次调整。
   */
  private fun applyWindowInsets() {
    val content = findViewById<View>(android.R.id.content) ?: return
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
    ViewCompat.requestApplyInsets(content)
  }

  companion object {
    /** 标记该 Activity 以独立任务启动，关闭时需切回主窗口任务 */
    const val EXTRA_APP_TASK = "com.ais.app.extra.APP_TASK"
  }
}

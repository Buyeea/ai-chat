package com.ais.app

import android.content.Intent
import android.os.Bundle
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * Tauri Activity 公共基类：主窗口与发现应用独立窗口共用同一套
 * 边到边 insets 适配与系统文件选择器（SAF）授权结果转发。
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
}

package com.ais.app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import java.io.File

/**
 * Android 系统集成桥接：
 * - 用 FileProvider 把缓存目录中的预览文件转为 content:// 地址交给系统默认程序；
 * - 同步状态栏/导航栏的图标明暗与背景色，使系统栏与应用主题一致。
 */
object SystemBridge {
    private const val FILE_PROVIDER_SUFFIX = ".fileprovider"

    @JvmStatic
    fun openFile(context: Context, path: String) {
        val file = File(path)
        if (!file.isFile) {
            throw IllegalStateException("预览文件不存在：$path")
        }
        val uri = try {
            FileProvider.getUriForFile(context, context.packageName + FILE_PROVIDER_SUFFIX, file)
        } catch (error: Exception) {
            throw IllegalStateException("生成文件地址失败：${error.message}", error)
        }
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, mimeTypeFor(file.name))
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(intent)
        } catch (error: ActivityNotFoundException) {
            throw IllegalStateException("没有可打开该文件的应用", error)
        } catch (error: Exception) {
            throw IllegalStateException("打开文件失败：${error.message}", error)
        }
    }

    @JvmStatic
    fun setSystemBars(activity: Activity, dark: Boolean, color: String) {
        activity.runOnUiThread {
            try {
                activity.window.decorView.setBackgroundColor(Color.parseColor(color))
            } catch (_: IllegalArgumentException) {
                // 颜色格式异常时保持现有背景
            }
            val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
            controller.isAppearanceLightStatusBars = !dark
            controller.isAppearanceLightNavigationBars = !dark
        }
    }

    private fun mimeTypeFor(name: String): String {
        val extension = name.substringAfterLast('.', "").lowercase()
        if (extension.isEmpty()) {
            return "application/octet-stream"
        }
        val known = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension)
        if (known != null) {
            return known
        }
        // MimeTypeMap 未收录的常见办公/文本格式补充映射
        return when (extension) {
            "md", "markdown" -> "text/markdown"
            "csv" -> "text/csv"
            "json" -> "application/json"
            "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            "xlsx" -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation"
            else -> "application/octet-stream"
        }
    }
}

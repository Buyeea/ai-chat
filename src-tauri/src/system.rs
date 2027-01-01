use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use tauri::AppHandle;
#[cfg(target_os = "android")]
use tauri::Manager;
#[cfg(not(target_os = "android"))]
use tauri_plugin_opener::OpenerExt;

const BASE64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/**
 * 系统集成命令：
 * - 临时预览文件写入缓存/临时目录后交给系统默认程序打开；Android 端经 FileProvider
 *   生成 content:// 地址，避免 file:// 外传被系统拒绝；
 * - 同步 Android 状态栏/导航栏的图标明暗与背景色，桌面端为空操作；
 * - 独立应用窗口到达最底层时结束当前 Android 任务并切回主窗口，同时支持登记与前置已有应用任务。
 */

/** 把传入的文件名清理为安全的单段文件名 */
fn sanitize_name(name: &str) -> String {
    let safe_name: String = name
        .chars()
        .map(|c| if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c })
        .collect();
    let safe_name = safe_name.trim().trim_matches('.').to_string();
    if safe_name.is_empty() {
        "preview".to_string()
    } else {
        safe_name
    }
}

/// 把二进制内容写入预览目录（按文件名隔离）后交给系统默认程序打开，用于 blob 预览
#[tauri::command]
pub async fn open_temp_file(
    app: AppHandle,
    webview: tauri::Webview,
    name: String,
    data: String,
) -> Result<(), String> {
    let file_name = sanitize_name(&name);
    let bytes = if data.is_empty() {
        Vec::new()
    } else {
        BASE64
            .decode(data.as_bytes())
            .map_err(|error| format!("预览内容解码失败：{error}"))?
    };
    let dir = preview_dir(&app)?;
    fs::create_dir_all(&dir).map_err(|error| format!("创建预览目录失败：{error}"))?;
    let path = dir.join(file_name);
    fs::write(&path, &bytes).map_err(|error| format!("写入预览文件失败：{error}"))?;
    open_preview(&app, &webview, &path).await
}

#[cfg(target_os = "android")]
fn preview_dir(app: &AppHandle) -> Result<PathBuf, String> {
    // 缓存目录与 FileProvider 的 cache-path 配置对应
    app.path()
        .app_cache_dir()
        .map(|dir| dir.join("ais-preview"))
        .map_err(|error| format!("获取缓存目录失败：{error}"))
}

#[cfg(not(target_os = "android"))]
fn preview_dir(_app: &AppHandle) -> Result<PathBuf, String> {
    Ok(std::env::temp_dir().join("ais-preview"))
}

#[cfg(target_os = "android")]
async fn open_preview(
    _app: &AppHandle,
    webview: &tauri::Webview,
    path: &Path,
) -> Result<(), String> {
    let path = path.to_string_lossy().into_owned();
    crate::android::dispatch(webview.clone(), move |env, activity| {
        crate::android::call_void_string(env, activity, "com.ais.app.SystemBridge", "openFile", &path)
    })
    .await
}

#[cfg(not(target_os = "android"))]
async fn open_preview(app: &AppHandle, _webview: &tauri::Webview, path: &Path) -> Result<(), String> {
    app.opener()
        .open_path(path.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|error| error.to_string())
}

/// 同步 Android 状态栏/导航栏图标明暗与背景色；桌面端为空操作
#[tauri::command]
pub async fn set_system_bars(webview: tauri::Webview, dark: bool, color: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        crate::android::dispatch(webview, move |env, activity| {
            crate::android::call_set_system_bars(env, activity, dark, &color)
        })
        .await
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (&webview, dark, color);
        Ok(())
    }
}

/// 关闭当前 Android 独立应用窗口（按返回键到达最底层时使用），关闭后切回主窗口任务；桌面端为空操作
#[tauri::command]
pub async fn finish_activity(webview: tauri::Webview) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        crate::android::dispatch(webview, move |env, activity| {
            env.call_method(activity, "finishAppWindow", "()V", &[])
                .map(|_| ())
                .map_err(|error| crate::android::to_error(env, error))
        })
        .await
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = webview;
        Ok(())
    }
}

/// 记录当前 Android 独立应用窗口与系统任务的对应关系，便于再次打开时前置已有任务；桌面端为空操作
#[tauri::command]
pub async fn register_app_window(webview: tauri::Webview) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let label = webview.label().to_string();
        crate::android::dispatch(webview, move |env, activity| {
            crate::android::call_activity_void_string(env, activity, "registerDiscoverTask", &label)
        })
        .await
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = webview;
        Ok(())
    }
}

/// 把已打开的 Android 独立应用窗口所在任务移到前台；桌面端为空操作
#[tauri::command]
pub async fn focus_app_task(webview: tauri::Webview, label: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        crate::android::dispatch(webview, move |env, activity| {
            crate::android::call_activity_void_string(env, activity, "focusDiscoverTask", &label)
        })
        .await
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (webview, label);
        Ok(())
    }
}

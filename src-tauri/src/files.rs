use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

const BASE64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/**
 * 原生文件系统命令：
 * - 桌面端直接读写本机路径；Android 端对 `saf://` 路径经 JNI 调用 Kotlin SafFs 走 SAF，
 *   其余路径仍走本机文件系统；
 * - 文本与二进制写入都先写同目录临时文件再改名，避免中断留下半截文件；
 * - 目录选择 / 另存为走系统对话框（Android 为 SAF 目录选择器 / 创建文档），
 *   外部链接与临时预览文件交给系统默认程序打开。
 */

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    /** 修改时间（毫秒时间戳） */
    pub modified: Option<u64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatInfo {
    pub is_dir: bool,
    pub size: u64,
    pub modified: Option<u64>,
}

fn modified_ms(metadata: &fs::Metadata) -> Option<u64> {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
}

fn decode_base64(data: &str) -> Result<Vec<u8>, String> {
    if data.is_empty() {
        return Ok(Vec::new());
    }
    BASE64
        .decode(data.as_bytes())
        .map_err(|error| format!("写入内容解码失败：{error}"))
}

// ---------------------------- 本机文件系统 ----------------------------

fn read_dir_host(path: String) -> Result<Vec<DirEntryInfo>, String> {
    let entries = fs::read_dir(&path).map_err(|error| format!("读取目录失败：{error}"))?;
    let mut result = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|error| error.to_string())?;
        let metadata = match entry.metadata() {
            Ok(metadata) => metadata,
            Err(_) => continue,
        };
        let modified = modified_ms(&metadata);
        result.push(DirEntryInfo {
            name: entry.file_name().to_string_lossy().into_owned(),
            path: entry.path().to_string_lossy().into_owned(),
            is_dir: metadata.is_dir(),
            size: if metadata.is_dir() { 0 } else { metadata.len() },
            modified,
        });
    }
    result.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(result)
}

fn stat_host(path: String) -> Result<Option<StatInfo>, String> {
    match fs::metadata(&path) {
        Ok(metadata) => Ok(Some(StatInfo {
            is_dir: metadata.is_dir(),
            size: if metadata.is_dir() { 0 } else { metadata.len() },
            modified: modified_ms(&metadata),
        })),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

fn read_bytes_host(path: String) -> Result<Vec<u8>, String> {
    fs::read(&path).map_err(|error| format!("读取文件失败：{error}"))
}

fn read_text_host(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|error| format!("读取文件失败：{error}"))
}

fn write_text_host(path: &str, content: &str) -> Result<(), String> {
    write_atomic(Path::new(path), content.as_bytes()).map_err(|error| format!("写入文件失败：{error}"))
}

fn write_base64_host(path: &str, data: &str) -> Result<(), String> {
    let bytes = decode_base64(data)?;
    write_atomic(Path::new(path), &bytes).map_err(|error| format!("写入文件失败：{error}"))
}

fn create_dir_host(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if target.is_dir() {
        return Ok(());
    }
    fs::create_dir_all(target).map_err(|error| format!("创建文件夹失败：{error}"))
}

fn remove_host(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    let metadata = fs::symlink_metadata(target).map_err(|error| format!("找不到目标：{error}"))?;
    if metadata.is_dir() {
        fs::remove_dir_all(target).map_err(|error| format!("删除文件夹失败：{error}"))
    } else {
        fs::remove_file(target).map_err(|error| format!("删除文件失败：{error}"))
    }
}

/** 先写同目录临时文件再改名，避免写入中断留下半截文件 */
fn write_atomic(path: &Path, content: &[u8]) -> std::io::Result<()> {
    let parent = path.parent().ok_or_else(|| std::io::Error::other("目标路径没有父目录"))?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| std::io::Error::other("目标路径缺少文件名"))?;
    let temp_path = parent.join(format!(".{file_name}.{}.tmp", std::process::id()));
    fs::write(&temp_path, content)?;
    if let Err(error) = fs::rename(&temp_path, path) {
        let _ = fs::remove_file(&temp_path);
        return Err(error);
    }
    Ok(())
}

// ---------------------------- 文件命令 ----------------------------

#[tauri::command]
pub async fn fs_read_dir(webview: tauri::Webview, path: String) -> Result<Vec<DirEntryInfo>, String> {
    #[cfg(target_os = "android")]
    if saf::is_saf_path(&path) {
        return saf::read_dir(&webview, &path).await;
    }
    let _ = &webview;
    read_dir_host(path)
}

#[tauri::command]
pub async fn fs_stat(webview: tauri::Webview, path: String) -> Result<Option<StatInfo>, String> {
    #[cfg(target_os = "android")]
    if saf::is_saf_path(&path) {
        return saf::stat(&webview, &path).await;
    }
    let _ = &webview;
    stat_host(path)
}

/** 读取文件原始字节，作为 ArrayBuffer 返回给页面 */
#[tauri::command]
pub async fn fs_read_bytes(webview: tauri::Webview, path: String) -> Result<tauri::ipc::Response, String> {
    #[cfg(target_os = "android")]
    if saf::is_saf_path(&path) {
        let bytes = saf::read_bytes(&webview, &path).await?;
        return Ok(tauri::ipc::Response::new(bytes));
    }
    let _ = &webview;
    Ok(tauri::ipc::Response::new(read_bytes_host(path)?))
}

#[tauri::command]
pub async fn fs_read_text(webview: tauri::Webview, path: String) -> Result<String, String> {
    #[cfg(target_os = "android")]
    if saf::is_saf_path(&path) {
        let bytes = saf::read_bytes(&webview, &path).await?;
        return String::from_utf8(bytes).map_err(|error| format!("读取文件失败：{error}"));
    }
    let _ = &webview;
    read_text_host(path)
}

#[tauri::command]
pub async fn fs_write_text(webview: tauri::Webview, path: String, content: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    if saf::is_saf_path(&path) {
        return saf::write_bytes(&webview, &path, content.into_bytes()).await;
    }
    let _ = &webview;
    write_text_host(&path, &content)
}

#[tauri::command]
pub async fn fs_write_base64(webview: tauri::Webview, path: String, data: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    if saf::is_saf_path(&path) {
        let bytes = decode_base64(&data)?;
        return saf::write_bytes(&webview, &path, bytes).await;
    }
    let _ = &webview;
    write_base64_host(&path, &data)
}

#[tauri::command]
pub async fn fs_create_dir(webview: tauri::Webview, path: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    if saf::is_saf_path(&path) {
        return saf::create_dir(&webview, &path).await;
    }
    let _ = &webview;
    create_dir_host(path)
}

#[tauri::command]
pub async fn fs_remove(webview: tauri::Webview, path: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    if saf::is_saf_path(&path) {
        return saf::remove(&webview, &path).await;
    }
    let _ = &webview;
    remove_host(path)
}

// ---------------------------- 系统对话框与外部打开 ----------------------------

#[cfg(desktop)]
fn file_path_from_dialog(file: Option<tauri_plugin_dialog::FilePath>) -> Option<String> {
    file.and_then(|file| file.into_path().ok())
        .map(|path| path.to_string_lossy().into_owned())
}

/** 桌面端走系统文件夹对话框；Android 走 SAF 目录选择器 */
#[tauri::command]
pub async fn pick_directory(app: AppHandle, webview: tauri::Webview) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        let _ = &webview;
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.dialog().file().pick_folder(move |folder| {
            let _ = tx.send(folder);
        });
        let folder = rx.await.map_err(|error| error.to_string())?;
        Ok(file_path_from_dialog(folder))
    }
    #[cfg(target_os = "android")]
    {
        let _ = &app;
        saf::pick_directory(&webview).await
    }
    #[cfg(all(mobile, not(target_os = "android")))]
    {
        let _ = (&app, &webview);
        Ok(None)
    }
}

/** 桌面端走系统另存为对话框；Android 走 SAF 创建文档 */
#[tauri::command]
pub async fn pick_save_path(
    app: AppHandle,
    default_name: String,
    webview: tauri::Webview,
) -> Result<Option<String>, String> {
    #[cfg(desktop)]
    {
        let _ = &webview;
        let (tx, rx) = tokio::sync::oneshot::channel();
        app.dialog()
            .file()
            .set_file_name(&default_name)
            .save_file(move |file| {
                let _ = tx.send(file);
            });
        let file = rx.await.map_err(|error| error.to_string())?;
        Ok(file_path_from_dialog(file))
    }
    #[cfg(target_os = "android")]
    {
        let _ = &app;
        saf::pick_save_path(&webview, &default_name).await
    }
    #[cfg(all(mobile, not(target_os = "android")))]
    {
        let _ = (&app, &default_name, &webview);
        Ok(None)
    }
}

#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|error| error.to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("只允许打开 http/https 链接".into());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|error| error.to_string())
}

/** 把二进制内容写入临时目录（按文件名隔离）后交给系统默认程序打开，用于 blob 预览 */
#[tauri::command]
pub fn open_temp_file(app: AppHandle, name: String, data: String) -> Result<(), String> {
    let safe_name: String = name
        .chars()
        .map(|c| if matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c })
        .collect();
    let safe_name = safe_name.trim().trim_matches('.').to_string();
    let file_name = if safe_name.is_empty() { "preview".to_string() } else { safe_name };
    let bytes = if data.is_empty() {
        Vec::new()
    } else {
        BASE64
            .decode(data.as_bytes())
            .map_err(|error| format!("预览内容解码失败：{error}"))?
    };
    let dir: PathBuf = std::env::temp_dir().join("ais-preview");
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let path = dir.join(file_name);
    write_atomic(&path, &bytes).map_err(|error| error.to_string())?;
    app.opener()
        .open_path(path.to_string_lossy().into_owned(), None::<&str>)
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "android")]
mod saf {
    use std::time::Duration;

    use jni::objects::{JByteArray, JClass, JObject, JString, JValue};
    use jni::JNIEnv;
    use tauri::Webview;
    use tokio::sync::oneshot;

    use super::{DirEntryInfo, StatInfo};

    const HELPER_CLASS: &str = "com.ais.app.SafFs";
    const CALL_TIMEOUT: Duration = Duration::from_secs(30);
    const PICK_TIMEOUT: Duration = Duration::from_secs(600);
    const PICK_INTERVAL: Duration = Duration::from_millis(150);
    const PENDING: &str = "__pending__";

    pub fn is_saf_path(path: &str) -> bool {
        path.starts_with("saf://")
    }

    enum SafError {
        Jni(jni::errors::Error),
        Message(String),
    }

    impl From<jni::errors::Error> for SafError {
        fn from(error: jni::errors::Error) -> Self {
            Self::Jni(error)
        }
    }

    impl From<std::str::Utf8Error> for SafError {
        fn from(error: std::str::Utf8Error) -> Self {
            Self::Message(format!("字符串编码无效：{error}"))
        }
    }

    type SafResult<T> = Result<T, SafError>;

    fn saf_error(env: &mut JNIEnv<'_>, error: SafError) -> String {
        match error {
            SafError::Jni(error) => to_error(env, error),
            SafError::Message(message) => message,
        }
    }

    async fn dispatch<T, F>(webview: Webview, action: F) -> Result<T, String>
    where
        T: Send + 'static,
        F: FnOnce(&mut JNIEnv<'_>, &JObject<'_>) -> Result<T, String> + Send + 'static,
    {
        let (tx, rx) = oneshot::channel();
        webview
            .with_webview(move |platform| {
                platform.jni_handle().exec(move |env, activity, _webview| {
                    let _ = tx.send(action(env, activity));
                });
            })
            .map_err(|error| format!("无法访问 Android 主线程：{error}"))?;
        match tokio::time::timeout(CALL_TIMEOUT, rx).await {
            Ok(Ok(result)) => result,
            Ok(Err(error)) => Err(format!("系统文件服务调用中断：{error}")),
            Err(_) => Err("系统文件服务响应超时".into()),
        }
    }

    pub async fn read_dir(webview: &Webview, path: &str) -> Result<Vec<DirEntryInfo>, String> {
        let path = path.to_string();
        let json = dispatch(webview.clone(), move |env, activity| call_string(env, activity, "readDir", &path)).await?;
        serde_json::from_str(&json).map_err(|error| format!("解析目录数据失败：{error}"))
    }

    pub async fn stat(webview: &Webview, path: &str) -> Result<Option<StatInfo>, String> {
        let path = path.to_string();
        let json = dispatch(webview.clone(), move |env, activity| call_string(env, activity, "stat", &path)).await?;
        if json == "null" {
            return Ok(None);
        }
        serde_json::from_str(&json)
            .map(Some)
            .map_err(|error| format!("解析文件信息失败：{error}"))
    }

    pub async fn read_bytes(webview: &Webview, path: &str) -> Result<Vec<u8>, String> {
        let path = path.to_string();
        dispatch(webview.clone(), move |env, activity| read_bytes_jni(env, activity, &path)).await
    }

    pub async fn write_bytes(webview: &Webview, path: &str, bytes: Vec<u8>) -> Result<(), String> {
        let path = path.to_string();
        dispatch(webview.clone(), move |env, activity| write_bytes_jni(env, activity, &path, bytes)).await
    }

    pub async fn create_dir(webview: &Webview, path: &str) -> Result<(), String> {
        let path = path.to_string();
        dispatch(webview.clone(), move |env, activity| call_void(env, activity, "createDirectory", &path)).await
    }

    pub async fn remove(webview: &Webview, path: &str) -> Result<(), String> {
        let path = path.to_string();
        dispatch(webview.clone(), move |env, activity| call_void(env, activity, "remove", &path)).await
    }

    pub async fn pick_directory(webview: &Webview) -> Result<Option<String>, String> {
        dispatch(webview.clone(), |env, activity| {
            start_picker_jni(env, activity, "startPickDirectory", None)
        })
        .await?;
        poll_picker(webview).await
    }

    pub async fn pick_save_path(webview: &Webview, default_name: &str) -> Result<Option<String>, String> {
        let name = default_name.to_string();
        dispatch(webview.clone(), move |env, activity| {
            start_picker_jni(env, activity, "startCreateDocument", Some(&name))
        })
        .await?;
        poll_picker(webview).await
    }

    /** SAF 选择器为系统 Activity 异步返回，轮询 Kotlin 侧结果直到用户完成或取消 */
    async fn poll_picker(webview: &Webview) -> Result<Option<String>, String> {
        let deadline = tokio::time::Instant::now() + PICK_TIMEOUT;
        loop {
            let response = dispatch(webview.clone(), |env, activity| poll_picker_jni(env, activity)).await?;
            if response == PENDING {
                if tokio::time::Instant::now() >= deadline {
                    return Err("等待选择位置超时".into());
                }
                tokio::time::sleep(PICK_INTERVAL).await;
                continue;
            }
            if response.is_empty() {
                return Ok(None);
            }
            return Ok(Some(response));
        }
    }

    // ---------------------------- JNI 调用 ----------------------------

    fn to_error(env: &mut JNIEnv<'_>, error: jni::errors::Error) -> String {
        if matches!(error, jni::errors::Error::JavaException) {
            if let Ok(throwable) = env.exception_occurred() {
                let _ = env.exception_clear();
                if let Ok(value) = env.call_method(&throwable, "getMessage", "()Ljava/lang/String;", &[]) {
                    if let Ok(object) = value.l() {
                        if !object.is_null() {
                            let text = JString::from(object);
                            let message = match env.get_string(&text) {
                                Ok(java_str) => {
                                    java_str.to_str().map(|value| value.to_string()).unwrap_or_default()
                                }
                                Err(_) => String::new(),
                            };
                            if !message.is_empty() {
                                return message;
                            }
                        }
                    }
                }
            }
        }
        format!("系统文件服务调用失败：{error}")
    }

    /** 通过 Activity 的 ClassLoader 加载应用类，避免 native 线程 FindClass 找不到应用类 */
    fn helper_class<'local>(env: &mut JNIEnv<'local>, activity: &JObject<'_>) -> SafResult<JClass<'local>> {
        let loader = env
            .call_method(activity, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
            .l()?;
        let name = env.new_string(HELPER_CLASS)?;
        let class = env
            .call_method(
                &loader,
                "loadClass",
                "(Ljava/lang/String;)Ljava/lang/Class;",
                &[JValue::Object(&name)],
            )?
            .l()?;
        Ok(JClass::from(class))
    }

    fn call_string(
        env: &mut JNIEnv<'_>,
        activity: &JObject<'_>,
        method: &str,
        path: &str,
    ) -> Result<String, String> {
        fn inner(
            env: &mut JNIEnv<'_>,
            activity: &JObject<'_>,
            method: &str,
            path: &str,
        ) -> SafResult<String> {
            let class = helper_class(env, activity)?;
            let path = env.new_string(path)?;
            let value = env
                .call_static_method(
                    &class,
                    method,
                    "(Landroid/content/Context;Ljava/lang/String;)Ljava/lang/String;",
                    &[JValue::Object(activity), JValue::Object(&path)],
                )?
                .l()?;
            if value.is_null() {
                return Ok(String::new());
            }
            let text = JString::from(value);
            let java_str = env.get_string(&text)?;
            Ok(java_str.to_str()?.to_string())
        }
        inner(env, activity, method, path).map_err(|error| saf_error(env, error))
    }

    fn call_void(
        env: &mut JNIEnv<'_>,
        activity: &JObject<'_>,
        method: &str,
        path: &str,
    ) -> Result<(), String> {
        fn inner(env: &mut JNIEnv<'_>, activity: &JObject<'_>, method: &str, path: &str) -> SafResult<()> {
            let class = helper_class(env, activity)?;
            let path = env.new_string(path)?;
            env.call_static_method(
                &class,
                method,
                "(Landroid/content/Context;Ljava/lang/String;)V",
                &[JValue::Object(activity), JValue::Object(&path)],
            )?;
            Ok(())
        }
        inner(env, activity, method, path).map_err(|error| saf_error(env, error))
    }

    fn read_bytes_jni(env: &mut JNIEnv<'_>, activity: &JObject<'_>, path: &str) -> Result<Vec<u8>, String> {
        fn inner(env: &mut JNIEnv<'_>, activity: &JObject<'_>, path: &str) -> SafResult<Vec<u8>> {
            let class = helper_class(env, activity)?;
            let path = env.new_string(path)?;
            let value = env
                .call_static_method(
                    &class,
                    "readBytes",
                    "(Landroid/content/Context;Ljava/lang/String;)[B",
                    &[JValue::Object(activity), JValue::Object(&path)],
                )?
                .l()?;
            let array = JByteArray::from(value);
            Ok(env.convert_byte_array(&array)?)
        }
        inner(env, activity, path).map_err(|error| saf_error(env, error))
    }

    fn write_bytes_jni(
        env: &mut JNIEnv<'_>,
        activity: &JObject<'_>,
        path: &str,
        bytes: Vec<u8>,
    ) -> Result<(), String> {
        fn inner(env: &mut JNIEnv<'_>, activity: &JObject<'_>, path: &str, bytes: &[u8]) -> SafResult<()> {
            let class = helper_class(env, activity)?;
            let path = env.new_string(path)?;
            let data = env.byte_array_from_slice(bytes)?;
            env.call_static_method(
                &class,
                "writeBytes",
                "(Landroid/content/Context;Ljava/lang/String;[B)V",
                &[JValue::Object(activity), JValue::Object(&path), JValue::Object(&data)],
            )?;
            Ok(())
        }
        inner(env, activity, path, &bytes).map_err(|error| saf_error(env, error))
    }

    fn start_picker_jni(
        env: &mut JNIEnv<'_>,
        activity: &JObject<'_>,
        method: &str,
        default_name: Option<&str>,
    ) -> Result<(), String> {
        fn inner(
            env: &mut JNIEnv<'_>,
            activity: &JObject<'_>,
            method: &str,
            default_name: Option<&str>,
        ) -> SafResult<()> {
            let class = helper_class(env, activity)?;
            match default_name {
                Some(name) => {
                    let name = env.new_string(name)?;
                    env.call_static_method(
                        &class,
                        method,
                        "(Landroid/app/Activity;Ljava/lang/String;)V",
                        &[JValue::Object(activity), JValue::Object(&name)],
                    )?;
                }
                None => {
                    env.call_static_method(&class, method, "(Landroid/app/Activity;)V", &[JValue::Object(activity)])?;
                }
            }
            Ok(())
        }
        inner(env, activity, method, default_name).map_err(|error| saf_error(env, error))
    }

    fn poll_picker_jni(env: &mut JNIEnv<'_>, activity: &JObject<'_>) -> Result<String, String> {
        fn inner(env: &mut JNIEnv<'_>, activity: &JObject<'_>) -> SafResult<String> {
            let class = helper_class(env, activity)?;
            let value = env
                .call_static_method(&class, "pollPickResult", "()Ljava/lang/String;", &[])?
                .l()?;
            if value.is_null() {
                return Ok(String::new());
            }
            let text = JString::from(value);
            let java_str = env.get_string(&text)?;
            Ok(java_str.to_str()?.to_string())
        }
        inner(env, activity).map_err(|error| saf_error(env, error))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_reads_and_lists_directory() {
        let dir = std::env::temp_dir().join(format!("ais-files-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("note.md");
        write_text_host(&file.to_string_lossy(), "# 标题").unwrap();
        assert_eq!(read_text_host(file.to_string_lossy().into_owned()).unwrap(), "# 标题");
        let entries = read_dir_host(dir.to_string_lossy().into_owned()).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name, "note.md");
        assert!(!entries[0].is_dir);
        assert_eq!(entries[0].size, "# 标题".len() as u64);
        let sub = dir.join("sub");
        create_dir_host(sub.to_string_lossy().into_owned()).unwrap();
        let stat = stat_host(sub.to_string_lossy().into_owned()).unwrap().unwrap();
        assert!(stat.is_dir);
        remove_host(sub.to_string_lossy().into_owned()).unwrap();
        assert!(stat_host(sub.to_string_lossy().into_owned()).unwrap().is_none());
        let encoded = BASE64.encode(b"binary\x00data");
        write_base64_host(&file.to_string_lossy(), &encoded).unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"binary\x00data");
        let _ = fs::remove_dir_all(&dir);
    }
}

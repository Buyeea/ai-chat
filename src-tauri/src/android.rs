//! Android JNI 桥接公共层：在 WebView 线程调用应用内 Kotlin 桥接类，并把原生异常转成中文提示。

use std::time::Duration;

use jni::objects::{JClass, JObject, JString, JValue};
use jni::JNIEnv;
use tauri::Webview;
use tokio::sync::oneshot;

/// 单次 JNI 调用超时
pub const CALL_TIMEOUT: Duration = Duration::from_secs(30);

/// 桥接错误：JNI 调用失败或本地提示（中文）
pub enum BridgeError {
    Jni(jni::errors::Error),
    Message(String),
}

impl From<jni::errors::Error> for BridgeError {
    fn from(error: jni::errors::Error) -> Self {
        Self::Jni(error)
    }
}

impl From<std::str::Utf8Error> for BridgeError {
    fn from(error: std::str::Utf8Error) -> Self {
        Self::Message(format!("字符串编码无效：{error}"))
    }
}

pub type BridgeResult<T> = Result<T, BridgeError>;

/// 在 WebView 线程执行 JNI 调用，并等待结果（超时视为系统服务无响应）
pub async fn dispatch<T, F>(webview: Webview, action: F) -> Result<T, String>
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
        Ok(Err(error)) => Err(format!("Android 系统服务调用中断：{error}")),
        Err(_) => Err("Android 系统服务响应超时".into()),
    }
}

/// 把桥接错误转为可读文本；Java 异常优先取 Kotlin 侧的中文消息
pub fn bridge_error(env: &mut JNIEnv<'_>, error: BridgeError) -> String {
    match error {
        BridgeError::Jni(error) => to_error(env, error),
        BridgeError::Message(message) => message,
    }
}

pub fn to_error(env: &mut JNIEnv<'_>, error: jni::errors::Error) -> String {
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
    format!("Android 系统服务调用失败：{error}")
}

/// 通过 Activity 的 ClassLoader 加载应用类，避免 native 线程 FindClass 找不到应用类
pub fn load_class<'local>(
    env: &mut JNIEnv<'local>,
    activity: &JObject<'_>,
    class_name: &str,
) -> BridgeResult<JClass<'local>> {
    let loader = env
        .call_method(activity, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
        .l()?;
    let name = env.new_string(class_name)?;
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

/// 调用无返回值的静态方法，参数为 (Context, String)
pub fn call_void_string(
    env: &mut JNIEnv<'_>,
    activity: &JObject<'_>,
    class_name: &str,
    method: &str,
    value: &str,
) -> Result<(), String> {
    fn inner(
        env: &mut JNIEnv<'_>,
        activity: &JObject<'_>,
        class_name: &str,
        method: &str,
        value: &str,
    ) -> BridgeResult<()> {
        let class = load_class(env, activity, class_name)?;
        let value = env.new_string(value)?;
        env.call_static_method(
            &class,
            method,
            "(Landroid/content/Context;Ljava/lang/String;)V",
            &[JValue::Object(activity), JValue::Object(&value)],
        )?;
        Ok(())
    }
    inner(env, activity, class_name, method, value).map_err(|error| bridge_error(env, error))
}

/// 调用当前 Activity 的无返回值实例方法，参数为单个字符串
pub fn call_activity_void_string(
    env: &mut JNIEnv<'_>,
    activity: &JObject<'_>,
    method: &str,
    value: &str,
) -> Result<(), String> {
    fn inner(
        env: &mut JNIEnv<'_>,
        activity: &JObject<'_>,
        method: &str,
        value: &str,
    ) -> BridgeResult<()> {
        let value = env.new_string(value)?;
        env.call_method(activity, method, "(Ljava/lang/String;)V", &[JValue::Object(&value)])?;
        Ok(())
    }
    inner(env, activity, method, value).map_err(|error| bridge_error(env, error))
}

/// 调用 SystemBridge.setSystemBars(Activity, boolean, String) 同步系统栏图标与背景
pub fn call_set_system_bars(
    env: &mut JNIEnv<'_>,
    activity: &JObject<'_>,
    dark: bool,
    color: &str,
) -> Result<(), String> {
    fn inner(
        env: &mut JNIEnv<'_>,
        activity: &JObject<'_>,
        dark: bool,
        color: &str,
    ) -> BridgeResult<()> {
        let class = load_class(env, activity, "com.ais.app.SystemBridge")?;
        let color = env.new_string(color)?;
        env.call_static_method(
            &class,
            "setSystemBars",
            "(Landroid/app/Activity;ZLjava/lang/String;)V",
            &[JValue::Object(activity), JValue::Bool(u8::from(dark)), JValue::Object(&color)],
        )?;
        Ok(())
    }
    inner(env, activity, dark, color).map_err(|error| bridge_error(env, error))
}

use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine as _;
use rusqlite::{params, Connection, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::State;

use crate::db::DbState;

/**
 * 原生端业务存储命令：
 * - settings：设置项键值（SQLite settings 表），API Key 单独走系统凭据库；
 * - topics / messages / topic_files：话题与消息结构化存储（data 保存完整 JSON 保证字段保真，
 *   messages / topic_files 为结构化索引与引用计数）；
 * - attachments：附件元数据在 SQLite，原件按十六进制 id 存附件目录；
 * - staging：历史导入暂存表与暂存文件（文件名前缀 s_），提交时整体替换正式数据；
 * - file_locations / file_location_meta / dir_meta：文件页存储位置与目录修改时间。
 */

const BASE64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;
const NOT_FOUND: &str = "NOT_FOUND";

pub struct StoragePaths {
    pub attachments: PathBuf,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInput {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub mime: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub is_image: bool,
    #[serde(default)]
    pub data: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct DirMetaRecord {
    pub key: String,
    pub modified_at: i64,
}

fn map_err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn lock_conn<'a>(state: &'a State<'_, DbState>) -> Result<std::sync::MutexGuard<'a, Connection>, String> {
    state.conn.lock().map_err(|error| error.to_string())
}

// ---------------------------- settings ----------------------------

#[tauri::command]
pub fn settings_load(state: State<'_, DbState>) -> Result<HashMap<String, String>, String> {
    let conn = lock_conn(&state)?;
    let mut stmt = conn.prepare("SELECT key, value FROM settings").map_err(map_err)?;
    let rows = stmt
        .query_map([], |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)))
        .map_err(map_err)?;
    let mut result = HashMap::new();
    for row in rows {
        let (key, value) = row.map_err(map_err)?;
        result.insert(key, value);
    }
    Ok(result)
}

#[tauri::command]
pub fn settings_set(state: State<'_, DbState>, key: String, value: Option<String>) -> Result<(), String> {
    let conn = lock_conn(&state)?;
    match value {
        Some(value) => conn
            .execute(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, value],
            )
            .map(|_| ()),
        None => conn.execute("DELETE FROM settings WHERE key = ?1", params![key]).map(|_| ()),
    }
    .map_err(map_err)
}

// ---------------------------- secrets（系统凭据库） ----------------------------

/** Windows：系统凭据管理器；Android：Android Keystore 加密后存应用私有 SharedPreferences */
#[cfg(windows)]
mod secret_store {
    use keyring::Entry;
    use tauri::Webview;

    const SERVICE: &str = "com.ais.app";

    fn entry(id: &str) -> Result<Entry, String> {
        Entry::new(SERVICE, &format!("provider:{id}")).map_err(|error| error.to_string())
    }

    pub async fn get(_webview: &Webview, id: &str) -> Result<Option<String>, String> {
        match entry(id)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    pub async fn set(_webview: &Webview, id: &str, value: &str) -> Result<(), String> {
        entry(id)?.set_password(value).map_err(|error| error.to_string())
    }

    pub async fn delete(_webview: &Webview, id: &str) -> Result<(), String> {
        match entry(id)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

/** Android：通过 JNI 调用 Kotlin SecretStore（Android Keystore 主密钥 + AES-GCM） */
#[cfg(target_os = "android")]
mod secret_store {
    use std::time::Duration;

    use jni::objects::{JClass, JObject, JString, JValue};
    use jni::JNIEnv;
    use tauri::Webview;
    use tokio::sync::oneshot;

    const HELPER_CLASS: &str = "com.ais.app.SecretStore";
    const TIMEOUT: Duration = Duration::from_secs(10);

    enum Operation {
        Get,
        Set(String),
        Delete,
    }

    fn jni_error(error: impl std::fmt::Display) -> String {
        format!("系统凭据库调用失败：{error}")
    }

    /** JNI 回调运行在 Android 主线程，命令协程经 oneshot 等待结果并设置超时避免悬挂 */
    async fn run(webview: &Webview, id: &str, operation: Operation) -> Result<Option<String>, String> {
        let id = id.to_string();
        let (tx, rx) = oneshot::channel();
        webview
            .with_webview(move |platform| {
                platform.jni_handle().exec(move |env, activity, _webview| {
                    let result = call(env, activity, &id, operation);
                    let _ = tx.send(result);
                });
            })
            .map_err(|error| format!("无法访问 Android 主线程：{error}"))?;
        match tokio::time::timeout(TIMEOUT, rx).await {
            Ok(Ok(result)) => result,
            Ok(Err(error)) => Err(error.to_string()),
            Err(_) => Err("系统凭据库响应超时".into()),
        }
    }

    /** 通过 Activity 的 ClassLoader 加载应用类，避免 native 线程 FindClass 找不到应用类 */
    fn helper_class<'local>(env: &mut JNIEnv<'local>, activity: &JObject<'_>) -> Result<JClass<'local>, String> {
        let loader = env
            .call_method(activity, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])
            .map_err(jni_error)?
            .l()
            .map_err(jni_error)?;
        let name = env.new_string(HELPER_CLASS).map_err(jni_error)?;
        let class = env
            .call_method(
                &loader,
                "loadClass",
                "(Ljava/lang/String;)Ljava/lang/Class;",
                &[JValue::Object(&name)],
            )
            .map_err(jni_error)?
            .l()
            .map_err(jni_error)?;
        Ok(JClass::from(class))
    }

    fn call(
        env: &mut JNIEnv<'_>,
        activity: &JObject<'_>,
        id: &str,
        operation: Operation,
    ) -> Result<Option<String>, String> {
        let class = helper_class(env, activity)?;
        let id_java = env.new_string(id).map_err(jni_error)?;
        let value = match operation {
            Operation::Get => env
                .call_static_method(
                    &class,
                    "get",
                    "(Landroid/content/Context;Ljava/lang/String;)Ljava/lang/String;",
                    &[JValue::Object(activity), JValue::Object(&id_java)],
                )
                .map_err(jni_error)?
                .l()
                .map_err(jni_error)?,
            Operation::Set(value) => {
                let value_java = env.new_string(value).map_err(jni_error)?;
                let saved = env
                    .call_static_method(
                        &class,
                        "set",
                        "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)Z",
                        &[
                            JValue::Object(activity),
                            JValue::Object(&id_java),
                            JValue::Object(&value_java),
                        ],
                    )
                    .map_err(jni_error)?
                    .z()
                    .map_err(jni_error)?;
                if !saved {
                    return Err("保存到系统凭据库失败".into());
                }
                return Ok(None);
            }
            Operation::Delete => {
                let removed = env
                    .call_static_method(
                        &class,
                        "delete",
                        "(Landroid/content/Context;Ljava/lang/String;)Z",
                        &[JValue::Object(activity), JValue::Object(&id_java)],
                    )
                    .map_err(jni_error)?
                    .z()
                    .map_err(jni_error)?;
                if !removed {
                    return Err("从系统凭据库删除失败".into());
                }
                return Ok(None);
            }
        };
        if value.is_null() {
            return Ok(None);
        }
        let string = JString::from(value);
        let text = env.get_string(&string).map_err(jni_error)?;
        Ok(Some(text.to_str().map_err(jni_error)?.to_string()))
    }

    pub async fn get(webview: &Webview, id: &str) -> Result<Option<String>, String> {
        run(webview, id, Operation::Get).await
    }

    pub async fn set(webview: &Webview, id: &str, value: &str) -> Result<(), String> {
        run(webview, id, Operation::Set(value.to_string())).await.map(|_| ())
    }

    pub async fn delete(webview: &Webview, id: &str) -> Result<(), String> {
        run(webview, id, Operation::Delete).await.map(|_| ())
    }
}

/** 其他平台（如 iOS）暂未接入系统凭据库 */
#[cfg(not(any(windows, target_os = "android")))]
mod secret_store {
    use tauri::Webview;

    pub async fn get(_webview: &Webview, _id: &str) -> Result<Option<String>, String> {
        Ok(None)
    }
    pub async fn set(_webview: &Webview, _id: &str, _value: &str) -> Result<(), String> {
        Err("当前平台尚未接入系统凭据库".into())
    }
    pub async fn delete(_webview: &Webview, _id: &str) -> Result<(), String> {
        Ok(())
    }
}

#[tauri::command]
pub async fn secret_get(webview: tauri::Webview, id: String) -> Result<Option<String>, String> {
    secret_store::get(&webview, &id).await
}

#[tauri::command]
pub async fn secret_set(webview: tauri::Webview, id: String, value: String) -> Result<(), String> {
    secret_store::set(&webview, &id, &value).await
}

#[tauri::command]
pub async fn secret_delete(webview: tauri::Webview, id: String) -> Result<(), String> {
    secret_store::delete(&webview, &id).await
}

// ---------------------------- 附件文件 ----------------------------

/** 附件 id 可能来自导入归档，用十六进制编码成安全文件名，避免路径分隔符与穿越 */
fn file_key(id: &str) -> String {
    id.bytes().map(|byte| format!("{byte:02x}")).collect()
}

fn attachment_path(paths: &StoragePaths, id: &str, staged: bool) -> PathBuf {
    let prefix = if staged { "s_" } else { "" };
    paths.attachments.join(format!("{prefix}{}", file_key(id)))
}

fn write_binary(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(map_err)?;
    }
    let temp = path.with_extension("tmp");
    fs::write(&temp, bytes).map_err(map_err)?;
    if let Err(error) = fs::rename(&temp, path) {
        let _ = fs::remove_file(&temp);
        return Err(error.to_string());
    }
    Ok(())
}

fn decode_data(file: &FileInput) -> Result<Vec<u8>, String> {
    if file.data.is_empty() {
        return Ok(Vec::new());
    }
    BASE64
        .decode(file.data.as_bytes())
        .map_err(|error| format!("附件内容解码失败：{error}"))
}

fn write_attachment_files(paths: &StoragePaths, files: &[FileInput], staged: bool) -> Result<(), String> {
    for file in files {
        if file.id.is_empty() {
            return Err("附件缺少 id".into());
        }
        let bytes = decode_data(file)?;
        write_binary(&attachment_path(paths, &file.id, staged), &bytes)?;
    }
    Ok(())
}

fn upsert_attachment(tx: &Transaction, table: &str, file: &FileInput, now: i64) -> rusqlite::Result<()> {
    let sql = format!(
        "INSERT INTO {table} (id, name, mime, size, is_image, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT(id) DO UPDATE SET
            name = excluded.name, mime = excluded.mime, size = excluded.size, is_image = excluded.is_image"
    );
    tx.execute(
        &sql,
        params![file.id, file.name, file.mime, file.size as i64, file.is_image as i64, now],
    )?;
    Ok(())
}

// ---------------------------- 话题与消息 ----------------------------

struct TopicFields {
    id: String,
    title: String,
    created_at: i64,
    updated_at: i64,
    root_message_id: Option<String>,
    file_link: Option<String>,
}

fn topic_fields(topic: &Value) -> Result<TopicFields, String> {
    let id = topic
        .get("id")
        .and_then(Value::as_str)
        .ok_or("话题缺少 id")?
        .to_string();
    let title = topic.get("title").and_then(Value::as_str).unwrap_or("").to_string();
    let created_at = topic.get("createdAt").and_then(Value::as_i64).unwrap_or(0);
    let updated_at = topic.get("updatedAt").and_then(Value::as_i64).unwrap_or(0);
    let root_message_id = topic.get("rootMessageId").and_then(Value::as_str).map(str::to_string);
    let file_link = match topic.get("fileLink") {
        Some(value) if !value.is_null() => Some(value.to_string()),
        _ => None,
    };
    Ok(TopicFields {
        id,
        title,
        created_at,
        updated_at,
        root_message_id,
        file_link,
    })
}

fn table_names(staged: bool) -> (&'static str, &'static str, &'static str) {
    if staged {
        ("topics_staging", "messages_staging", "topic_files_staging")
    } else {
        ("topics", "messages", "topic_files")
    }
}

/** 写入话题行并同步消息索引与附件引用；同一话题先清旧消息再插入 */
fn write_topic_rows(tx: &Transaction, staged: bool, topic: &Value) -> Result<(), String> {
    let fields = topic_fields(topic)?;
    let (topics_table, messages_table, files_table) = table_names(staged);
    let topic_sql = format!(
        "INSERT INTO {topics_table} (id, title, created_at, updated_at, root_message_id, file_link, data)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
            title = excluded.title, created_at = excluded.created_at, updated_at = excluded.updated_at,
            root_message_id = excluded.root_message_id, file_link = excluded.file_link, data = excluded.data"
    );
    tx.execute(
        &topic_sql,
        params![
            fields.id,
            fields.title,
            fields.created_at,
            fields.updated_at,
            fields.root_message_id,
            fields.file_link,
            topic.to_string()
        ],
    )
    .map_err(map_err)?;
    tx.execute(&format!("DELETE FROM {messages_table} WHERE topic_id = ?1"), params![fields.id])
        .map_err(map_err)?;
    tx.execute(&format!("DELETE FROM {files_table} WHERE topic_id = ?1"), params![fields.id])
        .map_err(map_err)?;
    let mut file_ids: BTreeSet<String> = BTreeSet::new();
    if let Some(messages) = topic.get("messages").and_then(Value::as_array) {
        let message_sql = format!(
            "INSERT INTO {messages_table}
                (topic_id, id, seq, role, created_at, parent_id, selected_child_id, data)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)"
        );
        for (seq, message) in messages.iter().enumerate() {
            let message_id = message
                .get("id")
                .and_then(Value::as_str)
                .ok_or("消息缺少 id")?;
            let role = message.get("role").and_then(Value::as_str).unwrap_or("");
            let created_at = message.get("createdAt").and_then(Value::as_i64).unwrap_or(0);
            let parent_id = message.get("parentId").and_then(Value::as_str);
            let selected_child_id = message.get("selectedChildId").and_then(Value::as_str);
            tx.execute(
                &message_sql,
                params![
                    fields.id,
                    message_id,
                    seq as i64,
                    role,
                    created_at,
                    parent_id,
                    selected_child_id,
                    message.to_string()
                ],
            )
            .map_err(map_err)?;
            if role == "user" {
                if let Some(files) = message.get("files").and_then(Value::as_array) {
                    for file in files {
                        if let Some(file_id) = file.get("id").and_then(Value::as_str) {
                            file_ids.insert(file_id.to_string());
                        }
                    }
                }
            }
        }
    }
    let file_sql = format!("INSERT OR IGNORE INTO {files_table} (topic_id, file_id) VALUES (?1, ?2)");
    for file_id in file_ids {
        tx.execute(&file_sql, params![fields.id, file_id]).map_err(map_err)?;
    }
    Ok(())
}

fn summary_value(
    id: String,
    title: String,
    created_at: i64,
    updated_at: i64,
    file_link: Option<String>,
) -> Value {
    let mut map = serde_json::Map::new();
    map.insert("id".into(), json!(id));
    map.insert("title".into(), json!(title));
    map.insert("createdAt".into(), json!(created_at));
    map.insert("updatedAt".into(), json!(updated_at));
    if let Some(link) = file_link {
        if let Ok(parsed) = serde_json::from_str::<Value>(&link) {
            if !parsed.is_null() {
                map.insert("fileLink".into(), parsed);
            }
        }
    }
    Value::Object(map)
}

fn list_summaries(conn: &Connection) -> Result<Vec<Value>, String> {
    let mut stmt = conn
        .prepare("SELECT id, title, created_at, updated_at, file_link FROM topics ORDER BY updated_at DESC, created_at DESC")
        .map_err(map_err)?;
    let rows = stmt
        .query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, Option<String>>(4)?,
            ))
        })
        .map_err(map_err)?;
    let mut result = Vec::new();
    for row in rows {
        let (id, title, created_at, updated_at, file_link) = row.map_err(map_err)?;
        result.push(summary_value(id, title, created_at, updated_at, file_link));
    }
    Ok(result)
}

#[tauri::command]
pub fn topic_summaries_list(state: State<'_, DbState>) -> Result<Vec<Value>, String> {
    let conn = lock_conn(&state)?;
    list_summaries(&conn)
}

#[tauri::command]
pub fn topic_load(state: State<'_, DbState>, id: String) -> Result<Option<Value>, String> {
    let conn = lock_conn(&state)?;
    let data: Result<String, rusqlite::Error> =
        conn.query_row("SELECT data FROM topics WHERE id = ?1", params![id], |row| row.get(0));
    match data {
        Ok(data) => serde_json::from_str(&data)
            .map(Some)
            .map_err(|error| format!("话题数据损坏：{error}")),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn topic_save(
    state: State<'_, DbState>,
    paths: State<'_, StoragePaths>,
    topic: Value,
    files: Option<Vec<FileInput>>,
) -> Result<(), String> {
    let files = files.unwrap_or_default();
    write_attachment_files(&paths, &files, false)?;
    let mut conn = lock_conn(&state)?;
    let tx = conn.transaction().map_err(map_err)?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0);
    for file in &files {
        upsert_attachment(&tx, "attachments", file, now).map_err(map_err)?;
    }
    write_topic_rows(&tx, false, &topic)?;
    tx.commit().map_err(map_err)?;
    Ok(())
}

#[tauri::command]
pub fn topic_rename(state: State<'_, DbState>, id: String, title: String) -> Result<(), String> {
    let conn = lock_conn(&state)?;
    let data: Result<String, rusqlite::Error> =
        conn.query_row("SELECT data FROM topics WHERE id = ?1", params![id], |row| row.get(0));
    let data = match data {
        Ok(data) => data,
        Err(rusqlite::Error::QueryReturnedNoRows) => return Ok(()),
        Err(error) => return Err(error.to_string()),
    };
    let mut topic: Value = serde_json::from_str(&data).map_err(map_err)?;
    if let Some(object) = topic.as_object_mut() {
        object.insert("title".into(), json!(title));
    }
    conn.execute(
        "UPDATE topics SET title = ?2, data = ?3 WHERE id = ?1",
        params![id, title, topic.to_string()],
    )
    .map(|_| ())
    .map_err(map_err)
}

#[tauri::command]
pub fn topic_delete(
    state: State<'_, DbState>,
    paths: State<'_, StoragePaths>,
    topic_id: String,
) -> Result<(), String> {
    let mut conn = lock_conn(&state)?;
    let tx = conn.transaction().map_err(map_err)?;
    tx.execute("DELETE FROM topics WHERE id = ?1", params![topic_id]).map_err(map_err)?;
    let mut stmt = tx
        .prepare("SELECT id FROM attachments WHERE id NOT IN (SELECT DISTINCT file_id FROM topic_files)")
        .map_err(map_err)?;
    let orphan_ids: Vec<String> = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(map_err)?
        .filter_map(Result::ok)
        .collect();
    drop(stmt);
    tx.execute(
        "DELETE FROM attachments WHERE id NOT IN (SELECT DISTINCT file_id FROM topic_files)",
        [],
    )
    .map_err(map_err)?;
    tx.commit().map_err(map_err)?;
    drop(conn);
    for id in orphan_ids {
        let _ = fs::remove_file(attachment_path(&paths, &id, false));
    }
    Ok(())
}

#[tauri::command]
pub fn attachment_save(
    state: State<'_, DbState>,
    paths: State<'_, StoragePaths>,
    files: Vec<FileInput>,
) -> Result<(), String> {
    write_attachment_files(&paths, &files, false)?;
    let mut conn = lock_conn(&state)?;
    let tx = conn.transaction().map_err(map_err)?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0);
    for file in &files {
        upsert_attachment(&tx, "attachments", file, now).map_err(map_err)?;
    }
    tx.commit().map_err(map_err)?;
    Ok(())
}

#[tauri::command]
pub fn attachment_info(state: State<'_, DbState>, id: String) -> Result<Option<Value>, String> {
    let conn = lock_conn(&state)?;
    let record = conn.query_row(
        "SELECT name, mime, size FROM attachments WHERE id = ?1",
        params![id],
        |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, i64>(2)?)),
    );
    match record {
        Ok((name, mime, size)) => Ok(Some(json!({ "name": name, "mime": mime, "size": size }))),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn attachment_load(
    state: State<'_, DbState>,
    paths: State<'_, StoragePaths>,
    id: String,
) -> Result<tauri::ipc::Response, String> {
    {
        let conn = lock_conn(&state)?;
        let exists: i64 = conn
            .query_row("SELECT COUNT(*) FROM attachments WHERE id = ?1", params![id], |row| row.get(0))
            .map_err(map_err)?;
        if exists == 0 {
            return Err(NOT_FOUND.into());
        }
    }
    let path = attachment_path(&paths, &id, false);
    match fs::read(&path) {
        Ok(bytes) => Ok(tauri::ipc::Response::new(bytes)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Err(NOT_FOUND.into()),
        Err(error) => Err(error.to_string()),
    }
}

// ---------------------------- 历史导入暂存 ----------------------------

fn staged_attachment_ids(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn.prepare("SELECT id FROM attachments_staging").map_err(map_err)?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(0)).map_err(map_err)?;
    let mut ids = Vec::new();
    for row in rows {
        ids.push(row.map_err(map_err)?);
    }
    Ok(ids)
}

#[tauri::command]
pub fn staging_clear(state: State<'_, DbState>, paths: State<'_, StoragePaths>) -> Result<(), String> {
    let mut conn = lock_conn(&state)?;
    let ids = staged_attachment_ids(&conn)?;
    let tx = conn.transaction().map_err(map_err)?;
    tx.execute("DELETE FROM topics_staging", []).map_err(map_err)?;
    tx.execute("DELETE FROM attachments_staging", []).map_err(map_err)?;
    tx.commit().map_err(map_err)?;
    drop(conn);
    for id in ids {
        let _ = fs::remove_file(attachment_path(&paths, &id, true));
    }
    Ok(())
}

#[tauri::command]
pub fn staging_add_topics(state: State<'_, DbState>, topics: Vec<Value>) -> Result<(), String> {
    let mut conn = lock_conn(&state)?;
    let tx = conn.transaction().map_err(map_err)?;
    for topic in &topics {
        write_topic_rows(&tx, true, topic)?;
    }
    tx.commit().map_err(map_err)?;
    Ok(())
}

#[tauri::command]
pub fn staging_save_files(
    state: State<'_, DbState>,
    paths: State<'_, StoragePaths>,
    files: Vec<FileInput>,
) -> Result<(), String> {
    write_attachment_files(&paths, &files, true)?;
    let mut conn = lock_conn(&state)?;
    let tx = conn.transaction().map_err(map_err)?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0);
    for file in &files {
        upsert_attachment(&tx, "attachments_staging", file, now).map_err(map_err)?;
    }
    tx.commit().map_err(map_err)?;
    Ok(())
}

#[tauri::command]
pub fn staging_update_file_types(
    state: State<'_, DbState>,
    types: HashMap<String, String>,
    topic_ids: Vec<String>,
) -> Result<(), String> {
    if topic_ids.is_empty() {
        return Ok(());
    }
    let mut conn = lock_conn(&state)?;
    let tx = conn.transaction().map_err(map_err)?;
    for topic_id in topic_ids {
        let data: Option<String> = match tx.query_row(
            "SELECT data FROM topics_staging WHERE id = ?1",
            params![topic_id],
            |row| row.get(0),
        ) {
            Ok(data) => Some(data),
            Err(rusqlite::Error::QueryReturnedNoRows) => None,
            Err(error) => return Err(error.to_string()),
        };
        let Some(data) = data else {
            continue;
        };
        let mut topic: Value = serde_json::from_str(&data).map_err(map_err)?;
        let mut changed = false;
        if let Some(messages) = topic.get_mut("messages").and_then(Value::as_array_mut) {
            for message in messages {
                if message.get("role").and_then(Value::as_str) != Some("user") {
                    continue;
                }
                if let Some(files) = message.get_mut("files").and_then(Value::as_array_mut) {
                    for file in files {
                        let Some(file_id) = file.get("id").and_then(Value::as_str) else {
                            continue;
                        };
                        let mime_type = types.get(file_id).cloned().unwrap_or_default();
                        let current = file.get("mimeType").and_then(Value::as_str).unwrap_or("");
                        if current != mime_type {
                            if let Some(object) = file.as_object_mut() {
                                object.insert("mimeType".into(), json!(mime_type));
                            }
                            changed = true;
                        }
                    }
                }
            }
        }
        if changed {
            write_topic_rows(&tx, true, &topic)?;
        }
    }
    tx.commit().map_err(map_err)?;
    Ok(())
}

#[tauri::command]
pub fn staging_commit(
    state: State<'_, DbState>,
    paths: State<'_, StoragePaths>,
) -> Result<Vec<Value>, String> {
    let mut conn = lock_conn(&state)?;
    let tx = conn.transaction().map_err(map_err)?;
    let old_ids: Vec<String> = {
        let mut stmt = tx.prepare("SELECT id FROM attachments").map_err(map_err)?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0)).map_err(map_err)?;
        rows.filter_map(Result::ok).collect()
    };
    let new_ids: Vec<String> = {
        let mut stmt = tx.prepare("SELECT id FROM attachments_staging").map_err(map_err)?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0)).map_err(map_err)?;
        rows.filter_map(Result::ok).collect()
    };
    tx.execute("DELETE FROM topics", []).map_err(map_err)?;
    tx.execute("DELETE FROM attachments", []).map_err(map_err)?;
    tx.execute(
        "INSERT INTO topics (id, title, created_at, updated_at, root_message_id, file_link, data)
         SELECT id, title, created_at, updated_at, root_message_id, file_link, data FROM topics_staging",
        [],
    )
    .map_err(map_err)?;
    tx.execute(
        "INSERT INTO messages (topic_id, id, seq, role, created_at, parent_id, selected_child_id, data)
         SELECT topic_id, id, seq, role, created_at, parent_id, selected_child_id, data FROM messages_staging",
        [],
    )
    .map_err(map_err)?;
    tx.execute(
        "INSERT INTO topic_files (topic_id, file_id) SELECT topic_id, file_id FROM topic_files_staging",
        [],
    )
    .map_err(map_err)?;
    tx.execute(
        "INSERT INTO attachments (id, name, mime, size, is_image, created_at)
         SELECT id, name, mime, size, is_image, created_at FROM attachments_staging",
        [],
    )
    .map_err(map_err)?;
    tx.execute("DELETE FROM topics_staging", []).map_err(map_err)?;
    tx.execute("DELETE FROM attachments_staging", []).map_err(map_err)?;
    let summaries = list_summaries(&tx)?;
    tx.commit().map_err(map_err)?;
    drop(conn);
    let new_set: BTreeSet<&String> = new_ids.iter().collect();
    for id in &new_ids {
        let staged = attachment_path(&paths, id, true);
        let target = attachment_path(&paths, id, false);
        if staged.exists() {
            if let Err(error) = fs::rename(&staged, &target) {
                eprintln!("附件提交移动失败 {id}: {error}");
            }
        }
    }
    for id in &old_ids {
        if !new_set.contains(id) {
            let _ = fs::remove_file(attachment_path(&paths, id, false));
        }
    }
    Ok(summaries)
}

// ---------------------------- 文件页配置 ----------------------------

#[tauri::command]
pub fn file_location_load(state: State<'_, DbState>, id: String) -> Result<Option<Value>, String> {
    let conn = lock_conn(&state)?;
    let record = conn.query_row(
        "SELECT path, location_id, mode FROM file_locations WHERE id = ?1",
        params![id],
        |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?)),
    );
    match record {
        Ok((path, location_id, mode)) => Ok(Some(json!({
            "id": id,
            "path": path,
            "locationId": location_id,
            "mode": mode
        }))),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn file_location_save(
    state: State<'_, DbState>,
    id: String,
    path: String,
    location_id: String,
    mode: String,
) -> Result<(), String> {
    let conn = lock_conn(&state)?;
    conn.execute(
        "INSERT INTO file_locations (id, path, location_id, mode) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET path = excluded.path, location_id = excluded.location_id, mode = excluded.mode",
        params![id, path, location_id, mode],
    )
    .map(|_| ())
    .map_err(map_err)
}

#[tauri::command]
pub fn file_location_delete(state: State<'_, DbState>, id: String) -> Result<(), String> {
    let conn = lock_conn(&state)?;
    conn.execute("DELETE FROM file_locations WHERE id = ?1", params![id])
        .map(|_| ())
        .map_err(map_err)
}

#[tauri::command]
pub fn file_location_meta_save(
    state: State<'_, DbState>,
    id: String,
    location_id: String,
    mode: String,
    name: String,
) -> Result<(), String> {
    let conn = lock_conn(&state)?;
    conn.execute(
        "INSERT INTO file_location_meta (id, location_id, mode, name) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(id) DO UPDATE SET location_id = excluded.location_id, mode = excluded.mode, name = excluded.name",
        params![id, location_id, mode, name],
    )
    .map(|_| ())
    .map_err(map_err)
}

#[tauri::command]
pub fn file_location_meta_load(state: State<'_, DbState>, id: String) -> Result<Option<Value>, String> {
    let conn = lock_conn(&state)?;
    let record = conn.query_row(
        "SELECT location_id, mode, name FROM file_location_meta WHERE id = ?1",
        params![id],
        |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?)),
    );
    match record {
        Ok((location_id, mode, name)) => Ok(Some(json!({
            "locationId": location_id,
            "mode": mode,
            "name": name
        }))),
        Err(rusqlite::Error::QueryReturnedNoRows) => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub fn dir_meta_load(state: State<'_, DbState>, location_id: String) -> Result<Vec<DirMetaRecord>, String> {
    let conn = lock_conn(&state)?;
    let prefix = format!("{location_id}|");
    let mut stmt = conn
        .prepare("SELECT key, modified_at FROM dir_meta WHERE key LIKE ?1")
        .map_err(map_err)?;
    let rows = stmt
        .query_map(params![format!("{prefix}%")], |row| {
            Ok(DirMetaRecord {
                key: row.get(0)?,
                modified_at: row.get(1)?,
            })
        })
        .map_err(map_err)?;
    let mut result = Vec::new();
    for row in rows {
        let record = row.map_err(map_err)?;
        if record.key.starts_with(&prefix) {
            result.push(record);
        }
    }
    Ok(result)
}

#[tauri::command]
pub fn dir_meta_save(state: State<'_, DbState>, records: Vec<DirMetaRecord>) -> Result<(), String> {
    if records.is_empty() {
        return Ok(());
    }
    let mut conn = lock_conn(&state)?;
    let tx = conn.transaction().map_err(map_err)?;
    for record in &records {
        tx.execute(
            "INSERT INTO dir_meta (key, modified_at) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET modified_at = excluded.modified_at",
            params![record.key, record.modified_at],
        )
        .map_err(map_err)?;
    }
    tx.commit().map_err(map_err)?;
    Ok(())
}

#[tauri::command]
pub fn dir_meta_delete(state: State<'_, DbState>, keys: Vec<String>) -> Result<(), String> {
    if keys.is_empty() {
        return Ok(());
    }
    let mut conn = lock_conn(&state)?;
    let tx = conn.transaction().map_err(map_err)?;
    for key in &keys {
        tx.execute("DELETE FROM dir_meta WHERE key = ?1", params![key]).map_err(map_err)?;
    }
    tx.commit().map_err(map_err)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db;

    fn setup(name: &str) -> (DbState, StoragePaths, PathBuf) {
        let dir = std::env::temp_dir().join(format!("ais-storage-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let state = db::open(&dir.join("ais.db")).unwrap();
        let paths = StoragePaths {
            attachments: dir.join("attachments"),
        };
        (state, paths, dir)
    }

    fn file_input(id: &str, content: &[u8]) -> FileInput {
        FileInput {
            id: id.into(),
            name: format!("{id}.png"),
            mime: "image/png".into(),
            size: content.len() as u64,
            is_image: true,
            data: BASE64.encode(content),
        }
    }

    fn topic_fixture(id: &str, file_id: &str) -> Value {
        json!({
            "id": id,
            "title": "标题",
            "createdAt": 100,
            "updatedAt": 200,
            "messages": [{
                "id": "m1",
                "role": "user",
                "content": "hi",
                "createdAt": 100,
                "files": [{ "id": file_id, "name": "a.png", "size": 3, "isImage": true, "mimeType": "image/png", "serverId": null }]
            }]
        })
    }

    #[test]
    fn stores_topic_attachment_and_deletes_orphans() {
        let (state, paths, dir) = setup("topic");
        let conn = state.conn.lock().unwrap();
        let tx = conn.unchecked_transaction().unwrap();
        let files = vec![file_input("f1", b"abc")];
        write_attachment_files(&paths, &files, false).unwrap();
        upsert_attachment(&tx, "attachments", &files[0], 1).unwrap();
        write_topic_rows(&tx, false, &topic_fixture("t1", "f1")).unwrap();
        tx.commit().unwrap();
        drop(conn);
        assert_eq!(list_summaries(&state.conn.lock().unwrap()).unwrap().len(), 1);
        assert!(attachment_path(&paths, "f1", false).exists());
        // 删除话题后清理孤儿附件原件
        let conn = state.conn.lock().unwrap();
        conn.execute("DELETE FROM topics WHERE id = 't1'", []).unwrap();
        let orphan_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM attachments WHERE id NOT IN (SELECT DISTINCT file_id FROM topic_files)",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(orphan_count, 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn staging_commit_replaces_data_and_files() {
        let (state, paths, dir) = setup("staging");
        // 正式数据
        {
            let conn = state.conn.lock().unwrap();
            let tx = conn.unchecked_transaction().unwrap();
            let files = vec![file_input("old", b"old")];
            write_attachment_files(&paths, &files, false).unwrap();
            upsert_attachment(&tx, "attachments", &files[0], 1).unwrap();
            write_topic_rows(&tx, false, &topic_fixture("t_old", "old")).unwrap();
            tx.commit().unwrap();
        }
        // 暂存数据
        {
            let conn = state.conn.lock().unwrap();
            let tx = conn.unchecked_transaction().unwrap();
            let files = vec![file_input("new", b"new")];
            write_attachment_files(&paths, &files, true).unwrap();
            upsert_attachment(&tx, "attachments_staging", &files[0], 2).unwrap();
            write_topic_rows(&tx, true, &topic_fixture("t_new", "new")).unwrap();
            tx.commit().unwrap();
        }
        assert!(attachment_path(&paths, "old", false).exists());
        assert!(attachment_path(&paths, "new", true).exists());
        // 模拟 staging_commit 的数据库部分
        let ids = {
            let conn = state.conn.lock().unwrap();
            staged_attachment_ids(&conn).unwrap()
        };
        assert_eq!(ids, vec!["new".to_string()]);
        {
            let conn = state.conn.lock().unwrap();
            conn.execute("DELETE FROM topics", []).unwrap();
            conn.execute("DELETE FROM attachments", []).unwrap();
            conn.execute(
                "INSERT INTO topics (id, title, created_at, updated_at, root_message_id, file_link, data)
                 SELECT id, title, created_at, updated_at, root_message_id, file_link, data FROM topics_staging",
                [],
            )
            .unwrap();
            conn.execute("DELETE FROM topics_staging", []).unwrap();
        }
        let summaries = list_summaries(&state.conn.lock().unwrap()).unwrap();
        assert_eq!(summaries[0]["id"], "t_new");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn file_meta_roundtrip() {
        let (state, _paths, dir) = setup("filemeta");
        {
            let conn = state.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO dir_meta (key, modified_at) VALUES ('loc|a/b', 123)",
                [],
            )
            .unwrap();
        }
        let conn = state.conn.lock().unwrap();
        let rows: Vec<(String, i64)> = conn
            .prepare("SELECT key, modified_at FROM dir_meta WHERE key LIKE ?1")
            .unwrap()
            .query_map(params!["loc|%"], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        assert_eq!(rows, vec![("loc|a/b".to_string(), 123)]);
        drop(conn);
        let _ = fs::remove_dir_all(&dir);
    }
}

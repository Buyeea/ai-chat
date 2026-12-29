use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::State;

/**
 * SQLite 数据层（原生端存储方案）：
 * - 话题、消息、分支、附件元数据、设置与文件页元信息存 SQLite（WAL + 外键）；
 * - 附件原件存应用数据目录文件，API Key 存系统凭据库（见 storage.rs）；
 * - 表结构通过 MIGRATIONS 版本化迁移，启动时补齐缺失版本。
 */

/** 版本化迁移：只追加，不修改已发布条目 */
const MIGRATIONS: &[(i64, &str)] = &[
    (
        1,
        "CREATE TABLE IF NOT EXISTS app_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )",
    ),
    (
        2,
        "CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS topics (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            root_message_id TEXT,
            file_link TEXT,
            data TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS messages (
            topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
            id TEXT NOT NULL,
            seq INTEGER NOT NULL,
            role TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            parent_id TEXT,
            selected_child_id TEXT,
            data TEXT NOT NULL,
            PRIMARY KEY (topic_id, id)
        );
        CREATE INDEX IF NOT EXISTS idx_messages_topic_seq ON messages(topic_id, seq);
        CREATE TABLE IF NOT EXISTS topic_files (
            topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
            file_id TEXT NOT NULL,
            PRIMARY KEY (topic_id, file_id)
        );
        CREATE TABLE IF NOT EXISTS attachments (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL DEFAULT '',
            mime TEXT NOT NULL DEFAULT '',
            size INTEGER NOT NULL DEFAULT 0,
            is_image INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS topics_staging (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            root_message_id TEXT,
            file_link TEXT,
            data TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS messages_staging (
            topic_id TEXT NOT NULL REFERENCES topics_staging(id) ON DELETE CASCADE,
            id TEXT NOT NULL,
            seq INTEGER NOT NULL,
            role TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            parent_id TEXT,
            selected_child_id TEXT,
            data TEXT NOT NULL,
            PRIMARY KEY (topic_id, id)
        );
        CREATE INDEX IF NOT EXISTS idx_messages_staging_topic_seq ON messages_staging(topic_id, seq);
        CREATE TABLE IF NOT EXISTS topic_files_staging (
            topic_id TEXT NOT NULL REFERENCES topics_staging(id) ON DELETE CASCADE,
            file_id TEXT NOT NULL,
            PRIMARY KEY (topic_id, file_id)
        );
        CREATE TABLE IF NOT EXISTS attachments_staging (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL DEFAULT '',
            mime TEXT NOT NULL DEFAULT '',
            size INTEGER NOT NULL DEFAULT 0,
            is_image INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS file_locations (
            id TEXT PRIMARY KEY,
            path TEXT NOT NULL,
            location_id TEXT NOT NULL,
            mode TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS file_location_meta (
            id TEXT PRIMARY KEY,
            location_id TEXT NOT NULL,
            mode TEXT NOT NULL,
            name TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS dir_meta (
            key TEXT PRIMARY KEY,
            modified_at INTEGER NOT NULL
        );",
    ),
];

pub struct DbState {
    pub path: String,
    pub conn: Mutex<Connection>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbHealth {
    pub ok: bool,
    pub path: String,
    pub schema_version: i64,
    pub journal_mode: String,
    pub topic_count: i64,
}

/** 打开（或创建）数据库并执行迁移；当前单连接加锁，后续可按需要换连接池 */
pub fn open(path: &Path) -> Result<DbState, Box<dyn std::error::Error>> {
    let mut conn = Connection::open(path)?;
    let journal_mode: String = conn.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;")?;
    migrate(&mut conn)?;
    if !journal_mode.eq_ignore_ascii_case("wal") {
        return Err(format!("SQLite 无法启用 WAL，当前 journal_mode={journal_mode}").into());
    }
    Ok(DbState {
        path: path.to_string_lossy().into_owned(),
        conn: Mutex::new(conn),
    })
}

fn migrate(conn: &mut Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        )",
    )?;
    let current: i64 =
        conn.query_row("SELECT COALESCE(MAX(version), 0) FROM schema_migrations", [], |row| row.get(0))?;
    for (version, sql) in MIGRATIONS {
        if *version <= current {
            continue;
        }
        let tx = conn.transaction()?;
        tx.execute_batch(sql)?;
        tx.execute("INSERT INTO schema_migrations (version) VALUES (?1)", params![version])?;
        tx.commit()?;
    }
    Ok(())
}

#[tauri::command]
pub fn db_health(state: State<'_, DbState>) -> Result<DbHealth, String> {
    let conn = state.conn.lock().map_err(|error| error.to_string())?;
    let schema_version: i64 = conn
        .query_row("SELECT COALESCE(MAX(version), 0) FROM schema_migrations", [], |row| row.get(0))
        .map_err(|error| error.to_string())?;
    let journal_mode: String = conn
        .query_row("PRAGMA journal_mode", [], |row| row.get(0))
        .map_err(|error| error.to_string())?;
    let topic_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM topics", [], |row| row.get(0))
        .map_err(|error| error.to_string())?;
    Ok(DbHealth {
        ok: true,
        path: state.path.clone(),
        schema_version,
        journal_mode,
        topic_count,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_with_wal_and_migrates_once() {
        let path = std::env::temp_dir().join(format!("ais-db-test-{}.sqlite3", std::process::id()));
        let _ = std::fs::remove_file(&path);
        {
            let state = open(&path).unwrap();
            let conn = state.conn.lock().unwrap();
            let journal: String = conn.query_row("PRAGMA journal_mode", [], |row| row.get(0)).unwrap();
            assert_eq!(journal.to_lowercase(), "wal");
            let version: i64 =
                conn.query_row("SELECT MAX(version) FROM schema_migrations", [], |row| row.get(0)).unwrap();
            assert_eq!(version, 2);
            conn.execute_batch(
                "INSERT INTO topics (id, title, created_at, updated_at, data) VALUES ('t1', '标题', 1, 2, '{}');
                 INSERT INTO messages (topic_id, id, seq, role, created_at, data) VALUES ('t1', 'm1', 0, 'user', 1, '{}');
                 INSERT INTO settings (key, value) VALUES ('k', 'v');",
            )
            .unwrap();
        }
        // 二次打开不重复迁移，数据保留；删除话题时消息级联删除
        let state = open(&path).unwrap();
        let conn = state.conn.lock().unwrap();
        let versions: i64 = conn.query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| row.get(0)).unwrap();
        assert_eq!(versions, 2);
        let value: String = conn.query_row("SELECT value FROM settings WHERE key = 'k'", [], |row| row.get(0)).unwrap();
        assert_eq!(value, "v");
        conn.execute("DELETE FROM topics WHERE id = 't1'", []).unwrap();
        let messages: i64 = conn.query_row("SELECT COUNT(*) FROM messages", [], |row| row.get(0)).unwrap();
        assert_eq!(messages, 0);
        drop(conn);
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("sqlite3-wal"));
        let _ = std::fs::remove_file(path.with_extension("sqlite3-shm"));
    }
}

use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::State;

/**
 * SQLite 数据层（原生端存储方案）：
 * - 话题、消息、分支、草稿与设置等结构化数据存 SQLite（WAL + 外键）；
 * - 附件原件存应用数据目录文件，API Key 存系统凭据库；
 * - 表结构通过 MIGRATIONS 版本化迁移，启动时补齐缺失版本。
 */

/** 版本化迁移：只追加，不修改已发布条目 */
const MIGRATIONS: &[(i64, &str)] = &[(
    1,
    "CREATE TABLE IF NOT EXISTS app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    )",
)];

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
    pub meta_count: i64,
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
    let meta_count: i64 = conn
        .query_row("SELECT COUNT(*) FROM app_meta", [], |row| row.get(0))
        .map_err(|error| error.to_string())?;
    Ok(DbHealth {
        ok: true,
        path: state.path.clone(),
        schema_version,
        journal_mode,
        meta_count,
    })
}

#[tauri::command]
pub fn db_set_value(state: State<'_, DbState>, key: String, value: String) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|error| error.to_string())?;
    conn.execute(
        "INSERT INTO app_meta (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map(|_| ())
    .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn db_get_value(state: State<'_, DbState>, key: String) -> Result<Option<String>, String> {
    let conn = state.conn.lock().map_err(|error| error.to_string())?;
    conn.query_row("SELECT value FROM app_meta WHERE key = ?1", params![key], |row| row.get(0))
        .map(Some)
        .or_else(|error| match error {
            rusqlite::Error::QueryReturnedNoRows => Ok(None),
            other => Err(other.to_string()),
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
            assert_eq!(version, 1);
            conn.execute(
                "INSERT INTO app_meta (key, value) VALUES ('k', 'v')
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [],
            )
            .unwrap();
        }
        // 二次打开不重复迁移，数据保留
        let state = open(&path).unwrap();
        let conn = state.conn.lock().unwrap();
        let versions: i64 = conn.query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| row.get(0)).unwrap();
        assert_eq!(versions, 1);
        let value: String = conn.query_row("SELECT value FROM app_meta WHERE key = 'k'", [], |row| row.get(0)).unwrap();
        assert_eq!(value, "v");
        drop(conn);
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("sqlite3-wal"));
        let _ = std::fs::remove_file(path.with_extension("sqlite3-shm"));
    }
}

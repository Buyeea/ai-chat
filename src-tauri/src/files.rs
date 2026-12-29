use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use base64::Engine as _;
use serde::Serialize;
use tauri::AppHandle;
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

const BASE64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/**
 * 原生文件系统命令：
 * - 桌面端（Windows）由前端原生目录句柄直接调用本机路径；Android / iOS 后续通过 SAF /
 *   文档选择器桥接，统一由前端平台适配层调用；
 * - 文本与二进制写入都先写同目录临时文件再改名，避免中断留下半截文件；
 * - 目录选择 / 另存为走系统对话框，外部链接与临时预览文件交给系统默认程序打开。
 */

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    /** 修改时间（毫秒时间戳） */
    pub modified: Option<u64>,
}

#[derive(Serialize)]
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

#[tauri::command]
pub fn fs_read_dir(path: String) -> Result<Vec<DirEntryInfo>, String> {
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

#[tauri::command]
pub fn fs_stat(path: String) -> Result<Option<StatInfo>, String> {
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

/** 读取文件原始字节，作为 ArrayBuffer 返回给页面 */
#[tauri::command]
pub fn fs_read_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let bytes = fs::read(&path).map_err(|error| format!("读取文件失败：{error}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn fs_read_text(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|error| format!("读取文件失败：{error}"))
}

#[tauri::command]
pub fn fs_write_text(path: String, content: String) -> Result<(), String> {
    write_atomic(Path::new(&path), content.as_bytes()).map_err(|error| format!("写入文件失败：{error}"))
}

#[tauri::command]
pub fn fs_write_base64(path: String, data: String) -> Result<(), String> {
    let bytes = if data.is_empty() {
        Vec::new()
    } else {
        BASE64
            .decode(data.as_bytes())
            .map_err(|error| format!("写入内容解码失败：{error}"))?
    };
    write_atomic(Path::new(&path), &bytes).map_err(|error| format!("写入文件失败：{error}"))
}

#[tauri::command]
pub fn fs_create_dir(path: String) -> Result<(), String> {
    let target = Path::new(&path);
    if target.is_dir() {
        return Ok(());
    }
    fs::create_dir_all(target).map_err(|error| format!("创建文件夹失败：{error}"))
}

#[tauri::command]
pub fn fs_remove(path: String) -> Result<(), String> {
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

#[cfg(desktop)]
fn file_path_from_dialog(file: Option<tauri_plugin_dialog::FilePath>) -> Option<String> {
    file.and_then(|file| file.into_path().ok())
        .map(|path| path.to_string_lossy().into_owned())
}

/** 桌面端文件夹选择走系统对话框；移动端由 SAF 目录选择器接管，这里暂不提供 */
#[cfg(desktop)]
#[tauri::command]
pub async fn pick_directory(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.dialog().file().pick_folder(move |folder| {
        let _ = tx.send(folder);
    });
    let folder = rx.await.map_err(|error| error.to_string())?;
    Ok(file_path_from_dialog(folder))
}

#[cfg(mobile)]
#[tauri::command]
pub async fn pick_directory(_app: AppHandle) -> Result<Option<String>, String> {
    Ok(None)
}

/** 桌面端另存为走系统对话框；移动端由 SAF 创建文档接管，这里暂不提供 */
#[cfg(desktop)]
#[tauri::command]
pub async fn pick_save_path(app: AppHandle, default_name: String) -> Result<Option<String>, String> {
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

#[cfg(mobile)]
#[tauri::command]
pub async fn pick_save_path(_app: AppHandle, _default_name: String) -> Result<Option<String>, String> {
    Ok(None)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_reads_and_lists_directory() {
        let dir = std::env::temp_dir().join(format!("ais-files-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("note.md");
        fs_write_text(file.to_string_lossy().into_owned(), "# 标题".into()).unwrap();
        assert_eq!(fs_read_text(file.to_string_lossy().into_owned()).unwrap(), "# 标题");
        let entries = fs_read_dir(dir.to_string_lossy().into_owned()).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].name, "note.md");
        assert!(!entries[0].is_dir);
        assert_eq!(entries[0].size, "# 标题".len() as u64);
        let sub = dir.join("sub");
        fs_create_dir(sub.to_string_lossy().into_owned()).unwrap();
        let stat = fs_stat(sub.to_string_lossy().into_owned()).unwrap().unwrap();
        assert!(stat.is_dir);
        fs_remove(sub.to_string_lossy().into_owned()).unwrap();
        assert!(fs_stat(sub.to_string_lossy().into_owned()).unwrap().is_none());
        let encoded = BASE64.encode(b"binary\x00data");
        fs_write_base64(file.to_string_lossy().into_owned(), encoded).unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"binary\x00data");
        let _ = fs::remove_dir_all(&dir);
    }
}

use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;

use serde::Serialize;

/**
 * 原生文件系统基础命令（可行性验证用）：
 * Windows / 桌面端可直接读写本机路径；Android / iOS 后续通过 SAF / 文档选择器桥接，
 * 统一由前端平台适配层调用。
 */

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified: Option<u64>,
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
        let modified = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map(|duration| duration.as_secs());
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
pub fn fs_read_text(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|error| format!("读取文件失败：{error}"))
}

#[tauri::command]
pub fn fs_write_text(path: String, content: String) -> Result<(), String> {
    write_atomic(Path::new(&path), content.as_bytes()).map_err(|error| format!("写入文件失败：{error}"))
}

/** 先写同目录临时文件再改名，避免写入中断留下半截文档 */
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
        let _ = fs::remove_dir_all(&dir);
    }
}

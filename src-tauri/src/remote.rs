use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;

use base64::Engine as _;
use russh::client::{self, Handle};
use russh::keys::{decode_secret_key, PrivateKeyWithHashAlg, PublicKeyOrCertificate};
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::client::SftpSession;
use russh_sftp::protocol::StatusCode;
use serde::{Deserialize, Serialize};
use tauri::State;
use tokio::sync::Mutex;

/**
 * SSH / SFTP 远程存储命令：
 * - 前端传入存储配置，按 id 缓存连接（配置指纹变化时重建连接），默认 20 秒连接超时；
 * - 仅接受应用内页面发起，服务端密钥不做本地校验（配置页未提供 known_hosts）；
 * - 错误信息带业务前缀：auth: 认证失败、notfound: 路径不存在，其余按连接失败处理并释放连接。
 */

const BASE64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SshConfig {
    pub id: String,
    pub host: String,
    pub port: String,
    pub username: String,
    pub auth_type: String,
    pub password: String,
    pub private_key: String,
    pub passphrase: String,
    pub root_path: String,
}

impl SshConfig {
    /** 配置指纹：连接参数或凭据变化时需要重新连接 */
    fn fingerprint(&self) -> String {
        format!(
            "{}|{}|{}|{}|{}|{}|{}|{}",
            self.host,
            self.port,
            self.username,
            self.auth_type,
            self.password,
            self.private_key,
            self.passphrase,
            self.root_path
        )
    }

    fn root(&self) -> String {
        let trimmed = self.root_path.trim();
        if trimmed == "/" {
            return trimmed.to_string();
        }
        trimmed.trim_end_matches('/').to_string()
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshEntryInfo {
    pub name: String,
    pub is_dir: bool,
    pub size: u64,
    /** 修改时间（毫秒时间戳） */
    pub modified: Option<u64>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshStatInfo {
    pub is_dir: bool,
    pub size: u64,
    pub modified: Option<u64>,
}

struct SshHandler;

impl client::Handler for SshHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        _server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        Ok(true)
    }
}

struct SshSession {
    fingerprint: String,
    sftp: SftpSession,
    /** 保持 SSH 连接句柄存活，直到会话被替换或释放 */
    _handle: Handle<SshHandler>,
}

#[derive(Default)]
pub struct SshState {
    sessions: Mutex<HashMap<String, Arc<Mutex<SshSession>>>>,
}

fn map_sftp_error(error: SftpError) -> String {
    match error {
        SftpError::Status(status) => match status.status_code {
            StatusCode::NoSuchFile => format!("notfound:{}", status.error_message),
            StatusCode::PermissionDenied => format!("auth:{}", status.error_message),
            code => format!("连接失败：{code}"),
        },
        other => format!("连接失败：{other}"),
    }
}

/** 把前端传入的相对路径拼接到配置的根路径下（POSIX 风格） */
fn resolve_path(config: &SshConfig, relative: &str) -> String {
    let root = config.root();
    let relative = relative.trim_matches('/');
    if relative.is_empty() {
        return if root.is_empty() { ".".to_string() } else { root };
    }
    if root.is_empty() {
        return relative.to_string();
    }
    if root == "/" {
        return format!("/{relative}");
    }
    format!("{root}/{relative}")
}

fn join_remote(parent: &str, name: &str) -> String {
    if parent == "/" {
        format!("/{name}")
    } else {
        format!("{parent}/{name}")
    }
}

async fn connect_session(config: &SshConfig, fingerprint: String) -> Result<SshSession, String> {
    let host = config.host.trim();
    if host.is_empty() {
        return Err("连接失败：缺少主机地址".into());
    }
    let port: u16 = config
        .port
        .trim()
        .parse()
        .map_err(|_| "连接失败：端口无效".to_string())?;
    let connect = client::connect(
        Arc::new(client::Config::default()),
        (host, port),
        SshHandler,
    );
    let mut handle = tokio::time::timeout(CONNECT_TIMEOUT, connect)
        .await
        .map_err(|_| "连接失败：连接超时".to_string())?
        .map_err(|error| format!("连接失败：{error}"))?;
    let username = config.username.trim();
    let authenticated = if config.auth_type == "privateKey" {
        let passphrase = if config.passphrase.is_empty() {
            None
        } else {
            Some(config.passphrase.as_str())
        };
        let key = decode_secret_key(config.private_key.trim(), passphrase)
            .map_err(|error| format!("auth: 私钥解析失败：{error}"))?;
        let hash_alg = handle
            .best_supported_rsa_hash()
            .await
            .map_err(|error| format!("连接失败：{error}"))?
            .flatten();
        let key = PrivateKeyWithHashAlg::new(Arc::new(key), hash_alg);
        handle
            .authenticate_publickey(username, key)
            .await
            .map_err(|error| format!("连接失败：{error}"))?
            .success()
    } else {
        handle
            .authenticate_password(username, config.password.clone())
            .await
            .map_err(|error| format!("连接失败：{error}"))?
            .success()
    };
    if !authenticated {
        return Err("auth: 认证失败，请检查用户名或凭据".into());
    }
    let channel = handle
        .channel_open_session()
        .await
        .map_err(|error| format!("连接失败：打开会话失败：{error}"))?;
    channel
        .request_subsystem(true, "sftp")
        .await
        .map_err(|error| format!("连接失败：启动 SFTP 子系统失败：{error}"))?;
    let sftp = SftpSession::new(channel.into_stream())
        .await
        .map_err(|error| format!("连接失败：初始化 SFTP 失败：{error}"))?;
    Ok(SshSession {
        fingerprint,
        sftp,
        _handle: handle,
    })
}

async fn session_for(state: &SshState, config: &SshConfig) -> Result<Arc<Mutex<SshSession>>, String> {
    let fingerprint = config.fingerprint();
    {
        let sessions = state.sessions.lock().await;
        if let Some(session) = sessions.get(&config.id) {
            let guard = session.lock().await;
            if guard.fingerprint == fingerprint {
                return Ok(session.clone());
            }
        }
    }
    let session = connect_session(config, fingerprint).await?;
    let shared = Arc::new(Mutex::new(session));
    state
        .sessions
        .lock()
        .await
        .insert(config.id.clone(), shared.clone());
    Ok(shared)
}

/** 操作失败且不是认证/路径问题时释放连接，下次访问自动重连 */
async fn finish<T>(
    state: &SshState,
    id: &str,
    result: Result<T, String>,
) -> Result<T, String> {
    if let Err(error) = &result {
        if !error.starts_with("auth:") && !error.starts_with("notfound:") {
            state.sessions.lock().await.remove(id);
        }
    }
    result
}

async fn list_entries(sftp: &SftpSession, path: &str) -> Result<Vec<SshEntryInfo>, String> {
    let entries = sftp.read_dir(path).await.map_err(map_sftp_error)?;
    let mut result = Vec::new();
    for entry in entries {
        let metadata = entry.metadata();
        result.push(SshEntryInfo {
            name: entry.file_name(),
            is_dir: metadata.file_type().is_dir(),
            size: metadata.len(),
            modified: metadata.mtime.map(|seconds| u64::from(seconds) * 1000),
        });
    }
    Ok(result)
}

async fn stat_entry(sftp: &SftpSession, path: &str) -> Result<SshStatInfo, String> {
    let metadata = sftp.metadata(path).await.map_err(map_sftp_error)?;
    Ok(SshStatInfo {
        is_dir: metadata.file_type().is_dir(),
        size: metadata.len(),
        modified: metadata.mtime.map(|seconds| u64::from(seconds) * 1000),
    })
}

async fn remove_recursive(sftp: &SftpSession, path: &str) -> Result<(), String> {
    let metadata = sftp.symlink_metadata(path).await.map_err(map_sftp_error)?;
    if !metadata.file_type().is_dir() {
        return sftp.remove_file(path).await.map_err(map_sftp_error);
    }
    let entries = sftp.read_dir(path).await.map_err(map_sftp_error)?;
    let children: Vec<String> = entries.map(|entry| entry.file_name()).collect();
    for child in children {
        let child_path = join_remote(path, &child);
        Box::pin(remove_recursive(sftp, &child_path)).await?;
    }
    sftp.remove_dir(path).await.map_err(map_sftp_error)
}

async fn create_directory(sftp: &SftpSession, path: &str) -> Result<(), String> {
    match sftp.create_dir(path).await {
        Ok(()) => Ok(()),
        Err(error) => {
            // 目录已存在时按成功处理
            match sftp.try_exists(path).await {
                Ok(true) => Ok(()),
                _ => Err(map_sftp_error(error)),
            }
        }
    }
}

#[tauri::command]
pub async fn ssh_list(
    state: State<'_, SshState>,
    config: SshConfig,
    path: String,
) -> Result<Vec<SshEntryInfo>, String> {
    let session = session_for(&state, &config).await?;
    let resolved = resolve_path(&config, &path);
    let result = {
        let guard = session.lock().await;
        list_entries(&guard.sftp, &resolved).await
    };
    finish(&state, &config.id, result).await
}

#[tauri::command]
pub async fn ssh_stat(
    state: State<'_, SshState>,
    config: SshConfig,
    path: String,
) -> Result<Option<SshStatInfo>, String> {
    let session = session_for(&state, &config).await?;
    let resolved = resolve_path(&config, &path);
    let result = {
        let guard = session.lock().await;
        match stat_entry(&guard.sftp, &resolved).await {
            Ok(info) => Ok(Some(info)),
            Err(error) if error.starts_with("notfound:") => Ok(None),
            Err(error) => Err(error),
        }
    };
    finish(&state, &config.id, result).await
}

#[tauri::command]
pub async fn ssh_read(
    state: State<'_, SshState>,
    config: SshConfig,
    path: String,
) -> Result<String, String> {
    let session = session_for(&state, &config).await?;
    let resolved = resolve_path(&config, &path);
    let result = {
        let guard = session.lock().await;
        guard
            .sftp
            .read(&resolved)
            .await
            .map(|bytes| BASE64.encode(bytes))
            .map_err(map_sftp_error)
    };
    finish(&state, &config.id, result).await
}

#[tauri::command]
pub async fn ssh_write(
    state: State<'_, SshState>,
    config: SshConfig,
    path: String,
    data: String,
) -> Result<(), String> {
    let bytes = if data.is_empty() {
        Vec::new()
    } else {
        BASE64
            .decode(data.as_bytes())
            .map_err(|error| format!("写入内容解码失败：{error}"))?
    };
    let session = session_for(&state, &config).await?;
    let resolved = resolve_path(&config, &path);
    let result = {
        let guard = session.lock().await;
        guard.sftp.write(&resolved, &bytes).await.map_err(map_sftp_error)
    };
    finish(&state, &config.id, result).await
}

#[tauri::command]
pub async fn ssh_mkdir(
    state: State<'_, SshState>,
    config: SshConfig,
    path: String,
) -> Result<(), String> {
    let session = session_for(&state, &config).await?;
    let resolved = resolve_path(&config, &path);
    let result = {
        let guard = session.lock().await;
        create_directory(&guard.sftp, &resolved).await
    };
    finish(&state, &config.id, result).await
}

#[tauri::command]
pub async fn ssh_remove(
    state: State<'_, SshState>,
    config: SshConfig,
    path: String,
    is_dir: bool,
) -> Result<(), String> {
    let session = session_for(&state, &config).await?;
    let resolved = resolve_path(&config, &path);
    let result = {
        let guard = session.lock().await;
        if is_dir {
            remove_recursive(&guard.sftp, &resolved).await
        } else {
            guard.sftp.remove_file(&resolved).await.map_err(map_sftp_error)
        }
    };
    finish(&state, &config.id, result).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_path_joins_root_and_relative() {
        let mut config = SshConfig {
            id: "1".into(),
            host: "example.com".into(),
            port: "22".into(),
            username: "user".into(),
            auth_type: "password".into(),
            password: String::new(),
            private_key: String::new(),
            passphrase: String::new(),
            root_path: String::new(),
        };
        assert_eq!(resolve_path(&config, ""), ".");
        assert_eq!(resolve_path(&config, "docs/a.txt"), "docs/a.txt");
        config.root_path = "/home/user/".into();
        assert_eq!(resolve_path(&config, ""), "/home/user");
        assert_eq!(resolve_path(&config, "docs/a.txt"), "/home/user/docs/a.txt");
        config.root_path = "/".into();
        assert_eq!(resolve_path(&config, "docs"), "/docs");
    }
}

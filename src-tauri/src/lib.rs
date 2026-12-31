#[cfg(target_os = "android")]
mod android;
mod db;
mod files;
mod proxy;
mod remote;
mod storage;
mod system;

use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::Manager;
#[cfg(desktop)]
use tauri_plugin_window_state::StateFlags;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .on_permission_request(|_, kind| match kind {
            PermissionKind::Microphone | PermissionKind::ClipboardRead => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());
    // 单实例与窗口状态记忆仅桌面端可用，移动端由系统负责生命周期
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        // 窗口无边框由配置决定，旧版本保存的 decorations 状态不能恢复，否则会重新出现系统标题栏
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(
                    StateFlags::SIZE
                        | StateFlags::POSITION
                        | StateFlags::MAXIMIZED
                        | StateFlags::FULLSCREEN,
                )
                .build(),
        );
    builder
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let attachments = data_dir.join("attachments");
            std::fs::create_dir_all(&attachments)?;
            let db_state = db::open(&data_dir.join("ais.db"))?;
            let proxy_state = proxy::start()?;
            app.manage(db_state);
            app.manage(storage::StoragePaths { attachments });
            app.manage(proxy_state);
            app.manage(remote::SshState::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::db_health,
            storage::settings_load,
            storage::settings_set,
            storage::secret_get,
            storage::secret_set,
            storage::secret_delete,
            storage::topic_summaries_list,
            storage::topic_load,
            storage::topic_save,
            storage::topic_rename,
            storage::topic_delete,
            storage::attachment_save,
            storage::attachment_info,
            storage::attachment_load,
            storage::staging_clear,
            storage::staging_add_topics,
            storage::staging_save_files,
            storage::staging_update_file_types,
            storage::staging_commit,
            storage::file_location_load,
            storage::file_location_save,
            storage::file_location_delete,
            storage::file_location_meta_save,
            storage::file_location_meta_load,
            storage::dir_meta_load,
            storage::dir_meta_save,
            storage::dir_meta_delete,
            files::fs_read_dir,
            files::fs_stat,
            files::fs_read_bytes,
            files::fs_read_text,
            files::fs_write_text,
            files::fs_write_base64,
            files::fs_create_dir,
            files::fs_remove,
            files::pick_directory,
            files::pick_save_path,
            files::open_external,
            system::open_temp_file,
            system::set_system_bars,
            proxy::proxy_base_url,
            remote::ssh_list,
            remote::ssh_stat,
            remote::ssh_read,
            remote::ssh_write,
            remote::ssh_mkdir,
            remote::ssh_remove,
        ])
        .run(tauri::generate_context!())
        .expect("ais 启动失败");
}

mod db;
mod files;
mod proxy;

use tauri::Manager;

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let db_state = db::open(&data_dir.join("ais.db"))?;
            let proxy_state = proxy::start()?;
            app.manage(db_state);
            app.manage(proxy_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            db::db_health,
            db::db_set_value,
            db::db_get_value,
            files::fs_read_dir,
            files::fs_read_text,
            files::fs_write_text,
            proxy::proxy_base_url,
        ])
        .run(tauri::generate_context!())
        .expect("ais 启动失败");
}

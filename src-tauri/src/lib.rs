//! 玄鸟待办 Tauri 入口。
//!
//! 业务页面与后端接口和网页版完全共用，这里只补三件平台能力：
//! 1. 凭据存储（Windows DPAPI / Android Keystore）；
//! 2. 已同步提醒的系统投递；
//! 3. 导出文件的本地落盘。

mod credentials;
mod files;
mod reminders;

#[cfg(target_os = "android")]
mod android;

use tauri::{AppHandle, Manager, State};

use reminders::{Reminder, Scheduler};

/// 构建时注入的渠道信息，安装版在设置页原样展示，便于核对产物。
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInfo {
    pub version: String,
    pub build_id: String,
    pub api_base: String,
    pub platform: String,
    pub credential_backend: String,
}

#[tauri::command]
fn runtime_info(app: AppHandle) -> RuntimeInfo {
    RuntimeInfo {
        version: app.package_info().version.to_string(),
        build_id: option_env!("BIRDTOO_BUILD_ID").unwrap_or("dev").to_string(),
        api_base: option_env!("BIRDTOO_API_BASE").unwrap_or("").to_string(),
        platform: std::env::consts::OS.to_string(),
        credential_backend: credentials::backend_name().to_string(),
    }
}

#[tauri::command]
fn credential_get(app: AppHandle, key: String) -> Result<Option<String>, String> {
    credentials::read_secret(&app, &key)
}

#[tauri::command]
fn credential_set(app: AppHandle, key: String, value: String) -> Result<(), String> {
    credentials::write_secret(&app, &key, &value)
}

#[tauri::command]
fn credential_delete(app: AppHandle, key: String) -> Result<(), String> {
    credentials::delete_secret(&app, &key)
}

#[tauri::command]
fn reminder_sync(app: AppHandle, scheduler: State<'_, Scheduler>, items: Vec<Reminder>) -> usize {
    scheduler.sync(&app, items)
}

#[tauri::command]
fn reminder_clear(app: AppHandle, scheduler: State<'_, Scheduler>) {
    scheduler.clear(&app)
}

#[tauri::command]
fn reminder_take_opened(scheduler: State<'_, Scheduler>) -> Option<String> {
    scheduler.take_opened()
}

#[tauri::command]
fn save_export_file(path: String, data_base64: String) -> Result<String, String> {
    files::write_export_file(&path, &data_base64)
}

#[tauri::command]
fn save_download(filename: String, mime: String, data_base64: String) -> Result<String, String> {
    files::save_download(&filename, &mime, &data_base64)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_http::init());

    builder
        .setup(|app| {
            let scheduler = Scheduler::new();
            #[cfg(not(target_os = "android"))]
            scheduler.start(app.handle().clone());
            app.manage(scheduler);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            runtime_info,
            credential_get,
            credential_set,
            credential_delete,
            reminder_sync,
            reminder_clear,
            reminder_take_opened,
            save_export_file,
            save_download
        ])
        .run(tauri::generate_context!())
        .expect("玄鸟待办启动失败");
}

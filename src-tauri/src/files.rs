//! 文件落盘：导出与备份下载走「已认证请求 → 本地保存」。
//!
//! - 桌面：前端用系统保存对话框拿到目标路径，Rust 只负责把字节写进去；
//!   路径由用户在对话框里选，避免应用随意写盘。
//! - Android：走 MediaStore 写入「下载」目录（Android 10+ 无需存储权限），
//!   返回 content:// 地址，便于后续用系统应用打开。

use std::fs;
use std::path::Path;

use base64::Engine;

fn decode(data_base64: &str) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD
        .decode(data_base64.trim())
        .map_err(|err| format!("文件内容解码失败：{err}"))
}

/// 桌面端：写入用户在保存对话框里选定的路径。
pub fn write_export_file(path: &str, data: &str) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        let _ = (path, data);
        Err("Android 请使用系统下载目录保存".to_string())
    }
    #[cfg(not(target_os = "android"))]
    {
        let bytes = decode(data)?;
        let target = Path::new(path);
        if let Some(parent) = target.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent).map_err(|err| format!("创建目录失败：{err}"))?;
            }
        }
        fs::write(target, &bytes).map_err(|err| format!("写入文件失败：{err}"))?;
        Ok(path.to_string())
    }
}

/// Android：写入系统「下载」目录，返回 content:// 地址。
pub fn save_download(filename: &str, mime: &str, data: &str) -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        decode(data)?;
        crate::android::call_static_string(
            "cn.bird88.birdtodo.DownloadSaver",
            "save",
            &[filename.to_string(), mime.to_string(), data.to_string()],
        )
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (filename, mime, data);
        Err("桌面端请使用保存对话框".to_string())
    }
}

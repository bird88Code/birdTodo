//! 会话令牌等敏感凭据的落盘。
//!
//! 设计目标（对应开发计划第二步）：
//! - 令牌不进网页存储、URL、日志或构建产物，只写磁盘上的密文文件；
//! - Windows 用当前用户的 DPAPI 加密，换用户或换机器都无法解密；
//! - Android 用系统 Keystore 里的 AES-GCM 密钥加密，密文落在应用私有目录；
//! - 其他平台（开发调试用）退化为明文文件，并在文件名上显式标注。

use std::fs;
use std::path::PathBuf;

#[cfg(all(not(windows), not(target_os = "android")))]
use base64::Engine;
use tauri::{AppHandle, Manager};

fn credentials_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("无法定位应用数据目录：{err}"))?
        .join("credentials");
    fs::create_dir_all(&dir).map_err(|err| format!("无法创建凭据目录：{err}"))?;
    Ok(dir)
}

/// 键名可能包含 URL 等字符，转成安全的文件名，并附加短哈希避免截断后重名。
fn file_for(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
    let mut safe: String = key
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' { c } else { '_' })
        .collect();
    if safe.len() > 60 {
        safe.truncate(60);
    }
    // FNV-1a：足够区分键名，且不引入额外依赖
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in key.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    Ok(credentials_dir(app)?.join(format!("{safe}.{hash:016x}.bin")))
}

pub fn backend_name() -> &'static str {
    #[cfg(windows)]
    {
        "dpapi"
    }
    #[cfg(target_os = "android")]
    {
        "android-keystore"
    }
    #[cfg(all(not(windows), not(target_os = "android")))]
    {
        "plain"
    }
}

pub fn write_secret(app: &AppHandle, key: &str, value: &str) -> Result<(), String> {
    let path = file_for(app, key)?;
    let sealed = seal(value.as_bytes())?;
    // 先写临时文件再改名，避免中途崩溃留下半截密文
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, sealed).map_err(|err| format!("写入凭据失败：{err}"))?;
    fs::rename(&tmp, &path).map_err(|err| format!("提交凭据失败：{err}"))?;
    Ok(())
}

pub fn read_secret(app: &AppHandle, key: &str) -> Result<Option<String>, String> {
    let path = file_for(app, key)?;
    if !path.exists() {
        return Ok(None);
    }
    let sealed = fs::read(&path).map_err(|err| format!("读取凭据失败：{err}"))?;
    match unseal(&sealed) {
        Ok(plain) => String::from_utf8(plain)
            .map(Some)
            .map_err(|_| "凭据内容不是有效文本".to_string()),
        Err(err) => {
            // 换机器、换用户或系统密钥被重置时无法解密：直接丢弃坏凭据，让用户重新登录
            let _ = fs::remove_file(&path);
            Err(err)
        }
    }
}

pub fn delete_secret(app: &AppHandle, key: &str) -> Result<(), String> {
    let path = file_for(app, key)?;
    if path.exists() {
        fs::remove_file(&path).map_err(|err| format!("删除凭据失败：{err}"))?;
    }
    Ok(())
}

/* ---------------------------------- 加解密 ---------------------------------- */

#[cfg(windows)]
fn seal(plain: &[u8]) -> Result<Vec<u8>, String> {
    dpapi::protect(plain)
}

#[cfg(windows)]
fn unseal(sealed: &[u8]) -> Result<Vec<u8>, String> {
    dpapi::unprotect(sealed)
}

#[cfg(target_os = "android")]
fn seal(plain: &[u8]) -> Result<Vec<u8>, String> {
    let text = std::str::from_utf8(plain).map_err(|err| format!("凭据编码失败：{err}"))?;
    let cipher = crate::android::call_static_string(
        "cn.bird88.birdtodo.SecureStore",
        "encrypt",
        &[text.to_string()],
    )?;
    Ok(cipher.into_bytes())
}

#[cfg(target_os = "android")]
fn unseal(sealed: &[u8]) -> Result<Vec<u8>, String> {
    let text = std::str::from_utf8(sealed).map_err(|err| format!("凭据编码失败：{err}"))?;
    let plain = crate::android::call_static_string(
        "cn.bird88.birdtodo.SecureStore",
        "decrypt",
        &[text.to_string()],
    )?;
    Ok(plain.into_bytes())
}

#[cfg(all(not(windows), not(target_os = "android")))]
fn seal(plain: &[u8]) -> Result<Vec<u8>, String> {
    let b64 = base64::engine::general_purpose::STANDARD.encode(plain);
    Ok(format!("PLAIN\n{b64}").into_bytes())
}

#[cfg(all(not(windows), not(target_os = "android")))]
fn unseal(sealed: &[u8]) -> Result<Vec<u8>, String> {
    let text = std::str::from_utf8(sealed).map_err(|err| format!("凭据解码失败：{err}"))?;
    let body = text.strip_prefix("PLAIN\n").ok_or("未知的凭据格式")?;
    base64::engine::general_purpose::STANDARD
        .decode(body.trim())
        .map_err(|err| format!("凭据解码失败：{err}"))
}

#[cfg(windows)]
mod dpapi {
    use std::ptr;
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    fn blob(data: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB {
            cbData: data.len() as u32,
            pbData: data.as_ptr() as *mut u8,
        }
    }

    pub fn protect(plain: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(plain);
        let mut output = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptProtectData(
                &input,
                ptr::null(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err("DPAPI 加密失败".to_string());
        }
        let out = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
        unsafe {
            LocalFree(output.pbData as *mut core::ffi::c_void);
        }
        Ok(out)
    }

    pub fn unprotect(sealed: &[u8]) -> Result<Vec<u8>, String> {
        let input = blob(sealed);
        let mut output = CRYPT_INTEGER_BLOB {
            cbData: 0,
            pbData: ptr::null_mut(),
        };
        let ok = unsafe {
            CryptUnprotectData(
                &input,
                ptr::null_mut(),
                ptr::null(),
                ptr::null_mut(),
                ptr::null_mut(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if ok == 0 {
            return Err("DPAPI 解密失败（凭据可能来自其他用户或其他机器）".to_string());
        }
        let out = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
        unsafe {
            LocalFree(output.pbData as *mut core::ffi::c_void);
        }
        Ok(out)
    }
}

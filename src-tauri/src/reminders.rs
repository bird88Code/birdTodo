//! 已同步提醒的本机投递。
//!
//! - 桌面（Windows）：Rust 侧常驻线程按 10s 粒度检查待投递清单，到点用系统通知弹出；
//!   应用最小化时依然有效。通知被点击会激活窗口，前端随后取走待导航的目标。
//! - Android：交给系统 AlarmManager（精确闹钟，锁屏/后台也能响），到点由
//!   ReminderReceiver 发通知，点击把目标写进 Activity Intent，前端启动或回到前台时取走。
//!
//! 客户端的「同步后重排」是唯一入口：每次拿到 `/reminders?filter=upcoming` 都整体覆盖，
//! 服务端取消的计划随之撤销，避免旧计划残留。

use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    /// 与服务端 reminder_deliveries 的去重键一致：subjectType:subjectUid:fireAt
    pub id: String,
    pub subject_type: String,
    pub subject_uid: String,
    pub fire_at: String,
    pub title: String,
    #[serde(default)]
    pub body: String,
}

#[derive(Default)]
struct Inner {
    items: Vec<Reminder>,
    fired: HashSet<String>,
    last_opened: Option<String>,
}

pub struct Scheduler {
    inner: Arc<Mutex<Inner>>,
}

impl Scheduler {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(Inner::default())),
        }
    }

    /// 覆盖同步：传入最新待投递清单，返回实际挂上的数量。
    pub fn sync(&self, app: &AppHandle, items: Vec<Reminder>) -> usize {
        #[cfg(target_os = "android")]
        {
            crate::android::schedule_reminders(app, &items);
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = app;
        }
        let mut inner = self.inner.lock().unwrap();
        inner.items = items;
        // 已触发记录只保留仍在清单里的，避免集合无限增长
        let keep: HashSet<String> = inner.items.iter().map(|r| r.id.clone()).collect();
        inner.fired.retain(|id| keep.contains(id));
        inner.items.len()
    }

    pub fn clear(&self, app: &AppHandle) {
        #[cfg(target_os = "android")]
        {
            crate::android::cancel_all(Some(app));
        }
        #[cfg(not(target_os = "android"))]
        {
            let _ = app;
        }
        let mut inner = self.inner.lock().unwrap();
        inner.items.clear();
        inner.fired.clear();
    }

    /// 取走「刚被点击、等待导航」的目标（只返回一次）。
    pub fn take_opened(&self) -> Option<String> {
        #[cfg(target_os = "android")]
        {
            if let Some(target) = crate::android::take_pending_target() {
                return Some(target);
            }
        }
        let mut inner = self.inner.lock().unwrap();
        inner.last_opened.take()
    }

    #[cfg(not(target_os = "android"))]
    pub fn start(&self, app: AppHandle) {
        let inner = self.inner.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(Duration::from_secs(10));
            let due = {
                let mut guard = inner.lock().unwrap();
                let now = time::OffsetDateTime::now_utc();
                let candidates = guard.items.clone();
                let mut due: Vec<Reminder> = Vec::new();
                for item in candidates.iter() {
                    if guard.fired.contains(&item.id) {
                        continue;
                    }
                    let Ok(at) = time::OffsetDateTime::parse(&item.fire_at, &time::format_description::well_known::Rfc3339)
                    else {
                        continue;
                    };
                    // 晚于 10 分钟的旧计划不再打扰（例如刚开机补跑）
                    if at <= now + time::Duration::seconds(1) {
                        if now - at < time::Duration::minutes(10) {
                            due.push(item.clone());
                        }
                        guard.fired.insert(item.id.clone());
                    }
                }
                due
            };
            for item in due {
                notify(&app, &item);
                let mut guard = inner.lock().unwrap();
                // 返回去重键（type:uid:fireAt），前端据此还原目标并跳转
                guard.last_opened = Some(item.id.clone());
            }
        });
    }
}

#[cfg(not(target_os = "android"))]
fn notify(app: &AppHandle, item: &Reminder) {
    use tauri_plugin_notification::NotificationExt;
    let _ = app
        .notification()
        .builder()
        .title(item.title.clone())
        .body(item.body.clone())
        .show();
}

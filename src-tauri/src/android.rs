//! Android 侧的 JNI 桥接：调用 app 模块里的 Java 助手。
//!
//! 为什么不用 Kotlin 插件：这里只需要「读写一个 Keystore 加密串」和「挂/撤系统闹钟」
//! 两件小事，直接放在 app 模块的 Java 类里，Rust 用 JNI 调静态方法即可，
//! 不必再引入一套 Gradle 子工程；Java 源码随仓库提交，构建可复现。

#![cfg(target_os = "android")]

use jni::objects::{JClass, JObject, JObjectArray, JString, JValue};
use jni::sys::jlong;
use jni::JNIEnv;

use crate::reminders::Reminder;

fn with_env<T>(f: impl FnOnce(&mut JNIEnv, &JObject) -> Result<T, String>) -> Result<T, String> {
    let ctx = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) }
        .map_err(|err| format!("无法取得 JavaVM：{err:?}"))?;
    let mut env = vm
        .attach_current_thread()
        .map_err(|err| format!("无法附着 Java 线程：{err:?}"))?;
    let context = unsafe { JObject::from_raw(ctx.context().cast()) };
    f(&mut env, &context)
}

fn load_class<'a>(env: &mut JNIEnv<'a>, context: &JObject, name: &str) -> Result<JObject<'a>, String> {
    let loader = env
        .call_method(context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])
        .and_then(|value| value.l())
        .map_err(|err| format!("取 ClassLoader 失败：{err:?}"))?;
    let jname = env
        .new_string(name)
        .map_err(|err| format!("构造类名失败：{err:?}"))?;
    env.call_method(
        &loader,
        "loadClass",
        "(Ljava/lang/String;)Ljava/lang/Class;",
        &[JValue::Object(&jname)],
    )
    .and_then(|value| value.l())
    .map_err(|err| format!("加载 {name} 失败：{err:?}"))
}

/// 调用 `public static String method(String...)`。
pub fn call_static_string(class: &str, method: &str, args: &[String]) -> Result<String, String> {
    with_env(|env, context| {
        let cls = JClass::from(load_class(env, context, class)?);
        let mut jargs: Vec<JString> = Vec::new();
        for arg in args {
            jargs.push(env.new_string(arg).map_err(|err| format!("参数编码失败：{err:?}"))?);
        }
        let refs: Vec<JValue> = jargs.iter().map(|s| JValue::Object(s)).collect();
        let signature = format!(
            "({})Ljava/lang/String;",
            "Ljava/lang/String;".repeat(args.len())
        );
        let result = env
            .call_static_method(&cls, method, &signature, &refs)
            .map_err(|err| format!("{class}.{method} 调用失败：{err:?}"))?
            .l()
            .map_err(|err| format!("返回值不是对象：{err:?}"))?;
        if result.is_null() {
            return Ok(String::new());
        }
        let text: String = env
            .get_string(&JString::from(result))
            .map_err(|err| format!("读取返回值失败：{err:?}"))?
            .into();
        Ok(text)
    })
}

/// 覆盖式安排系统闹钟：Java 侧先撤掉上一轮全部计划，再挂新的。
pub fn schedule_reminders(_app: &tauri::AppHandle, items: &[Reminder]) {
    if items.is_empty() {
        cancel_all(None);
        return;
    }
    let ids: Vec<String> = items.iter().map(|i| i.id.clone()).collect();
    let titles: Vec<String> = items.iter().map(|i| i.title.clone()).collect();
    let bodies: Vec<String> = items.iter().map(|i| i.body.clone()).collect();
    let targets: Vec<String> = items.iter().map(|i| i.id.clone()).collect();
    let result = with_env(|env, context| {
        let cls = JClass::from(load_class(env, context, "cn.bird88.birdtodo.ReminderAlarm")?);
        let id_arr = string_array(env, &ids)?;
        let title_arr = string_array(env, &titles)?;
        let body_arr = string_array(env, &bodies)?;
        let target_arr = string_array(env, &targets)?;
        let times: Vec<jlong> = items.iter().map(|i| fire_at_millis(i)).collect();
        let time_arr = env
            .new_long_array(times.len() as i32)
            .map_err(|err| format!("时间数组创建失败：{err:?}"))?;
        env.set_long_array_region(&time_arr, 0, &times)
            .map_err(|err| format!("时间数组写入失败：{err:?}"))?;
        env.call_static_method(
            &cls,
            "scheduleAll",
            "(Landroid/content/Context;[Ljava/lang/String;[Ljava/lang/String;[Ljava/lang/String;[Ljava/lang/String;[J)V",
            &[
                JValue::Object(context),
                JValue::Object(&id_arr),
                JValue::Object(&title_arr),
                JValue::Object(&body_arr),
                JValue::Object(&target_arr),
                JValue::Object(&time_arr),
            ],
        )
        .map_err(|err| format!("scheduleAll 调用失败：{err:?}"))?;
        Ok(())
    });
    if let Err(err) = result {
        eprintln!("[birdtodo] 安排 Android 提醒失败：{err}");
    }
}

fn string_array<'a>(env: &mut JNIEnv<'a>, values: &[String]) -> Result<JObjectArray<'a>, String> {
    let array = env
        .new_object_array(values.len() as i32, "java/lang/String", JObject::null())
        .map_err(|err| format!("字符串数组创建失败：{err:?}"))?;
    for (index, value) in values.iter().enumerate() {
        let item = env
            .new_string(value)
            .map_err(|err| format!("字符串编码失败：{err:?}"))?;
        env.set_object_array_element(&array, index as i32, &item)
            .map_err(|err| format!("字符串数组写入失败：{err:?}"))?;
    }
    Ok(array)
}

fn fire_at_millis(item: &Reminder) -> jlong {
    time::OffsetDateTime::parse(&item.fire_at, &time::format_description::well_known::Rfc3339)
        .map(|at| at.unix_timestamp_nanos() / 1_000_000)
        .unwrap_or(0) as jlong
}

pub fn cancel_all(_app: Option<&tauri::AppHandle>) {
    cancel_all_ids();
}

/// 撤销本应用安排过的全部提醒（Java 侧维护已排期清单）。
fn cancel_all_ids() {
    let empty: Vec<String> = Vec::new();
    let result = with_env(|env, context| {
        let cls = JClass::from(load_class(env, context, "cn.bird88.birdtodo.ReminderAlarm")?);
        let arr = string_array(env, &empty)?;
        env.call_static_method(
            &cls,
            "cancelAll",
            "(Landroid/content/Context;[Ljava/lang/String;)V",
            &[JValue::Object(context), JValue::Object(&arr)],
        )
        .map_err(|err| format!("cancelAll 调用失败：{err:?}"))?;
        Ok(())
    });
    if let Err(err) = result {
        eprintln!("[birdtodo] 撤销 Android 提醒失败：{err}");
    }
}

/// 取走通知点击带来的导航目标（MainActivity 里暂存）。
pub fn take_pending_target() -> Option<String> {
    match call_static_string("cn.bird88.birdtodo.MainActivity", "takeTarget", &[]) {
        Ok(value) if !value.is_empty() => Some(value),
        _ => None,
    }
}

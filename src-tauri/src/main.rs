// Windows 与 Linux 走独立窗口，Android 由系统拉起 Activity。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    birdtodo_lib::run()
}

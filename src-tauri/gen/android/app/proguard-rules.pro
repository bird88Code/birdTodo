# 项目自有的 ProGuard 规则。
#
# Rust 侧通过 JNI 反射调用这些类和方法，R8 不能改名，否则运行时会找不到。

-keep class cn.bird88.birdtodo.SecureStore { *; }
-keep class cn.bird88.birdtodo.ReminderAlarm { *; }
-keep class cn.bird88.birdtodo.ReminderReceiver { *; }
-keep class cn.bird88.birdtodo.DownloadSaver { *; }
-keep class cn.bird88.birdtodo.AppContextHolder { *; }
-keep class cn.bird88.birdtodo.MainActivity { *; }

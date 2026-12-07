package cn.bird88.birdtodo

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import java.io.File

/**
 * 把导出文件写进系统「下载」目录。
 *
 * Android 10+ 走 MediaStore，不需要存储权限，其它应用也能在「文件/下载」里看到；
 * Android 9 及以下落到应用专属外部目录（受分区存储限制，这里不做全局写盘）。
 * 返回值是可直接打开的 content:// 或 file:// 地址。
 */
object DownloadSaver {
  @JvmStatic
  fun save(name: String, mime: String, dataBase64: String): String {
    val context = AppContextHolder.context ?: throw IllegalStateException("应用上下文尚未就绪")
    val bytes = Base64.decode(dataBase64, Base64.NO_WRAP)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      val values = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, name)
        put(MediaStore.Downloads.MIME_TYPE, mime)
        put(MediaStore.Downloads.IS_PENDING, 1)
      }
      val resolver = context.contentResolver
      val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
        ?: throw IllegalStateException("无法在下载目录创建文件")
      resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: throw IllegalStateException("无法写入下载文件")
      values.clear()
      values.put(MediaStore.Downloads.IS_PENDING, 0)
      resolver.update(uri, values, null, null)
      return uri.toString()
    }

    val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
      ?: File(context.filesDir, "downloads")
    if (!dir.exists()) dir.mkdirs()
    val file = File(dir, name)
    file.writeBytes(bytes)
    return file.toURI().toString()
  }
}

/** Tauri 的 Android 入口会设置应用上下文，供 JNI 回调里取用。 */
object AppContextHolder {
  @Volatile
  var context: Context? = null
}

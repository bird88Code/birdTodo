package cn.bird88.birdtodo

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * 会话令牌的加解密。
 *
 * 密钥生成在 Android Keystore 里（不出安全硬件/系统密钥库），
 * 用 AES-256-GCM 加密后再由 Rust 写到应用私有目录：
 * 即使拿到私有目录里的文件，换设备或换应用也无法解密。
 */
object SecureStore {
  private const val KEYSTORE = "AndroidKeyStore"
  private const val ALIAS = "birdtodo.credentials"
  private const val IV_LENGTH = 12

  private fun key(): SecretKey {
    val store = KeyStore.getInstance(KEYSTORE)
    store.load(null)
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
    generator.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build()
    )
    return generator.generateKey()
  }

  @JvmStatic
  fun encrypt(plain: String): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    val cipherText = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
    val iv = cipher.iv
    val output = ByteArray(iv.size + cipherText.size)
    System.arraycopy(iv, 0, output, 0, iv.size)
    System.arraycopy(cipherText, 0, output, iv.size, cipherText.size)
    return Base64.encodeToString(output, Base64.NO_WRAP)
  }

  @JvmStatic
  fun decrypt(encoded: String): String {
    val raw = Base64.decode(encoded, Base64.NO_WRAP)
    val iv = raw.copyOfRange(0, IV_LENGTH)
    val body = raw.copyOfRange(IV_LENGTH, raw.size)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
    return String(cipher.doFinal(body), Charsets.UTF_8)
  }
}

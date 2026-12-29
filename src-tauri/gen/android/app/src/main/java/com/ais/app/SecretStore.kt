package com.ais.app

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Android Keystore 凭据存储：
 * - 主密钥常驻 AndroidKeyStore（AES-256-GCM，不可导出）；
 * - 密文按 id 存入应用私有 SharedPreferences，内容为 IV + 密文；
 * - 密钥失效或数据损坏时按不存在处理，由上层重新录入。
 */
object SecretStore {
    private const val KEYSTORE = "AndroidKeyStore"
    private const val KEY_ALIAS = "ais-secrets"
    private const val PREFS_NAME = "ais_secrets"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val IV_LENGTH = 12
    private const val TAG_LENGTH = 128

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun secretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        val existing = keyStore.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) return existing
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    @JvmStatic
    fun get(context: Context, id: String): String? {
        return try {
            val encoded = prefs(context).getString(id, null) ?: return null
            val blob = Base64.decode(encoded, Base64.NO_WRAP)
            if (blob.size <= IV_LENGTH) return null
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, secretKey(), GCMParameterSpec(TAG_LENGTH, blob, 0, IV_LENGTH))
            val plain = cipher.doFinal(blob, IV_LENGTH, blob.size - IV_LENGTH)
            String(plain, Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    @JvmStatic
    fun set(context: Context, id: String, value: String): Boolean {
        return try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, secretKey())
            val ciphertext = cipher.doFinal(value.toByteArray(Charsets.UTF_8))
            val blob = cipher.iv + ciphertext
            prefs(context).edit().putString(id, Base64.encodeToString(blob, Base64.NO_WRAP)).commit()
        } catch (_: Exception) {
            false
        }
    }

    @JvmStatic
    fun delete(context: Context, id: String): Boolean {
        return try {
            prefs(context).edit().remove(id).commit()
        } catch (_: Exception) {
            false
        }
    }
}

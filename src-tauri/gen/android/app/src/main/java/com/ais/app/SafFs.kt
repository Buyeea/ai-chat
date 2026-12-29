package com.ais.app

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.OpenableColumns
import android.util.Base64
import android.webkit.MimeTypeMap
import org.json.JSONArray
import org.json.JSONObject
import java.io.FileNotFoundException

/**
 * Android SAF 文件桥接：
 * - 目录树与另存为文档统一编码为 `saf://tree/<base64(uri)>/<编码后的根名称>/<子项...>`
 *   与 `saf://doc/<base64(uri)>/<编码后的名称>`，作为前端句柄的 nativePath；
 * - 目录树 URI 在用户选择时持久化授权，之后通过 DocumentsContract 列举/读写/删除；
 * - 所有方法在 Kotlin 内捕获异常并转换为中文提示，供 Rust 经 JNI 调用。
 */
object SafFs {
    private const val PREFIX = "saf://"
    private const val PPENDING = "__pending__"
    private const val REQUEST_PICK_DIRECTORY = 43001
    private const val REQUEST_CREATE_DOCUMENT = 43002
    private const val ROOT_FALLBACK_NAME = "存储位置"

    private class Target(val uri: Uri, val tree: Boolean, val children: List<String>)

    @Volatile private var pickerFinished = false
    @Volatile private var pickerPath: String? = null
    @Volatile private var pickerError: String? = null

    // ---------------------------- 路径解析 ----------------------------

    private fun encodeUri(uri: Uri): String = Base64.encodeToString(
        uri.toString().toByteArray(Charsets.UTF_8),
        Base64.URL_SAFE or Base64.NO_WRAP,
    )

    private fun decodeUri(text: String): Uri = Uri.parse(String(Base64.decode(text, Base64.URL_SAFE), Charsets.UTF_8))

    private fun rootPath(treeUri: Uri, name: String): String =
        PREFIX + "tree/" + encodeUri(treeUri) + "/" + Uri.encode(name.ifEmpty { ROOT_FALLBACK_NAME })

    private fun documentPath(docUri: Uri, name: String): String =
        PREFIX + "doc/" + encodeUri(docUri) + "/" + Uri.encode(name)

    private fun parsePath(path: String): Target {
        if (!path.startsWith(PREFIX)) {
            throw IllegalArgumentException("无效的存储路径")
        }
        val parts = path.removePrefix(PREFIX).split('/')
        if (parts.size < 3) {
            throw IllegalArgumentException("无效的存储路径")
        }
        val mode = parts[0]
        if (mode != "tree" && mode != "doc") {
            throw IllegalArgumentException("无效的存储路径")
        }
        if (parts[2].isEmpty()) {
            throw IllegalArgumentException("无效的存储路径")
        }
        val uri = try {
            decodeUri(parts[1])
        } catch (_: Exception) {
            throw IllegalArgumentException("无效的存储路径")
        }
        return Target(uri, mode == "tree", parts.drop(3))
    }

    /** 树路径对应的 DocumentsContract 文档 id：根为树文档 id，子项按相对名称逐级拼接 */
    private fun docId(treeUri: Uri, children: List<String>): String {
        val base = DocumentsContract.getTreeDocumentId(treeUri)
        return if (children.isEmpty()) base else base + "/" + children.joinToString("/")
    }

    private fun documentUri(target: Target): Uri =
        if (target.tree) DocumentsContract.buildDocumentUriUsingTree(target.uri, docId(target.uri, target.children))
        else target.uri

    private fun parentOf(target: Target): Pair<Uri, String> {
        if (!target.tree || target.children.isEmpty()) {
            throw IllegalArgumentException("该位置不支持新建")
        }
        val parentChildren = target.children.dropLast(1)
        val parentUri = DocumentsContract.buildDocumentUriUsingTree(target.uri, docId(target.uri, parentChildren))
        return parentUri to target.children.last()
    }

    private fun childPath(parent: String, name: String): String =
        if (parent.endsWith("/")) parent + name else "$parent/$name"

    // ---------------------------- 通用工具 ----------------------------

    private inline fun <T> guarded(prefix: String, block: () -> T): T {
        return try {
            block()
        } catch (error: SecurityException) {
            throw IllegalStateException("$prefix：没有存储访问权限")
        } catch (error: Exception) {
            throw IllegalStateException("$prefix：${error.message ?: error.javaClass.simpleName}")
        }
    }

    private fun mimeTypeForName(name: String): String {
        val dot = name.lastIndexOf('.')
        if (dot <= 0 || dot == name.length - 1) {
            return "application/octet-stream"
        }
        val extension = name.substring(dot + 1).lowercase()
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?: "application/octet-stream"
    }

    private fun queryMime(uri: Uri, resolver: android.content.ContentResolver): String? {
        val cursor = try {
            resolver.query(uri, arrayOf(Document.COLUMN_MIME_TYPE), null, null, null)
        } catch (_: FileNotFoundException) {
            return null
        } catch (_: IllegalArgumentException) {
            return null
        }
        return cursor?.use { if (it.moveToFirst() && !it.isNull(0)) it.getString(0) else null }
    }

    private fun queryDisplayName(context: Context, uri: Uri): String? {
        val cursor = try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
        } catch (_: Exception) {
            return null
        }
        return cursor?.use { if (it.moveToFirst() && !it.isNull(0)) it.getString(0) else null }
    }

    /** 逐级确保目录存在（根目录不存在则报错） */
    private fun ensureDirectory(resolver: android.content.ContentResolver, target: Target) {
        val uri = documentUri(target)
        val mime = queryMime(uri, resolver)
        if (mime != null) {
            if (mime != Document.MIME_TYPE_DIR) {
                throw IllegalStateException("同名文件已存在")
            }
            return
        }
        if (!target.tree || target.children.isEmpty()) {
            throw FileNotFoundException("存储位置不可用")
        }
        ensureDirectory(resolver, Target(target.uri, true, target.children.dropLast(1)))
        val (parentUri, name) = parentOf(target)
        DocumentsContract.createDocument(resolver, parentUri, Document.MIME_TYPE_DIR, name)
            ?: throw IllegalStateException("创建文件夹失败")
    }

    private fun deleteDocument(
        resolver: android.content.ContentResolver,
        treeUri: Uri,
        docUri: Uri,
        id: String,
        mime: String,
    ) {
        if (mime == Document.MIME_TYPE_DIR) {
            val childIds = mutableListOf<String>()
            val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, id)
            resolver.query(childrenUri, arrayOf(Document.COLUMN_DOCUMENT_ID), null, null, null)?.use { cursor ->
                while (cursor.moveToNext()) {
                    if (!cursor.isNull(0)) {
                        childIds.add(cursor.getString(0))
                    }
                }
            }
            for (childId in childIds) {
                val childUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, childId)
                val childMime = queryMime(childUri, resolver) ?: continue
                deleteDocument(resolver, treeUri, childUri, childId, childMime)
            }
        }
        if (!DocumentsContract.deleteDocument(resolver, docUri)) {
            throw IllegalStateException("无法删除目标")
        }
    }

    // ---------------------------- 文件操作 ----------------------------

    @JvmStatic
    fun readDir(context: Context, path: String): String = guarded("读取文件夹失败") {
        val target = parsePath(path)
        if (!target.tree) {
            throw IllegalArgumentException("不是文件夹")
        }
        val resolver = context.contentResolver
        val projection = arrayOf(
            Document.COLUMN_DOCUMENT_ID,
            Document.COLUMN_DISPLAY_NAME,
            Document.COLUMN_MIME_TYPE,
            Document.COLUMN_SIZE,
            Document.COLUMN_LAST_MODIFIED,
        )
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(target.uri, docId(target.uri, target.children))
        val cursor = resolver.query(childrenUri, projection, null, null, null)
            ?: throw FileNotFoundException("目录不存在")
        val entries = mutableListOf<JSONObject>()
        cursor.use {
            val nameIndex = it.getColumnIndex(Document.COLUMN_DISPLAY_NAME)
            val mimeIndex = it.getColumnIndex(Document.COLUMN_MIME_TYPE)
            val sizeIndex = it.getColumnIndex(Document.COLUMN_SIZE)
            val modifiedIndex = it.getColumnIndex(Document.COLUMN_LAST_MODIFIED)
            while (it.moveToNext()) {
                val name = if (nameIndex >= 0 && !it.isNull(nameIndex)) it.getString(nameIndex) else continue
                val isDir = mimeIndex >= 0 && !it.isNull(mimeIndex) && it.getString(mimeIndex) == Document.MIME_TYPE_DIR
                val size = if (!isDir && sizeIndex >= 0 && !it.isNull(sizeIndex)) it.getLong(sizeIndex) else 0L
                val modified = if (modifiedIndex >= 0 && !it.isNull(modifiedIndex)) it.getLong(modifiedIndex) else null
                val entry = JSONObject()
                entry.put("name", name)
                entry.put("path", childPath(path, name))
                entry.put("isDir", isDir)
                entry.put("size", size)
                entry.put("modified", modified ?: JSONObject.NULL)
                entries.add(entry)
            }
        }
        entries.sortWith(
            compareBy<JSONObject> { if (it.getBoolean("isDir")) 0 else 1 }
                .thenBy { it.getString("name").lowercase() },
        )
        JSONArray(entries).toString()
    }

    @JvmStatic
    fun stat(context: Context, path: String): String = guarded("读取文件信息失败") {
        val target = parsePath(path)
        val resolver = context.contentResolver
        val uri = documentUri(target)
        val cursor = try {
            resolver.query(
                uri,
                arrayOf(Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED),
                null,
                null,
                null,
            )
        } catch (_: FileNotFoundException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        }
        val result = cursor?.use {
            if (!it.moveToFirst()) {
                null
            } else {
                val isDir = it.getString(0) == Document.MIME_TYPE_DIR
                val size = if (!isDir && !it.isNull(1)) it.getLong(1) else 0L
                val modified = if (!it.isNull(2)) it.getLong(2) else null
                val info = JSONObject()
                info.put("isDir", isDir)
                info.put("size", size)
                info.put("modified", modified ?: JSONObject.NULL)
                info.toString()
            }
        }
        result ?: "null"
    }

    @JvmStatic
    fun readBytes(context: Context, path: String): ByteArray = guarded("读取文件失败") {
        val target = parsePath(path)
        val uri = documentUri(target)
        context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
            ?: throw FileNotFoundException("文件不存在")
    }

    @JvmStatic
    fun writeBytes(context: Context, path: String, data: ByteArray) {
        guarded("写入文件失败") {
            val target = parsePath(path)
            val resolver = context.contentResolver
            if (!target.tree) {
                resolver.openOutputStream(target.uri, "wt")?.use { it.write(data) }
                    ?: throw FileNotFoundException("目标文件不可写")
                return@guarded
            }
            val uri = documentUri(target)
            if (queryMime(uri, resolver) != null) {
                resolver.openOutputStream(uri, "wt")?.use { it.write(data) }
                    ?: throw FileNotFoundException("目标文件不可写")
                return@guarded
            }
            if (target.children.isEmpty()) {
                throw IllegalArgumentException("该位置不支持新建文件")
            }
            ensureDirectory(resolver, Target(target.uri, true, target.children.dropLast(1)))
            val (parentUri, name) = parentOf(target)
            val created = DocumentsContract.createDocument(resolver, parentUri, mimeTypeForName(name), name)
                ?: throw IllegalStateException("无法创建文件")
            resolver.openOutputStream(created, "wt")?.use { it.write(data) }
                ?: throw FileNotFoundException("目标文件不可写")
        }
    }

    @JvmStatic
    fun createDirectory(context: Context, path: String) {
        guarded("创建文件夹失败") {
            val target = parsePath(path)
            if (!target.tree) {
                throw IllegalArgumentException("该位置不支持新建文件夹")
            }
            ensureDirectory(context.contentResolver, target)
        }
    }

    @JvmStatic
    fun remove(context: Context, path: String) {
        guarded("删除失败") {
            val target = parsePath(path)
            val resolver = context.contentResolver
            if (target.tree && target.children.isEmpty()) {
                throw IllegalArgumentException("不能删除存储位置根目录")
            }
            val uri = documentUri(target)
            val mime = queryMime(uri, resolver) ?: throw FileNotFoundException("找不到目标")
            if (target.tree) {
                deleteDocument(resolver, target.uri, uri, docId(target.uri, target.children), mime)
            } else if (!DocumentsContract.deleteDocument(resolver, uri)) {
                throw IllegalStateException("无法删除目标")
            }
        }
    }

    // ---------------------------- 选择器 ----------------------------

    private fun beginPicker() {
        pickerFinished = false
        pickerPath = null
        pickerError = null
    }

    private fun finishPicker(path: String?, error: String?) {
        pickerPath = path
        pickerError = error
        pickerFinished = true
    }

    @JvmStatic
    fun startPickDirectory(activity: Activity) {
        beginPicker()
        try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or
                        Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                        Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION,
                )
            }
            activity.startActivityForResult(intent, REQUEST_PICK_DIRECTORY)
        } catch (error: Exception) {
            finishPicker(null, error.message ?: "无法打开文件夹选择器")
        }
    }

    @JvmStatic
    fun startCreateDocument(activity: Activity, defaultName: String) {
        beginPicker()
        try {
            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = mimeTypeForName(defaultName)
                putExtra(Intent.EXTRA_TITLE, defaultName)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            }
            activity.startActivityForResult(intent, REQUEST_CREATE_DOCUMENT)
        } catch (error: Exception) {
            finishPicker(null, error.message ?: "无法打开另存为窗口")
        }
    }

    @JvmStatic
    fun pollPickResult(): String {
        if (!pickerFinished) {
            return PPENDING
        }
        pickerError?.let {
            pickerError = null
            throw IllegalStateException(it)
        }
        return pickerPath ?: ""
    }

    /** 由 MainActivity.onActivityResult 转发；仅处理本桥接发起的请求 */
    fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?): Boolean {
        if (requestCode != REQUEST_PICK_DIRECTORY && requestCode != REQUEST_CREATE_DOCUMENT) {
            return false
        }
        try {
            val uri = if (resultCode == Activity.RESULT_OK) data?.data else null
            if (uri == null) {
                finishPicker("", null)
                return true
            }
            val resolver = activity.contentResolver
            val flags = (data?.flags ?: 0) and
                (Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
            if (flags != 0) {
                try {
                    resolver.takePersistableUriPermission(uri, flags)
                } catch (_: SecurityException) {
                    // 部分提供方不允许持久化授权，当前会话内仍可读写
                }
            }
            if (requestCode == REQUEST_PICK_DIRECTORY) {
                val treeDocUri = DocumentsContract.buildDocumentUriUsingTree(
                    uri,
                    DocumentsContract.getTreeDocumentId(uri),
                )
                val name = queryDisplayName(activity, treeDocUri) ?: ROOT_FALLBACK_NAME
                finishPicker(rootPath(uri, name), null)
            } else {
                val name = queryDisplayName(activity, uri)
                    ?: (uri.lastPathSegment?.substringAfterLast('/') ?: "文件")
                finishPicker(documentPath(uri, name), null)
            }
        } catch (error: Exception) {
            finishPicker(null, error.message ?: "选择位置失败")
        }
        return true
    }
}

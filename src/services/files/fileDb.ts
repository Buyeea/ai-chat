import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { DirectoryHandle } from './types.js'

/** 文件页的本地配置单独存库，避免与对话数据的事务和版本升级耦合 */
const DB_NAME = 'chat-demo-files'
const DB_VERSION = 1
const ROOT_KEY = 'root'

/** locations 表只记录用户授权的根目录句柄；id 固定为 root，后续扩展位置时可追加记录 */
type StoredLocation = {
  id: string
  handle: DirectoryHandle
}

interface FilesDB extends DBSchema {
  locations: { key: string; value: StoredLocation }
}

let dbPromise: Promise<IDBPDatabase<FilesDB>> | null = null

const getDB = () =>
  (dbPromise ??= openDB<FilesDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('locations')) {
        db.createObjectStore('locations', { keyPath: 'id' })
      }
    },
  }).catch((error: unknown) => {
    // 打开失败时允许后续重试，避免一直复用已拒绝的 Promise。
    dbPromise = null
    throw error
  }))

/** 读取上次保存的根目录句柄；读取失败或没有记录时返回 null */
export const loadRootDirectory = async (): Promise<DirectoryHandle | null> => {
  try {
    const record = await (await getDB()).get('locations', ROOT_KEY)
    return record?.handle ?? null
  } catch {
    return null
  }
}

/** 保存用户选择的根目录句柄，下次打开时据此恢复存储位置 */
export const saveRootDirectory = async (handle: DirectoryHandle): Promise<void> => {
  const db = await getDB()
  await db.put('locations', { id: ROOT_KEY, handle })
}

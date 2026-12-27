import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb'
import { LEGACY_FILE_DB, isLegacyFilesMigrated, markLegacyFilesMigrated } from '../legacyData.js'
import type { DirectoryHandle } from './types.js'

/** 文件页的本地配置单独存库，避免与话题数据的事务和版本升级耦合 */
const DB_NAME = 'topic-demo-files'
const DB_VERSION = 3
const ROOT_KEY = 'root'

/** 存储位置类型：disk 为本地文件夹，opfs 为浏览器内置存储（兼容模式） */
export type LocationMode = 'disk' | 'opfs'

/** 存储位置的基础信息：与目录句柄分开保存，句柄无法持久化时仍能恢复位置展示 */
export type LocationMeta = {
  locationId: string
  mode: LocationMode
  /** 本地文件夹名称；浏览器内置存储为空字符串 */
  name: string
}

/** locations 表只记录用户授权的根目录句柄；id 固定为 root，后续扩展位置时可追加记录 */
type StoredLocation = {
  id: string
  handle: DirectoryHandle
  /** 位置唯一标识，用于关联目录元信息；旧记录在读取时补齐 */
  locationId: string
  /** 位置类型；旧记录缺少该字段时按本地文件夹处理 */
  mode?: LocationMode
}

/** locationMeta 表记录存储位置的基础信息，独立于句柄保存 */
type StoredLocationMeta = LocationMeta & { id: string }

/** dirMeta 表记录每个文件夹的最近修改时间（本产品维护，文件系统 API 不提供） */
type StoredDirMeta = {
  key: string
  modifiedAt: number
}

interface FilesDB extends DBSchema {
  locations: { key: string; value: StoredLocation }
  locationMeta: { key: string; value: StoredLocationMeta }
  dirMeta: { key: string; value: StoredDirMeta }
}

let dbPromise: Promise<IDBPDatabase<FilesDB>> | null = null

const openFilesDB = () =>
  openDB<FilesDB>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('locations')) {
        db.createObjectStore('locations', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('locationMeta')) {
        db.createObjectStore('locationMeta', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('dirMeta')) {
        db.createObjectStore('dirMeta', { keyPath: 'key' })
      }
    },
  })

/** 把旧库的存储位置、位置信息与目录修改时间复制到新库，成功后删除旧库；只执行一次。 */
const migrateLegacyFiles = async (db: IDBPDatabase<FilesDB>): Promise<void> => {
  if (isLegacyFilesMigrated()) {
    return
  }
  const legacy = await openDB<FilesDB>(LEGACY_FILE_DB)
  try {
    if (legacy.objectStoreNames.contains('locations')) {
      const hasLocations = (await db.count('locations')) > 0
      if (!hasLocations) {
        const has = (store: 'locationMeta' | 'dirMeta') => legacy.objectStoreNames.contains(store)
        const locations = await legacy.getAll('locations')
        const locationMeta = has('locationMeta') ? await legacy.getAll('locationMeta') : []
        const dirMeta = has('dirMeta') ? await legacy.getAll('dirMeta') : []
        const tx = db.transaction(['locations', 'locationMeta', 'dirMeta'], 'readwrite')
        for (const item of locations) {
          await tx.objectStore('locations').put(item)
        }
        for (const item of locationMeta) {
          await tx.objectStore('locationMeta').put(item)
        }
        for (const item of dirMeta) {
          await tx.objectStore('dirMeta').put(item)
        }
        await tx.done
      }
    }
  } finally {
    legacy.close()
  }
  markLegacyFilesMigrated()
  // 旧库删除受其他标签页阻塞时不等待，已写入标记避免下次重复覆盖。
  void deleteDB(LEGACY_FILE_DB).catch(() => {})
}

const getDB = () =>
  (dbPromise ??= (async () => {
    const db = await openFilesDB()
    try {
      await migrateLegacyFiles(db)
    } catch (error) {
      // 迁移失败保留旧库，下次启动重试；不阻塞文件页使用新库。
      // eslint-disable-next-line no-console
      console.error('[storage] migrate legacy files failed', error)
    }
    return db
  })().catch((error: unknown) => {
    // 打开失败时允许后续重试，避免一直复用已拒绝的 Promise。
    dbPromise = null
    throw error
  }))

export const createLocationId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

/** 目录元信息主键：位置 ID + 相对根目录的路径（文件名不含 /，可直接拼接） */
export const dirMetaKey = (locationId: string, path: string[]) => `${locationId}|${path.join('/')}`

/** 读取上次保存的根目录及其位置 ID；旧记录缺少位置 ID 时补齐并保存 */
export const loadRootLocation = async (): Promise<{
  handle: DirectoryHandle
  locationId: string
  mode: LocationMode
} | null> => {
  try {
    const db = await getDB()
    const record = await db.get('locations', ROOT_KEY)
    if (!record) {
      return null
    }
    const mode: LocationMode = record.mode === 'opfs' ? 'opfs' : 'disk'
    if (record.locationId) {
      return { handle: record.handle, locationId: record.locationId, mode }
    }
    const locationId = createLocationId()
    await db.put('locations', { ...record, locationId, mode })
    return { handle: record.handle, locationId, mode }
  } catch {
    return null
  }
}

/** 保存用户选择的根目录句柄与位置 ID，下次打开时据此恢复存储位置 */
export const saveRootLocation = async (
  handle: DirectoryHandle,
  locationId: string,
  mode: LocationMode
): Promise<void> => {
  const db = await getDB()
  await db.put('locations', { id: ROOT_KEY, handle, locationId, mode })
}

/** 保存存储位置基础信息：句柄无法写入 IndexedDB 时仍可保留已选位置 */
export const saveRootLocationMeta = async (meta: LocationMeta): Promise<void> => {
  const db = await getDB()
  await db.put('locationMeta', { id: ROOT_KEY, ...meta })
}

/** 读取存储位置基础信息；旧版本没有该记录时返回 null */
export const loadRootLocationMeta = async (): Promise<LocationMeta | null> => {
  try {
    const db = await getDB()
    const record = await db.get('locationMeta', ROOT_KEY)
    if (!record) {
      return null
    }
    return {
      locationId: record.locationId,
      mode: record.mode === 'opfs' ? 'opfs' : 'disk',
      name: record.name,
    }
  } catch {
    return null
  }
}

/** 清除保存的目录句柄，保留存储位置基础信息 */
export const clearRootHandle = async (): Promise<void> => {
  try {
    const db = await getDB()
    await db.delete('locations', ROOT_KEY)
  } catch {
    // 清理失败不影响当前浏览
  }
}

/** 读取某个存储位置的全部目录元信息，返回 dirMetaKey → modifiedAt */
export const loadDirMeta = async (locationId: string): Promise<Map<string, number>> => {
  const map = new Map<string, number>()
  try {
    const records = await (await getDB()).getAll('dirMeta')
    const prefix = `${locationId}|`
    for (const record of records) {
      if (record.key.startsWith(prefix)) {
        map.set(record.key, record.modifiedAt)
      }
    }
  } catch {
    // 读取失败时按无记录处理，不阻塞目录浏览
  }
  return map
}

/** 批量保存目录元信息 */
export const saveDirMeta = async (
  records: { key: string; modifiedAt: number }[]
): Promise<void> => {
  if (records.length === 0) {
    return
  }
  try {
    const db = await getDB()
    const tx = db.transaction('dirMeta', 'readwrite')
    for (const record of records) {
      void tx.store.put(record)
    }
    await tx.done
  } catch {
    // 元信息写入失败只影响下次展示，不影响文件操作本身
  }
}

/** 批量删除目录元信息（移动、删除或重命名目录后清理旧路径记录） */
export const deleteDirMeta = async (keys: string[]): Promise<void> => {
  if (keys.length === 0) {
    return
  }
  try {
    const db = await getDB()
    const tx = db.transaction('dirMeta', 'readwrite')
    for (const key of keys) {
      void tx.store.delete(key)
    }
    await tx.done
  } catch {
    // 清理失败不影响当前操作
  }
}

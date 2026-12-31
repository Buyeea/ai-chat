import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb'
import { LEGACY_FILE_DB, isLegacyFilesMigrated, markLegacyFilesMigrated } from '../legacyData.js'
import { scopeStorageKey, type FilesScope } from './scope.js'
import {
  createLocationId,
  dirMetaKey,
  type LocalLocationRecord,
  type LocationMeta,
  type LocationMode,
} from './fileDbTypes.js'
import type { DirectoryHandle } from './types.js'

export { createLocationId, dirMetaKey }
export type { LocalLocationRecord, LocationMeta, LocationMode }

/** 文件页的本地配置单独存库，避免与话题数据的事务和版本升级耦合；工作区使用独立数据库 */
const DB_NAME = scopeStorageKey('topic-demo-files', 'knowledge')
const DB_VERSION = 3

/** locations 表记录用户授权的根目录句柄；id 为本地位置记录键，旧版单记录为 root */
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

const dbPromises = new Map<string, Promise<IDBPDatabase<FilesDB>>>()

const openFilesDB = (scope: FilesScope) =>
  openDB<FilesDB>(scopeStorageKey(DB_NAME, scope), DB_VERSION, {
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

const getDB = (scope: FilesScope) => {
  const name = scopeStorageKey(DB_NAME, scope)
  let promise = dbPromises.get(name)
  if (!promise) {
    promise = (async () => {
      const db = await openFilesDB(scope)
      if (scope === 'knowledge') {
        try {
          await migrateLegacyFiles(db)
        } catch (error) {
          // 迁移失败保留旧库，下次启动重试；不阻塞文件页使用新库。
          // eslint-disable-next-line no-console
          console.error('[storage] migrate legacy files failed', error)
        }
      }
      return db
    })().catch((error: unknown) => {
      // 打开失败时允许后续重试，避免一直复用已拒绝的 Promise。
      dbPromises.delete(name)
      throw error
    })
    dbPromises.set(name, promise)
  }
  return promise
}

/** 读取全部设备本地位置；旧版只有句柄或缺少位置 ID 的记录在读取时补齐 */
export const loadLocalLocations = async (scope: FilesScope): Promise<LocalLocationRecord[]> => {
  try {
    const db = await getDB(scope)
    const [metas, handles] = await Promise.all([db.getAll('locationMeta'), db.getAll('locations')])
    const handleMap = new Map(handles.map((item) => [item.id, item]))
    const seen = new Set<string>()
    const records: LocalLocationRecord[] = []
    for (const meta of metas) {
      if (seen.has(meta.id)) {
        continue
      }
      seen.add(meta.id)
      const mode: LocationMode = meta.mode === 'opfs' ? 'opfs' : 'disk'
      let locationId = meta.locationId
      if (!locationId) {
        locationId = createLocationId()
        void db.put('locationMeta', { ...meta, locationId, mode }).catch(() => {})
      }
      const storedHandle = handleMap.get(meta.id)
      records.push({
        key: meta.id,
        locationId,
        mode,
        name: meta.name,
        // 句柄的位置 ID 与基础信息不一致时丢弃旧句柄，避免恢复到其他位置
        handle:
          storedHandle && (!storedHandle.locationId || storedHandle.locationId === locationId)
            ? storedHandle.handle
            : null,
      })
    }
    // 兼容只有句柄、缺少基础信息的旧记录：补齐位置信息后一并返回
    for (const stored of handles) {
      if (seen.has(stored.id)) {
        continue
      }
      seen.add(stored.id)
      const mode: LocationMode = stored.mode === 'opfs' ? 'opfs' : 'disk'
      const locationId = stored.locationId || createLocationId()
      const name = mode === 'opfs' ? '' : stored.handle.name
      void db.put('locationMeta', { id: stored.id, locationId, mode, name }).catch(() => {})
      records.push({ key: stored.id, locationId, mode, name, handle: stored.handle })
    }
    return records
  } catch {
    return []
  }
}

/** 新增或更新设备本地位置：同时保存基础信息与目录句柄 */
export const saveLocalLocation = async (
  record: LocalLocationRecord,
  scope: FilesScope
): Promise<void> => {
  const db = await getDB(scope)
  const meta: StoredLocationMeta = {
    id: record.key,
    locationId: record.locationId,
    mode: record.mode,
    name: record.name,
  }
  try {
    const tx = db.transaction(['locations', 'locationMeta'], 'readwrite')
    void tx.objectStore('locationMeta').put(meta)
    if (record.handle) {
      void tx.objectStore('locations').put({
        id: record.key,
        handle: record.handle,
        locationId: record.locationId,
        mode: record.mode,
      })
    } else {
      void tx.objectStore('locations').delete(record.key)
    }
    await tx.done
  } catch (error) {
    // 句柄无法序列化时仍保存基础信息，避免整个位置记录丢失
    try {
      await db.put('locationMeta', meta)
      await db.delete('locations', record.key)
    } catch {
      throw error
    }
  }
}

/** 删除设备本地位置记录、基础信息以及关联的目录修改时间 */
export const deleteLocalLocation = async (
  { key, locationId }: Pick<LocalLocationRecord, 'key' | 'locationId'>,
  scope: FilesScope
): Promise<void> => {
  try {
    const db = await getDB(scope)
    const tx = db.transaction(['locations', 'locationMeta'], 'readwrite')
    void tx.objectStore('locations').delete(key)
    void tx.objectStore('locationMeta').delete(key)
    await tx.done
    const prefix = `${locationId}|`
    const keys = (await db.getAllKeys('dirMeta')).filter((dirKey) => dirKey.startsWith(prefix))
    if (keys.length > 0) {
      const dirTx = db.transaction('dirMeta', 'readwrite')
      for (const dirKey of keys) {
        void dirTx.store.delete(dirKey)
      }
      await dirTx.done
    }
  } catch {
    // 清理失败不影响移除该位置本身
  }
}

/** 读取某个存储位置的全部目录元信息，返回 dirMetaKey → modifiedAt */
export const loadDirMeta = async (
  locationId: string,
  scope: FilesScope
): Promise<Map<string, number>> => {
  const map = new Map<string, number>()
  try {
    const records = await (await getDB(scope)).getAll('dirMeta')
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
  records: { key: string; modifiedAt: number }[],
  scope: FilesScope
): Promise<void> => {
  if (records.length === 0) {
    return
  }
  try {
    const db = await getDB(scope)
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
export const deleteDirMeta = async (keys: string[], scope: FilesScope): Promise<void> => {
  if (keys.length === 0) {
    return
  }
  try {
    const db = await getDB(scope)
    const tx = db.transaction('dirMeta', 'readwrite')
    for (const key of keys) {
      void tx.store.delete(key)
    }
    await tx.done
  } catch {
    // 清理失败不影响当前操作
  }
}

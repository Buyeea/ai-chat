import { deleteDirMeta, dirMetaKey, saveDirMeta } from './fileDb.js'

/**
 * 当前存储位置的目录修改时间缓存：
 * 键为 locationId + 相对路径；本产品只记录看到的目录，不伪造历史时间。
 * 远程存储使用内存会话（不落库），切回设备本地时从快照恢复。
 */
let locationId = ''
let dirMeta = new Map<string, number>()
let persist = true

export type DirMetaSnapshot = {
  locationId: string
  dirMeta: Map<string, number>
  persist: boolean
}

/** 切换当前存储位置的目录元信息会话 */
export const setDirMetaSession = (id: string, meta: Map<string, number>, shouldPersist = true) => {
  locationId = id
  dirMeta = meta
  persist = shouldPersist
}

/** 保存当前会话引用，供切换到远程存储前快照并在切回时恢复 */
export const snapshotDirMeta = (): DirMetaSnapshot => ({
  locationId,
  dirMeta: new Map(dirMeta),
  persist,
})

/** 清空模块里的目录元信息会话 */
export const clearDirMeta = () => setDirMetaSession('', new Map())

/** 首次记录当前目录的修改时间：本产品只记录看到的目录，不伪造历史时间 */
export const ensureDirMeta = (path: string[]) => {
  if (!locationId) {
    return
  }
  const key = dirMetaKey(locationId, path)
  if (dirMeta.has(key)) {
    return
  }
  const now = Date.now()
  dirMeta.set(key, now)
  if (persist) {
    void saveDirMeta([{ key, modifiedAt: now }])
  }
}

/** 读取目录记录的修改时间；首次读取时记录当前时间 */
export const readDirModifiedAt = (path: string[]): number | undefined => {
  if (!locationId) {
    return undefined
  }
  const key = dirMetaKey(locationId, path)
  let modifiedAt = dirMeta.get(key)
  if (modifiedAt === undefined) {
    modifiedAt = Date.now()
    dirMeta.set(key, modifiedAt)
    if (persist) {
      void saveDirMeta([{ key, modifiedAt }])
    }
  }
  return modifiedAt
}

/** 本产品对目录内容做了增删改后，更新该目录记录的修改时间 */
export const touchDirMeta = (path: string[]) => {
  if (!locationId) {
    return
  }
  const key = dirMetaKey(locationId, path)
  const now = Date.now()
  dirMeta.set(key, now)
  if (persist) {
    void saveDirMeta([{ key, modifiedAt: now }])
  }
}

/** 目录整体移动或重命名后，把该目录及其子目录的元信息键迁移到新路径 */
export const migrateDirMeta = (oldPath: string[], newPath: string[]) => {
  if (!locationId) {
    return
  }
  const oldPrefix = dirMetaKey(locationId, oldPath)
  const newPrefix = dirMetaKey(locationId, newPath)
  const writes: { key: string; modifiedAt: number }[] = []
  const deletes: string[] = []
  for (const [key, value] of [...dirMeta]) {
    if (key === oldPrefix || key.startsWith(`${oldPrefix}/`)) {
      const nextKey = `${newPrefix}${key.slice(oldPrefix.length)}`
      dirMeta.delete(key)
      dirMeta.set(nextKey, value)
      deletes.push(key)
      writes.push({ key: nextKey, modifiedAt: value })
    }
  }
  if (persist) {
    void saveDirMeta(writes)
    void deleteDirMeta(deletes)
  }
}

/** 删除目录后清理该目录及其子目录的元信息记录 */
export const removeDirMeta = (path: string[]) => {
  if (!locationId) {
    return
  }
  const prefix = dirMetaKey(locationId, path)
  const deletes: string[] = []
  for (const key of [...dirMeta.keys()]) {
    if (key === prefix || key.startsWith(`${prefix}/`)) {
      dirMeta.delete(key)
      deletes.push(key)
    }
  }
  if (persist) {
    void deleteDirMeta(deletes)
  }
}

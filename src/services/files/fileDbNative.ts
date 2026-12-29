import { invoke } from '@tauri-apps/api/core'
import { createNativeDirectoryHandle, type NativeStat } from '../../platform/nativeFs.js'
import {
  createLocationId,
  dirMetaKey,
  type LocationMeta,
  type LocationMode,
} from './fileDbTypes.js'
import type { DirectoryHandle } from './types.js'

export { createLocationId, dirMetaKey }
export type { LocationMeta, LocationMode }

/** 原生端文件页配置存储：存储位置路径、位置信息与目录修改时间存 SQLite */

type StoredLocationRow = {
  id: string
  path: string
  locationId: string
  mode: string
}

type StoredMetaRow = {
  locationId: string
  mode: string
  name: string
}

const ROOT_KEY = 'root'

/** 读取上次保存的根目录；路径已不存在时返回 null，等待用户重新选择 */
export const loadRootLocation = async (): Promise<{
  handle: DirectoryHandle
  locationId: string
  mode: LocationMode
} | null> => {
  try {
    const record = await invoke<StoredLocationRow | null>('file_location_load', { id: ROOT_KEY })
    if (!record?.path) {
      return null
    }
    const stat = await invoke<NativeStat | null>('fs_stat', { path: record.path })
    if (!stat?.isDir) {
      return null
    }
    const mode: LocationMode = record.mode === 'opfs' ? 'opfs' : 'disk'
    let locationId = record.locationId
    if (!locationId) {
      locationId = createLocationId()
      await invoke('file_location_save', {
        id: ROOT_KEY,
        path: record.path,
        locationId,
        mode,
      }).catch(() => {})
    }
    return { handle: createNativeDirectoryHandle(record.path), locationId, mode }
  } catch {
    return null
  }
}

export const saveRootLocation = async (
  handle: DirectoryHandle,
  locationId: string,
  mode: LocationMode
): Promise<void> => {
  if (!handle.nativePath) {
    return
  }
  await invoke('file_location_save', {
    id: ROOT_KEY,
    path: handle.nativePath,
    locationId,
    mode,
  })
}

export const saveRootLocationMeta = async (meta: LocationMeta): Promise<void> => {
  await invoke('file_location_meta_save', {
    id: ROOT_KEY,
    locationId: meta.locationId,
    mode: meta.mode,
    name: meta.name,
  })
}

export const loadRootLocationMeta = async (): Promise<LocationMeta | null> => {
  try {
    const record = await invoke<StoredMetaRow | null>('file_location_meta_load', { id: ROOT_KEY })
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

export const clearRootHandle = async (): Promise<void> => {
  try {
    await invoke('file_location_delete', { id: ROOT_KEY })
  } catch {
    // 清理失败不影响当前浏览
  }
}

export const loadDirMeta = async (locationId: string): Promise<Map<string, number>> => {
  const map = new Map<string, number>()
  try {
    const records = await invoke<{ key: string; modifiedAt: number }[]>('dir_meta_load', {
      locationId,
    })
    for (const record of records) {
      map.set(record.key, record.modifiedAt)
    }
  } catch {
    // 读取失败时按无记录处理，不阻塞目录浏览
  }
  return map
}

export const saveDirMeta = async (
  records: { key: string; modifiedAt: number }[]
): Promise<void> => {
  if (records.length === 0) {
    return
  }
  try {
    await invoke('dir_meta_save', { records })
  } catch {
    // 元信息写入失败只影响下次展示，不影响文件操作本身
  }
}

export const deleteDirMeta = async (keys: string[]): Promise<void> => {
  if (keys.length === 0) {
    return
  }
  try {
    await invoke('dir_meta_delete', { keys })
  } catch {
    // 清理失败不影响当前操作
  }
}

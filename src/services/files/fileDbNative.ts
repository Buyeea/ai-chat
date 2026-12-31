import { invoke } from '@tauri-apps/api/core'
import { kvGet, kvSet } from '../../platform/kv.js'
import { createNativeDirectoryHandle, type NativeStat } from '../../platform/nativeFs.js'
import {
  createLocationId,
  dirMetaKey,
  type LocalLocationRecord,
  type LocationMeta,
  type LocationMode,
} from './fileDbTypes.js'
import type { DirectoryHandle } from './types.js'
import { scopeStorageKey, type FilesScope } from './scope.js'

export { createLocationId, dirMetaKey }
export type { LocalLocationRecord, LocationMeta, LocationMode }

/**
 * 原生端文件页配置存储：
 * 本地位置列表（含路径）存 SQLite settings；目录句柄按路径重建，目录修改时间存 dir_meta。
 * 旧版本的单位置记录（root）首次加载时迁移进列表。工作区使用独立的位置列表键。
 */

const LIST_KEY = 'topic-demo:files-local-locations'
const LEGACY_ROOT_KEY = 'root'

type StoredNativeLocation = {
  key: string
  locationId: string
  mode: LocationMode
  name: string
  path: string
}

type LegacyLocationRow = {
  id: string
  path: string
  locationId: string
  mode: string
}

type LegacyMetaRow = {
  locationId: string
  mode: string
  name: string
}

const listKey = (scope: FilesScope) => scopeStorageKey(LIST_KEY, scope)

const readList = (scope: FilesScope): StoredNativeLocation[] => {
  try {
    const raw = kvGet(listKey(scope))
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.flatMap((item): StoredNativeLocation[] => {
      if (typeof item !== 'object' || item === null) {
        return []
      }
      const record = item as Record<string, unknown>
      const key = typeof record.key === 'string' ? record.key : ''
      const locationId = typeof record.locationId === 'string' ? record.locationId : ''
      if (!key || !locationId) {
        return []
      }
      return [
        {
          key,
          locationId,
          mode: record.mode === 'opfs' ? 'opfs' : 'disk',
          name: typeof record.name === 'string' ? record.name : '',
          path: typeof record.path === 'string' ? record.path : '',
        },
      ]
    })
  } catch {
    return []
  }
}

const writeList = (list: StoredNativeLocation[], scope: FilesScope) =>
  kvSet(listKey(scope), JSON.stringify(list))

/** 旧版本只保存单个根目录：首次加载时读取并迁移为第一条本地位置记录（仅知识库沿用旧数据） */
const migrateLegacyList = async (scope: FilesScope): Promise<StoredNativeLocation[]> => {
  const list: StoredNativeLocation[] = []
  try {
    const record = await invoke<LegacyLocationRow | null>('file_location_load', {
      id: LEGACY_ROOT_KEY,
    })
    if (record?.path) {
      const meta = await invoke<LegacyMetaRow | null>('file_location_meta_load', {
        id: LEGACY_ROOT_KEY,
      }).catch(() => null)
      const mode: LocationMode = (meta?.mode ?? record.mode) === 'opfs' ? 'opfs' : 'disk'
      let locationId = meta?.locationId || record.locationId
      if (!locationId) {
        locationId = createLocationId()
        await invoke('file_location_save', {
          id: LEGACY_ROOT_KEY,
          path: record.path,
          locationId,
          mode,
        }).catch(() => {})
      }
      list.push({
        key: LEGACY_ROOT_KEY,
        locationId,
        mode,
        name: meta?.name ?? '',
        path: record.path,
      })
    }
  } catch {
    // 没有旧记录时按空列表处理
  }
  writeList(list, scope)
  return list
}

const loadStoredList = async (scope: FilesScope): Promise<StoredNativeLocation[]> => {
  const raw = kvGet(listKey(scope))
  if (raw !== null) {
    return readList(scope)
  }
  // 键不存在才需要迁移；迁移后即使为空也会写入 []，避免删除旧记录后被重新迁移
  return scope === 'knowledge' ? migrateLegacyList(scope) : []
}

/** 读取全部设备本地位置；路径已不存在时返回无句柄记录，等待用户删除或重新选择 */
export const loadLocalLocations = async (scope: FilesScope): Promise<LocalLocationRecord[]> => {
  const list = await loadStoredList(scope)
  return Promise.all(
    list.map(async (item): Promise<LocalLocationRecord> => {
      let handle: DirectoryHandle | null = null
      if (item.path) {
        try {
          const stat = await invoke<NativeStat | null>('fs_stat', { path: item.path })
          if (stat?.isDir) {
            handle = createNativeDirectoryHandle(item.path)
          }
        } catch {
          handle = null
        }
      }
      return {
        key: item.key,
        locationId: item.locationId,
        mode: item.mode,
        name: item.name,
        handle,
      }
    })
  )
}

/** 新增或更新设备本地位置：列表写入设置，路径随记录保存在 SQLite 中 */
export const saveLocalLocation = async (
  record: LocalLocationRecord,
  scope: FilesScope
): Promise<void> => {
  const list = await loadStoredList(scope)
  const entry: StoredNativeLocation = {
    key: record.key,
    locationId: record.locationId,
    mode: record.mode,
    name: record.name,
    path: record.handle?.nativePath ?? '',
  }
  const next = list.some((item) => item.key === record.key)
    ? list.map((item) => (item.key === record.key ? entry : item))
    : [...list, entry]
  writeList(next, scope)
}

/** 删除设备本地位置记录，并清理旧版单位置记录与关联目录修改时间 */
export const deleteLocalLocation = async (
  { key, locationId }: Pick<LocalLocationRecord, 'key' | 'locationId'>,
  scope: FilesScope
): Promise<void> => {
  const list = await loadStoredList(scope)
  writeList(
    list.filter((item) => item.key !== key),
    scope
  )
  try {
    await invoke('file_location_delete', { id: key })
  } catch {
    // 旧表记录清理失败不影响列表
  }
  try {
    const rows = await invoke<{ key: string; modifiedAt: number }[]>('dir_meta_load', {
      locationId,
    })
    if (rows.length > 0) {
      await invoke('dir_meta_delete', { keys: rows.map((row) => row.key) })
    }
  } catch {
    // 目录元信息清理失败不影响移除该位置
  }
}

export const loadDirMeta = async (
  locationId: string,
  _scope: FilesScope
): Promise<Map<string, number>> => {
  void _scope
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
  records: { key: string; modifiedAt: number }[],
  _scope: FilesScope
): Promise<void> => {
  void _scope
  if (records.length === 0) {
    return
  }
  try {
    await invoke('dir_meta_save', { records })
  } catch {
    // 元信息写入失败只影响下次展示，不影响文件操作本身
  }
}

export const deleteDirMeta = async (keys: string[], _scope: FilesScope): Promise<void> => {
  void _scope
  if (keys.length === 0) {
    return
  }
  try {
    await invoke('dir_meta_delete', { keys })
  } catch {
    // 清理失败不影响当前操作
  }
}

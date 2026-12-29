import { isTauriRuntime } from '../../platform/runtime.js'
import * as native from './fileDbNative.js'
import type { LocationMeta, LocationMode } from './fileDbTypes.js'
import * as web from './fileDbWeb.js'
import type { DirectoryHandle } from './types.js'

export type { LocationMeta, LocationMode }
export { createLocationId, dirMetaKey } from './fileDbTypes.js'

/** 文件页配置存储门面：Web 端 IndexedDB（fileDbWeb），原生端 SQLite（fileDbNative） */
const impl = isTauriRuntime() ? native : web

export const loadRootLocation = (): Promise<{
  handle: DirectoryHandle
  locationId: string
  mode: LocationMode
} | null> => impl.loadRootLocation()

export const saveRootLocation = (
  handle: DirectoryHandle,
  locationId: string,
  mode: LocationMode
): Promise<void> => impl.saveRootLocation(handle, locationId, mode)

export const saveRootLocationMeta = (meta: LocationMeta): Promise<void> =>
  impl.saveRootLocationMeta(meta)

export const loadRootLocationMeta = (): Promise<LocationMeta | null> => impl.loadRootLocationMeta()

export const clearRootHandle = (): Promise<void> => impl.clearRootHandle()

export const loadDirMeta = (locationId: string): Promise<Map<string, number>> =>
  impl.loadDirMeta(locationId)

export const saveDirMeta = (records: { key: string; modifiedAt: number }[]): Promise<void> =>
  impl.saveDirMeta(records)

export const deleteDirMeta = (keys: string[]): Promise<void> => impl.deleteDirMeta(keys)

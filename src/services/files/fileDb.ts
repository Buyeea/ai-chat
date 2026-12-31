import { isTauriRuntime } from '../../platform/runtime.js'
import * as native from './fileDbNative.js'
import type { LocalLocationRecord } from './fileDbTypes.js'
import * as web from './fileDbWeb.js'

export type { LocalLocationRecord, LocationMeta, LocationMode } from './fileDbTypes.js'
export { createLocationId, dirMetaKey } from './fileDbTypes.js'

/** 文件页配置存储门面：Web 端 IndexedDB（fileDbWeb），原生端 SQLite 设置（fileDbNative） */
const impl = isTauriRuntime() ? native : web

export const loadLocalLocations = (): Promise<LocalLocationRecord[]> => impl.loadLocalLocations()

export const saveLocalLocation = (record: LocalLocationRecord): Promise<void> =>
  impl.saveLocalLocation(record)

export const deleteLocalLocation = (
  record: Pick<LocalLocationRecord, 'key' | 'locationId'>
): Promise<void> => impl.deleteLocalLocation(record)

export const loadDirMeta = (locationId: string): Promise<Map<string, number>> =>
  impl.loadDirMeta(locationId)

export const saveDirMeta = (records: { key: string; modifiedAt: number }[]): Promise<void> =>
  impl.saveDirMeta(records)

export const deleteDirMeta = (keys: string[]): Promise<void> => impl.deleteDirMeta(keys)

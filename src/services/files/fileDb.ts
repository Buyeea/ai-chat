import { isTauriRuntime } from '../../platform/runtime.js'
import * as native from './fileDbNative.js'
import type { LocalLocationRecord } from './fileDbTypes.js'
import * as web from './fileDbWeb.js'
import { getFilesScope, type FilesScope } from './scope.js'

export type { LocalLocationRecord, LocationMeta, LocationMode } from './fileDbTypes.js'
export { createLocationId, dirMetaKey } from './fileDbTypes.js'

/** 文件页配置存储门面：Web 端 IndexedDB（fileDbWeb），原生端 SQLite 设置（fileDbNative） */
const impl = isTauriRuntime() ? native : web

const resolveScope = (scope?: FilesScope): FilesScope => scope ?? getFilesScope()

export const loadLocalLocations = (scope?: FilesScope): Promise<LocalLocationRecord[]> =>
  impl.loadLocalLocations(resolveScope(scope))

export const saveLocalLocation = (record: LocalLocationRecord, scope?: FilesScope): Promise<void> =>
  impl.saveLocalLocation(record, resolveScope(scope))

export const deleteLocalLocation = (
  record: Pick<LocalLocationRecord, 'key' | 'locationId'>,
  scope?: FilesScope
): Promise<void> => impl.deleteLocalLocation(record, resolveScope(scope))

export const loadDirMeta = (locationId: string, scope?: FilesScope): Promise<Map<string, number>> =>
  impl.loadDirMeta(locationId, resolveScope(scope))

export const saveDirMeta = (
  records: { key: string; modifiedAt: number }[],
  scope?: FilesScope
): Promise<void> => impl.saveDirMeta(records, resolveScope(scope))

export const deleteDirMeta = (keys: string[], scope?: FilesScope): Promise<void> =>
  impl.deleteDirMeta(keys, resolveScope(scope))

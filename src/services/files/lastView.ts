import { kvGet, kvSet } from '../../platform/kv.js'
import type { FilesLastView } from '../settings.js'
import { scopeStorageKey, type FilesScope } from './scope.js'

const LAST_VIEW_KEY = 'topic-demo:files-last-view'

/** 读取指定范围上次退出时的目录与打开的文件；字段不合法时按未记录处理 */
export const readFilesLastView = (scope: FilesScope): FilesLastView | null => {
  let raw: string | null
  try {
    raw = kvGet(scopeStorageKey(LAST_VIEW_KEY, scope))
  } catch {
    return null
  }
  if (!raw) {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) {
      return null
    }
    const record = value as Record<string, unknown>
    if (typeof record.locationId !== 'string' || !record.locationId) {
      return null
    }
    if (!Array.isArray(record.path) || record.path.some((item) => typeof item !== 'string')) {
      return null
    }
    if (typeof record.file !== 'string') {
      return null
    }
    return {
      locationId: record.locationId,
      path: record.path as string[],
      file: record.file,
      mobileView: record.mobileView === 'preview' ? 'preview' : 'list',
    }
  } catch {
    return null
  }
}

/** 保存指定范围上次退出时的目录与打开的文件；位置未授权时不记录 */
export const writeFilesLastView = (scope: FilesScope, view: FilesLastView | null) => {
  try {
    kvSet(scopeStorageKey(LAST_VIEW_KEY, scope), view ? JSON.stringify(view) : null)
  } catch {
    // 记录失败只影响下次恢复位置，不影响当前浏览
  }
}

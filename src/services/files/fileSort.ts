import { getFileExt } from '../attachments.js'
import type { FileEntry } from './types.js'

/** 文件列表排序方式 */
export type FileSortKey = 'time' | 'name' | 'size' | 'type'

export const compareByName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

/** 按当前排序方式排列列表项：文件夹始终在前，其余按选择字段排序 */
export const sortEntries = (entries: FileEntry[], sortKey: FileSortKey): FileEntry[] => {
  const sorted = entries.slice()
  sorted.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'directory' ? -1 : 1
    }
    if (sortKey === 'name') {
      return compareByName(a.name, b.name)
    }
    if (sortKey === 'time') {
      return (b.modifiedAt ?? 0) - (a.modifiedAt ?? 0) || compareByName(a.name, b.name)
    }
    if (sortKey === 'size') {
      const aValue = a.kind === 'directory' ? (a.childCount ?? 0) : (a.size ?? 0)
      const bValue = b.kind === 'directory' ? (b.childCount ?? 0) : (b.size ?? 0)
      return bValue - aValue || compareByName(a.name, b.name)
    }
    const aType = a.kind === 'directory' ? '' : getFileExt(a.name)
    const bType = b.kind === 'directory' ? '' : getFileExt(b.name)
    return compareByName(aType, bType) || compareByName(a.name, b.name)
  })
  return sorted
}

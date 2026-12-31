import type { FileEntry } from './types.js'

/** 当前目录与目标路径是否一致（忽略大小写） */
export const samePath = (a: string[], b: string[]) =>
  a.length === b.length &&
  a.every((segment, index) => segment.toLowerCase() === b[index].toLowerCase())

/** 目标路径是否位于某个路径之内（含相同路径） */
const isPathWithin = (path: string[], parent: string[]) =>
  path.length >= parent.length &&
  parent.every((segment, index) => segment.toLowerCase() === path[index].toLowerCase())

/** 校验移动/复制目标：同一目录移动无意义，且不能把文件夹放进自身或其子目录 */
export const isInvalidFileDestination = (
  entries: FileEntry[],
  sourcePath: string[],
  destPath: string[],
  type: 'move' | 'copy'
) => {
  if (type === 'move' && samePath(sourcePath, destPath)) {
    return true
  }
  return entries.some(
    (entry) => entry.kind === 'directory' && isPathWithin(destPath, [...sourcePath, entry.name])
  )
}

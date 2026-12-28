import type { DirectoryHandle, EntryHandle, FileEntry, FileHandle } from './types.js'

/** 文件名非法字符：与 Windows 文件系统限制一致 */
const INVALID_NAME_CHARS = /[\\/:*?"<>|]/

/** 是否包含控制字符（U+0000 - U+001F） */
const hasControlChar = (name: string) => {
  for (let index = 0; index < name.length; index += 1) {
    if (name.charCodeAt(index) < 0x20) {
      return true
    }
  }
  return false
}

/** 校验新建/重命名时的名称：不能为空、不能是 . 或 ..、不能含非法字符、不能以点或空格结尾 */
export const isValidFileName = (name: string): boolean => {
  const trimmed = name.trim()
  if (!trimmed || trimmed === '.' || trimmed === '..') {
    return false
  }
  if (INVALID_NAME_CHARS.test(trimmed) || hasControlChar(trimmed) || /[. ]$/.test(trimmed)) {
    return false
  }
  return true
}

/** 读取目录直接子项名称列表（用于同名冲突判断） */
export const listChildNames = async (directory: DirectoryHandle): Promise<string[]> => {
  const names: string[] = []
  for await (const child of directory.values()) {
    names.push(child.name)
  }
  return names
}

/** 名称是否已存在（忽略大小写，避免 Windows/macOS 下同名覆盖） */
export const hasNameConflict = (names: string[], name: string): boolean => {
  const target = name.toLowerCase()
  return names.some((item) => item.toLowerCase() === target)
}

const splitName = (name: string, kind: FileEntry['kind']) => {
  if (kind === 'directory') {
    return { base: name, ext: '' }
  }
  const dot = name.lastIndexOf('.')
  return dot > 0 ? { base: name.slice(0, dot), ext: name.slice(dot) } : { base: name, ext: '' }
}

/** 在给定名称集合中生成不冲突的名称：同名时追加 (1)、(2)…… */
export const uniqueName = (names: string[], desired: string, kind: FileEntry['kind']): string => {
  if (!hasNameConflict(names, desired)) {
    return desired
  }
  const { base, ext } = splitName(desired, kind)
  let index = 1
  let candidate = `${base} (${index})${ext}`
  while (hasNameConflict(names, candidate)) {
    index += 1
    candidate = `${base} (${index})${ext}`
  }
  return candidate
}

/** 通过已有文件句柄覆盖写回内容；写入完成后 close 才会落盘 */
export const writeFileHandle = async (
  handle: FileHandle,
  data: Blob | BufferSource | string
): Promise<void> => {
  const writable = await handle.createWritable()
  try {
    await writable.write(data)
  } finally {
    await writable.close()
  }
}

/** 写入文件内容：新建或覆盖指定名称的文件 */
export const writeFileToDirectory = async (
  directory: DirectoryHandle,
  name: string,
  data: Blob | BufferSource | string
) => {
  const handle = await directory.getFileHandle(name, { create: true })
  await writeFileHandle(handle, data)
  return handle
}

/** 新建空文件 */
export const createEmptyFile = (directory: DirectoryHandle, name: string) =>
  writeFileToDirectory(directory, name, new Blob([]))

/** 新建文件夹 */
export const createDirectory = (directory: DirectoryHandle, name: string) =>
  directory.getDirectoryHandle(name, { create: true })

/** 删除文件或文件夹（文件夹递归删除） */
export const removeEntry = (directory: DirectoryHandle, entry: FileEntry) =>
  entry.kind === 'directory'
    ? directory.removeEntry(entry.name, { recursive: true })
    : directory.removeEntry(entry.name)

/** 递归复制句柄到目标目录，调用方需保证目标目录中不存在同名项 */
export const copyHandleToDirectory = async (
  source: EntryHandle,
  destination: DirectoryHandle,
  targetName: string
): Promise<void> => {
  if (source.kind === 'file') {
    const file = await source.getFile()
    await writeFileToDirectory(destination, targetName, file)
    return
  }
  const targetDirectory = await destination.getDirectoryHandle(targetName, { create: true })
  for await (const child of source.values()) {
    await copyHandleToDirectory(child, targetDirectory, child.name)
  }
}

/** 按相对路径从根目录逐级进入子目录 */
export const getDirectoryByPath = async (
  root: DirectoryHandle,
  path: string[]
): Promise<DirectoryHandle> => {
  let current = root
  for (const segment of path) {
    current = await current.getDirectoryHandle(segment)
  }
  return current
}

/** 读取目录下的子文件夹（按名称自然排序） */
export const listChildDirectories = async (
  directory: DirectoryHandle
): Promise<DirectoryHandle[]> => {
  const directories: DirectoryHandle[] = []
  for await (const child of directory.values()) {
    if (child.kind === 'directory') {
      directories.push(child)
    }
  }
  return directories.sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  )
}

/** 统计目录直接子项数量 */
export const countDirectoryEntries = async (directory: DirectoryHandle): Promise<number> => {
  let count = 0
  const iterator = directory.values()
  for (;;) {
    const result = await iterator.next()
    if (result.done) {
      return count
    }
    count += 1
  }
}

/** 下载单个文件（仅文件项） */
export const downloadFileEntry = async (entry: FileEntry): Promise<void> => {
  if (entry.kind !== 'file') {
    return
  }
  const file = await entry.handle.getFile()
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = entry.name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

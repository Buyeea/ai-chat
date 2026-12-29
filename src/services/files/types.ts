/**
 * File System Access API 的最小结构类型：不同 TypeScript DOM 库对该草案接口的支持不一致，
 * 这里只声明本功能实际使用的成员，浏览器返回的目录/文件句柄可直接按它使用。
 */
export type FilePermissionMode = 'read' | 'readwrite'

/** 可写文件流：写入完成后必须 close 才会落盘 */
export type FileWritable = {
  write(data: Blob | BufferSource | string): Promise<void>
  close(): Promise<void>
}

export type FileHandle = {
  kind: 'file'
  name: string
  getFile(): Promise<File>
  /** 可选：只读文件元信息，避免原生端为列表排序读取整份文件内容 */
  getMeta?(): Promise<{ size: number; lastModified: number }>
  createWritable(): Promise<FileWritable>
}

export type DirectoryHandle = {
  kind: 'directory'
  name: string
  /** 原生端本机绝对路径；Web 端句柄没有该字段 */
  nativePath?: string
  /** 异步迭代当前目录的直接子项 */
  values(): AsyncIterableIterator<EntryHandle>
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandle>
  removeEntry(name: string, options?: { recursive?: boolean }): Promise<void>
  queryPermission?(descriptor: { mode: FilePermissionMode }): Promise<PermissionState>
  requestPermission?(descriptor: { mode: FilePermissionMode }): Promise<PermissionState>
}

export type EntryHandle = FileHandle | DirectoryHandle

/** 列表项附加信息：文件为真实大小/修改时间，文件夹为子项数量与本产品记录的修改时间 */
export type EntryMeta = {
  size?: number
  modifiedAt?: number
  childCount?: number
}

/** 目录列表中的一项：文件夹或文件 */
export type FileEntry = (
  | { name: string; kind: 'directory'; handle: DirectoryHandle }
  | { name: string; kind: 'file'; handle: FileHandle }
) &
  EntryMeta

/** 浏览器是否支持目录选择与读取 */
type DirectoryPickerWindow = {
  showDirectoryPicker?: (options?: {
    id?: string
    mode?: FilePermissionMode
  }) => Promise<DirectoryHandle>
}

/** 拖放目录的传统 File and Directory Entries API 最小类型（标准 DOM 类型未声明） */
export type LegacyFsEntry = {
  isFile: boolean
  isDirectory: boolean
  name: string
  file?: (success: (file: File) => void, error?: (reason: unknown) => void) => void
  createReader?: () => {
    readEntries: (
      success: (entries: LegacyFsEntry[]) => void,
      error?: (reason: unknown) => void
    ) => void
  }
}

export const getShowDirectoryPicker = (): DirectoryPickerWindow['showDirectoryPicker'] =>
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as DirectoryPickerWindow).showDirectoryPicker

/** 浏览器内置存储（OPFS）入口：无需授权，读写权限始终可用 */
type StorageManagerWithDirectory = {
  getDirectory?: () => Promise<DirectoryHandle>
}

export const getBrowserStorageDirectory = async (): Promise<DirectoryHandle | null> => {
  if (typeof navigator === 'undefined' || !navigator.storage) {
    return null
  }
  const getDirectory = (navigator.storage as unknown as StorageManagerWithDirectory).getDirectory
  if (typeof getDirectory !== 'function') {
    return null
  }
  try {
    return await getDirectory.call(navigator.storage)
  } catch {
    return null
  }
}

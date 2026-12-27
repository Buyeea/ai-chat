/**
 * File System Access API 的最小结构类型：不同 TypeScript DOM 库对该草案接口的支持不一致，
 * 这里只声明本功能实际使用的成员，浏览器返回的目录/文件句柄可直接按它使用。
 */
export type FileHandle = {
  kind: 'file'
  name: string
  getFile(): Promise<File>
}

export type DirectoryHandle = {
  kind: 'directory'
  name: string
  /** 异步迭代当前目录的直接子项 */
  values(): AsyncIterableIterator<EntryHandle>
  queryPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>
  requestPermission?(descriptor: { mode: 'read' }): Promise<PermissionState>
}

export type EntryHandle = FileHandle | DirectoryHandle

/** 目录列表中的一项：文件夹或文件 */
export type FileEntry =
  | { name: string; kind: 'directory'; handle: DirectoryHandle }
  | { name: string; kind: 'file'; handle: FileHandle }

/** 浏览器是否支持目录选择与读取 */
type DirectoryPickerWindow = {
  showDirectoryPicker?: (options?: {
    id?: string
    mode?: 'read' | 'readwrite'
  }) => Promise<DirectoryHandle>
}

export const getShowDirectoryPicker = (): DirectoryPickerWindow['showDirectoryPicker'] =>
  typeof window === 'undefined'
    ? undefined
    : (window as unknown as DirectoryPickerWindow).showDirectoryPicker

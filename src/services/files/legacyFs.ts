import type { DirectoryHandle, FileHandle, LegacyFsEntry } from './types.js'

/** 构造指定名称的错误：与 File System Access API 的错误名保持一致，便于统一提示 */
const createError = (name: string, message: string) => {
  const error = new Error(message)
  error.name = name
  return error
}

/** 分批读取传统目录项的全部直接子项（readEntries 每次最多返回一批） */
const readChildEntries = (entry: LegacyFsEntry): Promise<LegacyFsEntry[]> => {
  if (!entry.createReader) {
    return Promise.resolve([])
  }
  const reader = entry.createReader()
  return new Promise((resolve, reject) => {
    const all: LegacyFsEntry[] = []
    const readBatch = () => {
      reader.readEntries((batch) => {
        if (batch.length === 0) {
          resolve(all)
          return
        }
        all.push(...batch)
        readBatch()
      }, reject)
    }
    readBatch()
  })
}

const wrapFileHandle = (entry: LegacyFsEntry, name: string): FileHandle => ({
  kind: 'file',
  name,
  getFile: () =>
    new Promise<File>((resolve, reject) => {
      if (!entry.file) {
        reject(createError('NotFoundError', 'File is not readable'))
        return
      }
      entry.file(resolve, reject)
    }),
  createWritable: () => Promise.reject(createError('NotAllowedError', 'Read-only folder')),
})

const wrapDirectoryHandle = (entry: LegacyFsEntry, name: string): DirectoryHandle => ({
  kind: 'directory',
  name,
  async *values() {
    const children = await readChildEntries(entry)
    for (const child of children) {
      if (child.isDirectory) {
        yield wrapDirectoryHandle(child, child.name)
      } else if (child.isFile) {
        yield wrapFileHandle(child, child.name)
      }
    }
  },
  async getFileHandle(target: string) {
    const children = await readChildEntries(entry)
    const found = children.find(
      (child) => child.isFile && child.name.toLowerCase() === target.toLowerCase()
    )
    if (!found) {
      throw createError('NotFoundError', 'File not found')
    }
    return wrapFileHandle(found, found.name)
  },
  async getDirectoryHandle(target: string) {
    const children = await readChildEntries(entry)
    const found = children.find(
      (child) => child.isDirectory && child.name.toLowerCase() === target.toLowerCase()
    )
    if (!found) {
      throw createError('NotFoundError', 'Directory not found')
    }
    return wrapDirectoryHandle(found, found.name)
  },
  removeEntry: () => Promise.reject(createError('NotAllowedError', 'Read-only folder')),
  queryPermission: ({ mode }) =>
    Promise.resolve<PermissionState>(mode === 'read' ? 'granted' : 'prompt'),
  requestPermission: ({ mode }) =>
    Promise.resolve<PermissionState>(mode === 'read' ? 'granted' : 'prompt'),
})

/** 把拖放的传统目录项包装为只读目录句柄：FSA 句柄拿不到读权限时仍可浏览与预览 */
export const createReadOnlyDirectoryHandle = (entry: LegacyFsEntry): DirectoryHandle =>
  wrapDirectoryHandle(entry, entry.name)

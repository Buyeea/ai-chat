import { toBytes } from '../../../platform/bytes.js'
import type { DirectoryHandle, EntryHandle, FileHandle, FileWritable } from '../types.js'
import { assertChildName, type RemoteDriver, type RemoteEntry } from './driver.js'

/** 远程文件元信息：列表读取时缓存，写入后失效并在下次读取时重新获取 */
type FileMeta = { size: number; lastModified: number }

/** 远程文件句柄：读取整份内容、写入时合并缓冲后按协议驱动上传 */
class RemoteFileHandle implements FileHandle {
  readonly kind = 'file' as const
  private meta: FileMeta | null

  constructor(
    private readonly driver: RemoteDriver,
    readonly name: string,
    private readonly path: string[],
    meta?: FileMeta
  ) {
    this.meta = meta ?? null
  }

  async getMeta(): Promise<FileMeta> {
    if (!this.meta) {
      const meta = await this.driver.statFile(this.path)
      if (!meta) {
        throw new DOMException('File not found', 'NotFoundError')
      }
      this.meta = meta
    }
    return this.meta
  }

  async getFile(): Promise<File> {
    const data = await this.driver.readFile(this.path)
    this.meta = { size: data.size, lastModified: data.lastModified }
    return new File([data.blob], this.name, { lastModified: data.lastModified })
  }

  async createWritable(): Promise<FileWritable> {
    const chunks: Uint8Array[] = []
    return {
      write: async (data) => {
        chunks.push(await toBytes(data))
      },
      close: async () => {
        const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
        const merged = new Uint8Array(total)
        let offset = 0
        for (const chunk of chunks) {
          merged.set(chunk, offset)
          offset += chunk.length
        }
        await this.driver.writeFile(this.path, new Blob([merged]))
        this.meta = null
      },
    }
  }
}

/** 远程目录句柄：按相对路径延迟访问驱动，提供与 File System Access API 一致的结构 */
class RemoteDirectoryHandle implements DirectoryHandle {
  readonly kind = 'directory' as const

  constructor(
    private readonly driver: RemoteDriver,
    readonly name: string,
    private readonly path: string[]
  ) {}

  private childPath(name: string): string[] {
    assertChildName(name)
    return [...this.path, name]
  }

  async *values(): AsyncIterableIterator<EntryHandle> {
    const entries = await this.driver.list(this.path)
    for (const entry of entries) {
      yield toHandle(this.driver, entry, [...this.path, entry.name])
    }
  }

  async getFileHandle(name: string): Promise<FileHandle> {
    return new RemoteFileHandle(this.driver, name, this.childPath(name))
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandle> {
    const path = this.childPath(name)
    if (options?.create) {
      await this.driver.createDirectory(path)
    }
    return new RemoteDirectoryHandle(this.driver, name, path)
  }

  async removeEntry(name: string, options?: { recursive?: boolean }): Promise<void> {
    await this.driver.remove(this.childPath(name), options?.recursive === true)
  }

  async queryPermission(): Promise<PermissionState> {
    return 'granted'
  }

  async requestPermission(): Promise<PermissionState> {
    return 'granted'
  }
}

const toHandle = (driver: RemoteDriver, entry: RemoteEntry, path: string[]): EntryHandle => {
  if (entry.kind === 'directory') {
    return new RemoteDirectoryHandle(driver, entry.name, path)
  }
  const meta =
    entry.size !== undefined && entry.modifiedAt !== undefined
      ? { size: entry.size, lastModified: entry.modifiedAt }
      : undefined
  return new RemoteFileHandle(driver, entry.name, path, meta)
}

/** 按远程驱动创建根目录句柄，接入 localFiles 现有的 rootHandle / directoryStack 会话 */
export const createRemoteRootHandle = (driver: RemoteDriver, name: string): DirectoryHandle =>
  new RemoteDirectoryHandle(driver, name, [])

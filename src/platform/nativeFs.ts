import { invoke } from '@tauri-apps/api/core'
import type { DirectoryHandle, FileHandle, FileWritable } from '../services/files/types.js'
import { blobToBase64, toBytes } from './bytes.js'

/**
 * 原生目录 / 文件句柄：用 Tauri 命令实现与 File System Access API 相同的结构，
 * 现有文件页逻辑（遍历、读写、复制、移动、重命名等）无需区分平台。
 */

type NativeEntry = {
  name: string
  path: string
  isDir: boolean
  size: number
  modified: number | null
}

export type NativeStat = {
  isDir: boolean
  size: number
  modified: number | null
}

const joinPath = (parent: string, name: string): string => {
  if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) {
    throw new DOMException('Invalid name', 'InvalidModificationError')
  }
  const separator = parent.includes('\\') || /^[A-Za-z]:/.test(parent) ? '\\' : '/'
  if (parent.endsWith('\\') || parent.endsWith('/')) {
    return `${parent}${name}`
  }
  return `${parent}${separator}${name}`
}

const nameFromPath = (path: string): string => {
  const trimmed = path.replace(/[\\/]+$/, '')
  const parts = trimmed.split(/[\\/]/).filter(Boolean)
  const name = parts.at(-1) ?? path
  // Android SAF 根路径 `saf://tree/<uri>/<name>` 的名称做了 URI 编码；子项直接追加原始名称
  if (path.startsWith('saf://') && parts.length === 4) {
    try {
      return decodeURIComponent(name)
    } catch {
      return name
    }
  }
  return name
}

class NativeFileHandle implements FileHandle {
  readonly kind = 'file' as const

  constructor(
    readonly name: string,
    readonly nativePath: string
  ) {}

  async getMeta(): Promise<{ size: number; lastModified: number }> {
    const stat = await invoke<NativeStat | null>('fs_stat', { path: this.nativePath })
    if (!stat) {
      throw new DOMException('File not found', 'NotFoundError')
    }
    if (stat.isDir) {
      throw new DOMException('Target is a directory', 'TypeMismatchError')
    }
    return { size: stat.size, lastModified: stat.modified ?? Date.now() }
  }

  async getFile(): Promise<File> {
    const stat = await invoke<NativeStat | null>('fs_stat', { path: this.nativePath })
    if (!stat) {
      throw new DOMException('File not found', 'NotFoundError')
    }
    if (stat.isDir) {
      throw new DOMException('Target is a directory', 'TypeMismatchError')
    }
    const bytes = await invoke<ArrayBuffer>('fs_read_bytes', { path: this.nativePath })
    return new File([new Uint8Array(bytes)], this.name, {
      lastModified: stat.modified ?? Date.now(),
    })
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
        const data = merged.length === 0 ? '' : await blobToBase64(new Blob([merged]))
        await invoke('fs_write_base64', { path: this.nativePath, data })
      },
    }
  }
}

class NativeDirectoryHandle implements DirectoryHandle {
  readonly kind = 'directory' as const

  constructor(
    readonly name: string,
    readonly nativePath: string
  ) {}

  async *values(): AsyncIterableIterator<FileHandle | DirectoryHandle> {
    const entries = await invoke<NativeEntry[]>('fs_read_dir', { path: this.nativePath })
    for (const entry of entries) {
      yield entry.isDir
        ? new NativeDirectoryHandle(entry.name, entry.path)
        : new NativeFileHandle(entry.name, entry.path)
    }
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle> {
    const path = joinPath(this.nativePath, name)
    const stat = await invoke<NativeStat | null>('fs_stat', { path })
    if (stat?.isDir) {
      throw new DOMException('Target is a directory', 'TypeMismatchError')
    }
    if (!stat && !options?.create) {
      throw new DOMException('File not found', 'NotFoundError')
    }
    return new NativeFileHandle(name, path)
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandle> {
    const path = joinPath(this.nativePath, name)
    if (options?.create) {
      await invoke('fs_create_dir', { path })
      return new NativeDirectoryHandle(name, path)
    }
    const stat = await invoke<NativeStat | null>('fs_stat', { path })
    if (!stat) {
      throw new DOMException('Directory not found', 'NotFoundError')
    }
    if (!stat.isDir) {
      throw new DOMException('Target is not a directory', 'TypeMismatchError')
    }
    return new NativeDirectoryHandle(name, path)
  }

  async removeEntry(name: string, options?: { recursive?: boolean }): Promise<void> {
    const path = joinPath(this.nativePath, name)
    const stat = await invoke<NativeStat | null>('fs_stat', { path })
    if (!stat) {
      throw new DOMException('Entry not found', 'NotFoundError')
    }
    if (stat.isDir && !options?.recursive) {
      throw new DOMException('Directory is not empty', 'InvalidModificationError')
    }
    await invoke('fs_remove', { path })
  }

  async queryPermission(): Promise<PermissionState> {
    return 'granted'
  }

  async requestPermission(): Promise<PermissionState> {
    return 'granted'
  }
}

/** 按本机路径构造原生目录句柄 */
export const createNativeDirectoryHandle = (
  path: string,
  name = nameFromPath(path)
): DirectoryHandle => new NativeDirectoryHandle(name, path)

/** 弹出系统文件夹选择框；取消返回 null */
export const pickNativeDirectory = async (): Promise<DirectoryHandle | null> => {
  const path = await invoke<string | null>('pick_directory')
  if (!path) {
    return null
  }
  return createNativeDirectoryHandle(path)
}

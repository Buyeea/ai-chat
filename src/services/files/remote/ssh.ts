import { invoke } from '@tauri-apps/api/core'
import { bytesToBase64 } from '../../../platform/bytes.js'
import { isTauriRuntime } from '../../../platform/runtime.js'
import type { SshLocationConfig } from '../remoteLocations.js'
import type { RemoteDriver, RemoteEntry } from './driver.js'
import { RemoteError } from './errors.js'

/**
 * SSH / SFTP 驱动：浏览器无法直连 TCP，经原生端 Tauri 命令（src-tauri/src/remote.rs）
 * 以 russh + russh-sftp 建立连接并读写远端文件；非原生端直接提示不支持。
 */

type SshConfigPayload = {
  id: string
  host: string
  port: string
  username: string
  authType: 'password' | 'privateKey'
  password: string
  privateKey: string
  passphrase: string
  rootPath: string
}

type SshEntryInfo = {
  name: string
  isDir: boolean
  size: number
  modified: number | null
}

type SshStatInfo = {
  isDir: boolean
  size: number
  modified: number | null
}

const decodeBase64 = (data: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

/** 原生端错误信息带业务前缀（auth: / notfound:），映射为对应提示文案 */
const mapInvokeError = (error: unknown): RemoteError => {
  const message =
    typeof error === 'string' ? error : error instanceof Error ? error.message : String(error)
  if (message.startsWith('auth:')) {
    return new RemoteError('filesRemoteAuthFailed', message)
  }
  if (message.startsWith('notfound:')) {
    return new RemoteError('filesRemoteNotFound', message)
  }
  return new RemoteError('filesRemoteConnectFailed', message)
}

const relativePath = (path: string[]): string => path.join('/')

const payload = (config: SshLocationConfig): SshConfigPayload => ({
  id: config.id,
  host: config.host,
  port: config.port,
  username: config.username,
  authType: config.authType,
  password: config.password,
  privateKey: config.privateKey,
  passphrase: config.passphrase,
  rootPath: config.rootPath,
})

export const createSshDriver = (config: SshLocationConfig): RemoteDriver => {
  if (!isTauriRuntime()) {
    throw new RemoteError('filesRemoteUnsupported')
  }
  const call = async <T>(command: string, args: Record<string, unknown> = {}): Promise<T> => {
    try {
      return await invoke<T>(command, { config: payload(config), ...args })
    } catch (error) {
      throw mapInvokeError(error)
    }
  }

  return {
    async list(path): Promise<RemoteEntry[]> {
      const entries = await call<SshEntryInfo[]>('ssh_list', { path: relativePath(path) })
      return entries.map((entry) => ({
        name: entry.name,
        kind: entry.isDir ? 'directory' : 'file',
        size: entry.isDir ? undefined : entry.size,
        modifiedAt: entry.modified ?? undefined,
      }))
    },

    async readFile(path) {
      const rel = relativePath(path)
      const stat = await call<SshStatInfo | null>('ssh_stat', { path: rel })
      const data = await call<string>('ssh_read', { path: rel })
      const binary = decodeBase64(data)
      return {
        blob: new Blob([binary]),
        size: binary.length,
        lastModified: stat?.modified ?? Date.now(),
      }
    },

    async writeFile(path, data) {
      const bytes = new Uint8Array(await data.arrayBuffer())
      await call('ssh_write', { path: relativePath(path), data: bytesToBase64(bytes) })
    },

    async createDirectory(path) {
      await call('ssh_mkdir', { path: relativePath(path) })
    },

    async remove(path, isDirectory) {
      await call('ssh_remove', { path: relativePath(path), isDir: isDirectory })
    },

    async statFile(path) {
      const stat = await call<SshStatInfo | null>('ssh_stat', { path: relativePath(path) })
      if (!stat || stat.isDir) {
        return null
      }
      return { size: stat.size, lastModified: stat.modified ?? Date.now() }
    },
  }
}

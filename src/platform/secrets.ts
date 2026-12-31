import { invoke } from '@tauri-apps/api/core'
import { isTauriRuntime } from './runtime.js'

/**
 * API Key 等凭据存储适配：
 * - Web 端由现有设置 JSON 保存，本模块不介入；
 * - 原生端保存到系统凭据库（Windows 凭据管理器），内存缓存同步可读，写入按顺序异步落库。
 */

/** 文件页远程存储凭据 id 前缀：与服务商 id 区分，清理服务商凭据时保留 */
export const FILE_LOCATION_SECRET_PREFIX = 'file-location:'

const cache = new Map<string, string>()
let chain: Promise<void> = Promise.resolve()

const enqueue = (task: () => Promise<unknown>): void => {
  chain = chain
    .then(task)
    .then(() => undefined)
    .catch((error: unknown) => {
      // eslint-disable-next-line no-console
      console.error('[secrets] 凭据库更新失败', error)
    })
}

export const initSecrets = async (ids: string[]): Promise<void> => {
  if (!isTauriRuntime()) {
    return
  }
  cache.clear()
  const results = await Promise.all(
    ids.map(async (id) => {
      try {
        const value = await invoke<string | null>('secret_get', { id })
        return [id, value] as const
      } catch {
        return [id, null] as const
      }
    })
  )
  for (const [id, value] of results) {
    if (value) {
      cache.set(id, value)
    }
  }
}

export const getSecret = (id: string): string | undefined =>
  isTauriRuntime() ? cache.get(id) : undefined

/** 当前已保存凭据的服务商 id（仅非空 Key） */
export const secretIds = (): string[] => [...cache.keys()]

export const setSecret = (id: string, value: string): void => {
  if (!isTauriRuntime()) {
    return
  }
  if (!value) {
    cache.delete(id)
    enqueue(() => invoke('secret_delete', { id }))
    return
  }
  cache.set(id, value)
  enqueue(() => invoke('secret_set', { id, value }))
}

export const deleteSecret = (id: string): void => {
  if (!isTauriRuntime()) {
    return
  }
  cache.delete(id)
  enqueue(() => invoke('secret_delete', { id }))
}

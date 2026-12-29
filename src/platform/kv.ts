import { invoke } from '@tauri-apps/api/core'
import { isTauriRuntime } from './runtime.js'

/**
 * 设置项键值存储适配：
 * - Web 端保持 localStorage；
 * - 原生端读写 SQLite settings 表：启动时一次性加载到内存缓存，之后同步读写缓存并异步落库，
 *   这样现有同步读取设置初始化的代码无需改为异步。
 */

let nativeCache: Map<string, string> | null = null
let persistChain: Promise<void> = Promise.resolve()

export const initKv = async (): Promise<void> => {
  if (!isTauriRuntime()) {
    return
  }
  const rows = await invoke<Record<string, string>>('settings_load')
  nativeCache = new Map(Object.entries(rows))
}

export const kvGet = (key: string): string | null => {
  if (isTauriRuntime()) {
    return nativeCache?.get(key) ?? null
  }
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export const kvSet = (key: string, value: string | null): void => {
  if (isTauriRuntime()) {
    if (!nativeCache) {
      return
    }
    if (value === null) {
      nativeCache.delete(key)
    } else {
      nativeCache.set(key, value)
    }
    persistChain = persistChain
      .then(() => invoke('settings_set', { key, value }))
      .then(() => undefined)
      .catch((error: unknown) => {
        // eslint-disable-next-line no-console
        console.error('[storage] settings_set failed', error)
      })
    return
  }
  try {
    if (value === null) {
      localStorage.removeItem(key)
    } else {
      localStorage.setItem(key, value)
    }
  } catch {
    // 存储不可用时只在内存中生效
  }
}

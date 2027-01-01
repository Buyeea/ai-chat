import { invoke } from '@tauri-apps/api/core'

let nativeProxyBase: Promise<string | null> | undefined

/** 当前是否运行在 Tauri 原生 webview 中 */
export const isTauriRuntime = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

/** 是否为桌面原生端（Windows / macOS / Linux），不含 Android 等移动原生端 */
export const isDesktopTauriRuntime = (): boolean =>
  isTauriRuntime() && !(typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent))

/** 是否为 Android 原生端 */
export const isAndroidTauriRuntime = (): boolean =>
  isTauriRuntime() && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)

/**
 * 原生端本机回环代理基地址（如 http://127.0.0.1:xxxxx）；
 * Web 端或获取失败返回 null，调用方回退到同源代理。
 */
export const getNativeProxyBase = (): Promise<string | null> => {
  if (!isTauriRuntime()) {
    return Promise.resolve(null)
  }
  nativeProxyBase ??= invoke<string>('proxy_base_url')
    .then((base) => base.replace(/\/+$/, ''))
    .catch(() => null)
  return nativeProxyBase
}

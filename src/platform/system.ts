import { invoke } from '@tauri-apps/api/core'
import { blobToBase64 } from './bytes.js'
import { isTauriRuntime } from './runtime.js'

/** 系统集成：外部链接用默认浏览器打开，文件保存走系统另存为，blob 预览交给默认程序 */

/** 把 rgb()/rgba() 颜色转为 Android Color.parseColor 可识别的 #rrggbb */
const toHexColor = (color: string): string => {
  const match = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(color)
  if (!match) {
    return '#000000'
  }
  return `#${[match[1], match[2], match[3]]
    .map((value) =>
      Math.max(0, Math.min(255, Number(value)))
        .toString(16)
        .padStart(2, '0')
    )
    .join('')}`
}

/** 同步 Android 状态栏/导航栏的图标明暗与背景色，使其与应用主题一致 */
export const syncSystemBars = (dark: boolean, backgroundColor: string): void => {
  if (!isTauriRuntime() || !/Android/i.test(navigator.userAgent)) {
    return
  }
  void invoke('set_system_bars', { dark, color: toHexColor(backgroundColor) }).catch(
    (error: unknown) => {
      // eslint-disable-next-line no-console
      console.error('[system] 同步系统栏失败', error)
    }
  )
}

export const openExternal = (url: string): void => {
  if (!/^https?:\/\//i.test(url)) {
    return
  }
  if (isTauriRuntime()) {
    void invoke('open_external', { url }).catch((error: unknown) => {
      // eslint-disable-next-line no-console
      console.error('[system] 打开外部链接失败', error)
    })
    return
  }
  window.open(url, '_blank', 'noopener,noreferrer')
}

/** 浏览器下载（Web 端保留原行为） */
const downloadInBrowser = (name: string, blob: Blob) => {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** 保存 Blob 到用户选择的位置；取消返回 false */
export const saveBlobFile = async (name: string, blob: Blob): Promise<boolean> => {
  if (!isTauriRuntime()) {
    downloadInBrowser(name, blob)
    return true
  }
  const path = await invoke<string | null>('pick_save_path', { defaultName: name })
  if (!path) {
    return false
  }
  await invoke('fs_write_base64', { path, data: await blobToBase64(blob) })
  return true
}

/** 用系统默认程序打开 Blob（原生端写入临时目录；Web 端新标签打开） */
export const openBlobExternally = async (blob: Blob, name: string): Promise<void> => {
  if (!isTauriRuntime()) {
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank', 'noopener,noreferrer')
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return
  }
  await invoke('open_temp_file', { name, data: await blobToBase64(blob) })
}

export const openUrlOrBlob = async (url: string, name: string): Promise<void> => {
  if (url.startsWith('blob:')) {
    const blob = await (await fetch(url)).blob()
    await openBlobExternally(blob, name)
    return
  }
  openExternal(url)
}

/**
 * 原生端接管页面中的外链与新窗口行为：
 * - http(s) 且在 _blank 打开或跨源跳转的链接用默认浏览器打开；
 * - blob 链接带 download 时走另存为，否则用系统默认程序打开。
 */
export const installNativeSystemIntegration = (): void => {
  if (!isTauriRuntime()) {
    return
  }
  window.open = ((url?: string | URL) => {
    if (url) {
      openExternal(String(url))
    }
    return null
  }) as typeof window.open
  document.addEventListener(
    'click',
    (event) => {
      if (event.defaultPrevented || event.button !== 0) {
        return
      }
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return
      }
      const target = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!(target instanceof HTMLAnchorElement)) {
        return
      }
      const href = target.href
      if (href.startsWith('blob:')) {
        event.preventDefault()
        event.stopPropagation()
        const name = target.download || target.textContent?.trim() || 'download'
        void (async () => {
          try {
            const blob = await (await fetch(href)).blob()
            if (target.hasAttribute('download')) {
              await saveBlobFile(name, blob)
            } else {
              await openBlobExternally(blob, name)
            }
          } catch (error) {
            // eslint-disable-next-line no-console
            console.error('[system] 处理 blob 链接失败', error)
          }
        })()
        return
      }
      if (
        /^https?:\/\//i.test(href) &&
        (target.target === '_blank' || target.origin !== window.location.origin)
      ) {
        event.preventDefault()
        event.stopPropagation()
        openExternal(href)
      }
    },
    true
  )
}

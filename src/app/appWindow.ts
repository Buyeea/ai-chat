import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow, Window } from '@tauri-apps/api/window'
import { WebviewWindow } from '@tauri-apps/api/webviewWindow'
import { showToast } from '../components/base/toastState.js'
import { translate } from '../i18n/index.js'
import { isAndroidTauriRuntime, isTauriRuntime } from '../platform/runtime.js'
import { DISCOVER_FEATURES, type DiscoverFeature } from '../services/discover/features.js'

/** 独立应用窗口标签前缀：app-<featureId>；Web 端入口为 /?app=<featureId> */
const APP_WINDOW_PREFIX = 'app-'
/** Android 端承载应用窗口的通用 Activity 类名（与 AndroidManifest.xml 注册一致） */
const ANDROID_APP_ACTIVITY = 'DiscoverAppActivity'

/** 校验 featureId 是否为发现模块中可独立打开的应用 */
export const findDiscoverApp = (featureId: string | null): DiscoverFeature | null => {
  if (!featureId) {
    return null
  }
  return (
    DISCOVER_FEATURES.find((feature) => feature.category === 'app' && feature.id === featureId) ??
    null
  )
}

/**
 * 当前窗口对应的发现应用 id：Tauri 端按窗口标签 app-<featureId> 识别，
 * Web 端按地址参数 ?app=<featureId> 识别；普通主窗口返回 null。
 */
export const getCurrentAppWindowId = (): string | null => {
  if (isTauriRuntime()) {
    const label = getCurrentWindow().label
    if (label.startsWith(APP_WINDOW_PREFIX)) {
      const id = label.slice(APP_WINDOW_PREFIX.length)
      if (findDiscoverApp(id)) {
        return id
      }
    }
  }
  if (typeof window === 'undefined') {
    return null
  }
  const id = new URLSearchParams(window.location.search).get('app')
  return findDiscoverApp(id) ? id : null
}

/** Web 端：以同名窗口打开（同一应用已开窗口会被浏览器复用并聚焦） */
const openInBrowserWindow = (featureId: string) => {
  const url = new URL(window.location.href)
  url.search = `?app=${encodeURIComponent(featureId)}`
  url.hash = ''
  window.open(url.toString(), `${APP_WINDOW_PREFIX}${featureId}`)
}

/** Tauri 端：同一应用只保留一个窗口，已存在时恢复并聚焦，否则新建独立窗口 */
const openTauriAppWindow = async (featureId: string, title: string) => {
  const label = `${APP_WINDOW_PREFIX}${featureId}`
  const reportError = (error: unknown) => {
    // eslint-disable-next-line no-console
    console.error('[appWindow] 打开应用窗口失败', error)
    showToast({ key: 'discoverAppOpenFailed', params: { name: title } })
  }
  try {
    const existing = await Window.getByLabel(label)
    if (existing) {
      if (isAndroidTauriRuntime()) {
        // Android 端 show/setFocus 为空实现，直接把该应用所在的系统任务移到前台
        await invoke('focus_app_task', { label }).catch(() => undefined)
        return
      }
      // 移动端或部分平台不支持最小化/聚焦操作，忽略失败
      await existing.unminimize().catch(() => undefined)
      await existing.show().catch(() => undefined)
      await existing.setFocus().catch(() => undefined)
      return
    }
    const appWindow = new WebviewWindow(label, {
      url: 'index.html',
      title,
      width: 1080,
      height: 760,
      minWidth: 360,
      minHeight: 480,
      center: true,
      dragDropEnabled: false,
      // 与主窗口一致使用自绘标题栏；Android 端由独立任务承载，出现在最近任务列表中
      decorations: false,
      ...(isAndroidTauriRuntime() ? { activityName: ANDROID_APP_ACTIVITY } : {}),
    })
    void appWindow.once<string>('tauri://error', (event: { payload: string }) =>
      reportError(event.payload)
    )
  } catch (error) {
    reportError(error)
  }
}

/** 打开发现模块的小应用独立窗口：原生端创建或聚焦独立窗口，Web 端打开新浏览器窗口 */
export const openDiscoverApp = (featureId: string): void => {
  const feature = findDiscoverApp(featureId)
  if (!feature) {
    return
  }
  const title = translate(feature.nameKey)
  if (!isTauriRuntime()) {
    openInBrowserWindow(featureId)
    return
  }
  void openTauriAppWindow(featureId, title)
}

/** 关闭当前独立应用窗口：Android 结束当前任务并切回主窗口任务 */
export const closeCurrentAppWindow = async (): Promise<void> => {
  if (isAndroidTauriRuntime()) {
    await invoke('finish_activity')
    return
  }
  await getCurrentWindow().close()
}

/** Android 端登记当前应用窗口与系统任务的对应关系，便于从主窗口再次打开时前置已有任务 */
export const registerAndroidAppWindow = (): void => {
  if (!isAndroidTauriRuntime()) {
    return
  }
  void invoke('register_app_window').catch((error: unknown) => {
    // eslint-disable-next-line no-console
    console.error('[appWindow] 登记应用窗口任务失败', error)
  })
}

import { exit, onBackButtonPress } from '@tauri-apps/api/app'
import { getDiscoverRoute, setDiscoverRoute } from '../app/discoverState.js'
import { getTab, setTab } from '../app/tabState.js'
import { getMobileView, showMobileList } from '../app/mobileView.js'
import {
  closeAssistantSettings,
  getAssistantSettingsOpen,
  getMineSection,
  setMineSection,
} from '../components/settings/settingsPageState.js'
import {
  closeFileDialog,
  closeLocalFilePreview,
  exitFileSelectionMode,
  goUpFileDirectory,
  useLocalFiles,
} from '../services/files/localFiles.js'
import { isTauriRuntime } from './runtime.js'

/** 是否为 Android 原生端（仅 Android 注册硬件返回键监听） */
const isAndroidRuntime = () => isTauriRuntime() && /Android/i.test(navigator.userAgent)

/**
 * 尝试关闭页面最上层的临时界面（弹窗、下拉、菜单、抽屉、重命名等）：
 * 以当前焦点元素为目标派发 Esc，复用各组件既有的键盘处理，
 * 已处理的一方会调用 preventDefault 表示消费本次返回。
 */
const closeTopLayerByEscape = (): boolean => {
  const target =
    document.activeElement instanceof HTMLElement ? document.activeElement : document.body
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return event.defaultPrevented
}

/** 按层级处理页面内返回：智能助理设置、文件预览/对话框/多选/子目录、设置子页、话题页、主导航 */
const navigateBack = (): boolean => {
  if (getAssistantSettingsOpen()) {
    closeAssistantSettings()
    return true
  }
  const tab = getTab()
  if (tab === 'mine' && getMineSection() !== null) {
    setMineSection(null)
    return true
  }
  if (tab === 'files') {
    const files = useLocalFiles.getState()
    if (files.dialog !== null) {
      closeFileDialog()
      return true
    }
    if (files.mobileView === 'preview' && files.selected !== null) {
      closeLocalFilePreview()
      return true
    }
    if (files.selectionMode) {
      exitFileSelectionMode()
      return true
    }
    if (files.path.length > 0) {
      goUpFileDirectory()
      return true
    }
  }
  if (tab === 'discover') {
    const route = getDiscoverRoute()
    if (route === 'knowledge') {
      const files = useLocalFiles.getState()
      if (files.scope === 'knowledge') {
        if (files.dialog !== null) {
          closeFileDialog()
          return true
        }
        if (files.mobileView === 'preview' && files.selected !== null) {
          closeLocalFilePreview()
          return true
        }
        if (files.selectionMode) {
          exitFileSelectionMode()
          return true
        }
        if (files.path.length > 0) {
          goUpFileDirectory()
          return true
        }
      }
      setDiscoverRoute('enabled')
      return true
    }
    if (route === 'all') {
      setDiscoverRoute('enabled')
      return true
    }
  }
  if (tab === 'home') {
    if (getMobileView() === 'topic') {
      showMobileList()
      return true
    }
    return false
  }
  setTab('home')
  return true
}

/** 注册 Android 硬件/手势返回键：逐层关闭界面，停在最底层时再退出应用 */
export const installAndroidBackButton = (): void => {
  if (!isAndroidRuntime()) {
    return
  }
  void onBackButtonPress(({ canGoBack }) => {
    if (canGoBack) {
      window.history.back()
      return
    }
    if (closeTopLayerByEscape() || navigateBack()) {
      return
    }
    void exit(0).catch((error: unknown) => {
      // eslint-disable-next-line no-console
      console.error('[back] 退出应用失败', error)
    })
  }).catch((error: unknown) => {
    // eslint-disable-next-line no-console
    console.error('[back] 注册返回键监听失败', error)
  })
}

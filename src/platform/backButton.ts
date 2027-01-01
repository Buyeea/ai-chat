import { exit, onBackButtonPress } from '@tauri-apps/api/app'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { closeCurrentAppWindow, getCurrentAppWindowId } from '../app/appWindow.js'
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
import { isAndroidTauriRuntime } from './runtime.js'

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

/** 独立应用窗口内逐层返回：模型设置、文件对话框 / 预览 / 多选 / 子目录；到达最底层返回 false */
const navigateAppWindowBack = (): boolean => {
  if (getAssistantSettingsOpen()) {
    closeAssistantSettings()
    return true
  }
  const files = useLocalFiles.getState()
  if (files.dialog !== null) {
    closeFileDialog()
    return true
  }
  if (files.selected !== null) {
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
  return false
}

/** 按层级处理页面内返回：智能助理设置、文件预览/对话框/多选/子目录、设置子页、话题页、主导航 */
const navigateBack = (): boolean => {
  // 独立应用窗口没有主导航，只处理窗口内层级
  if (getCurrentAppWindowId()) {
    return navigateAppWindowBack()
  }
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

/** 注册 Android 硬件/手势返回键：逐层关闭界面，主窗口停在最底层时退出应用，独立应用窗口只关闭当前窗口 */
export const installAndroidBackButton = (): void => {
  if (!isAndroidTauriRuntime()) {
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
    // 独立应用窗口到达最底层时关闭当前窗口 / Activity，不退出整个应用
    if (getCurrentAppWindowId()) {
      void closeCurrentAppWindow().catch((error: unknown) => {
        // eslint-disable-next-line no-console
        console.error('[back] 关闭应用窗口失败', error)
        void getCurrentWindow()
          .close()
          .catch(() => exit(0))
      })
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

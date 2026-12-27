import clsx from 'clsx'
import { useEffect, useRef } from 'react'
import { useTranslate } from '../i18n/index.js'
import { useSettings } from '../services/settings.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from './viewport.js'
import { showMobileChat, useMobileView } from './mobileView.js'
import { useTab } from './tabState.js'
import {
  bindChatPersistence,
  initChat,
  retrySaveSessions,
  selectSession,
  useChatStore,
} from '../services/chat/store.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { SessionView } from '../components/session/SessionView.js'
import { MobileHeader } from '../components/session/MobileHeader.js'
import { Welcome } from '../components/session/Welcome.js'
import {
  ensureChatBackend,
  useAssistantSettingsOpen,
} from '../components/settings/settingsPageState.js'
import { AssistantSettings } from '../components/assistant/AssistantSettings.js'
import { MinePage } from '../components/settings/MinePage.js'
import { FilesPage } from '../components/files/FilesPage.js'
import { PlaceholderPage } from '../components/pages/PlaceholderPage.js'
import { TabBar } from '../components/tabbar/TabBar.js'
import { Toast } from '../components/base/Toast.js'
import { ContextMenuHost } from '../components/contextMenu/ContextMenu.js'
import { installContextLongPress } from '../components/contextMenu/longPress.js'
import { showToast } from '../components/base/toastState.js'
import { onUploadNotice } from '../services/attachments.js'
import { Button } from '../components/base/Button.js'
import { stopReadAloud } from '../services/speech/readAloud.js'
import { useLocalFiles } from '../services/files/localFiles.js'
import { CollapsedSider } from '../components/sider/CollapsedSider.js'
import { MobileSessionList } from '../components/sider/MobileSessionList.js'
import { Sider } from '../components/sider/Sider.js'
import styles from './App.module.css'

export const App = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  const tab = useTab()
  // 智能助理设置是独立整页，不占主导航
  const assistantOpen = useAssistantSettingsOpen()
  // 移动端不显示侧栏，桌面端按设置收起
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const ready = useChatStore((state) => state.ready)
  const initError = useChatStore((state) => state.initError)
  const saveError = useChatStore((state) => Object.values(state.sessionSaveErrors).some(Boolean))
  const importingHistory = useChatStore((state) => state.importingHistory)
  const session = useChatStore((state) =>
    state.activeId !== null && Object.hasOwn(state.sessionCache, state.activeId)
      ? state.sessionCache[state.activeId]
      : undefined
  )
  const sessionLoadError = useChatStore((state) =>
    state.activeId === null ? false : state.sessionLoadErrors[state.activeId] === true
  )
  const frameRef = useMobileViewport(isMobile)
  const streaming = useChatStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useChatStore((state) => state.activeId)
  const sessions = useChatStore((state) => state.sessions)
  // 移动端首页是会话清单，点会话或新对话才进入聊天页
  const mobileView = useMobileView()
  // 移动端文件页点文件后进入全屏预览页，与聊天页一样隐藏底部主导航
  const filesPreviewPage = useLocalFiles(
    (state) => state.mobileView === 'preview' && state.selected !== null
  )
  const lastSessionId = useSettings((state) => state.lastSessionId)
  const restored = useRef(false)

  usePreventPageScroll(isMobile)

  useEffect(() => {
    document.documentElement.lang = locale
    document.title = t('appName')
  }, [locale, t])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(bindChatPersistence, [])
  // 移动端长按对象弹出添加上下文菜单
  useEffect(() => installContextLongPress(), [])

  // 搜索结果面板只属于当前会话
  useEffect(closeSearchPanel, [activeId])
  // 切换会话时停止朗读
  useEffect(stopReadAloud, [activeId])

  // 移动端冷启动恢复上次打开的会话；没有记录或已删除时停在清单页
  useEffect(() => {
    if (restored.current || !ready) {
      return
    }
    restored.current = true
    if (!isMobile || !lastSessionId) {
      return
    }
    if (sessions.some((session) => session.id === lastSessionId)) {
      selectSession(lastSessionId)
      showMobileChat()
    }
  }, [ready, isMobile, lastSessionId, sessions])

  useEffect(() => {
    void initChat()
    // 首次打开先引导配置模型：没有可用模型时跳到智能助理设置的「自定义模型」
    ensureChatBackend(null)
  }, [])

  // 移动端聊天页与文件预览页整页显示，隐藏底部主导航
  const chatPage = isMobile && !assistantOpen && tab === 'home' && mobileView === 'chat'
  const fullPage = chatPage || (isMobile && !assistantOpen && tab === 'files' && filesPreviewPage)

  const chat = (
    <main className={styles.main}>
      {saveError ? (
        <div className={styles.saveError} role="alert">
          <span>{t('sessionSaveFailed')}</span>
          <Button
            variant="outlined"
            size="s"
            disabled={importingHistory}
            onClick={retrySaveSessions}
          >
            {t('retry')}
          </Button>
        </div>
      ) : null}
      <div className={styles.content}>
        {siderCollapsed ? <CollapsedSider /> : null}
        {!ready || (activeId !== null && !session) ? (
          <div className={styles.loadingView}>
            {isMobile ? <MobileHeader /> : null}
            <div className={styles.loadingState} role="status" aria-live="polite">
              <span>
                {(!ready ? initError : sessionLoadError)
                  ? t(!ready ? 'sessionListLoadFailed' : 'sessionLoadFailed')
                  : t('sessionLoading')}
              </span>
              {(!ready ? initError : sessionLoadError) ? (
                <Button
                  variant="outlined"
                  size="m"
                  onClick={() => {
                    if (!ready) {
                      void initChat()
                    } else if (activeId !== null) {
                      selectSession(activeId)
                    }
                  }}
                >
                  {t('retry')}
                </Button>
              ) : null}
            </div>
          </div>
        ) : session ? (
          <SessionView session={session} streaming={streaming} siderCollapsed={siderCollapsed} />
        ) : (
          <Welcome />
        )}
      </div>
    </main>
  )

  return (
    <>
      <div
        ref={frameRef}
        className={clsx(styles.frame, isMobile && !fullPage && styles.withTabBar)}
      >
        {fullPage ? null : <TabBar />}
        {assistantOpen ? (
          <AssistantSettings />
        ) : tab === 'home' ? (
          <>
            {isMobile ? null : siderCollapsed ? null : <Sider />}
            {isMobile && mobileView === 'list' ? <MobileSessionList /> : chat}
          </>
        ) : tab === 'files' ? (
          <FilesPage />
        ) : tab === 'mine' ? (
          <MinePage />
        ) : (
          <PlaceholderPage />
        )}
        <SearchPanel />
      </div>
      <Toast />
      <ContextMenuHost />
    </>
  )
}

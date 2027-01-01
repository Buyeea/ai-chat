import clsx from 'clsx'
import { useEffect, useRef } from 'react'
import { useTranslate } from '../i18n/index.js'
import { useSettings } from '../services/settings.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from './viewport.js'
import { showMobileTopic, useMobileView } from './mobileView.js'
import { useTab } from './tabState.js'
import {
  bindTopicPersistence,
  initTopic,
  retrySaveTopics,
  selectTopic,
  useTopicStore,
} from '../services/topic/store.js'
import { SearchPanel } from '../components/search/SearchPanel.js'
import { closeSearchPanel } from '../components/search/searchPanelState.js'
import { TopicView } from '../components/topic/TopicView.js'
import { MobileHeader } from '../components/topic/MobileHeader.js'
import { Welcome } from '../components/topic/Welcome.js'
import {
  ensureTopicBackend,
  useAssistantSettingsOpen,
} from '../components/settings/settingsPageState.js'
import { AssistantSettings } from '../components/assistant/AssistantSettings.js'
import { MinePage } from '../components/settings/MinePage.js'
import { FilesPage } from '../components/files/FilesPage.js'
import { DiscoverPage } from '../components/discover/DiscoverPage.js'
import { DiscoverAppWindow } from '../components/discover/DiscoverAppWindow.js'
import { getCurrentAppWindowId } from './appWindow.js'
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
import { MobileTopicList } from '../components/sider/MobileTopicList.js'
import { Sider } from '../components/sider/Sider.js'
import { TitleBar, showNativeTitleBar } from '../components/titlebar/TitleBar.js'
import styles from './App.module.css'

const MainApp = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  const tab = useTab()
  // 智能助理设置是独立整页，不占主导航
  const assistantOpen = useAssistantSettingsOpen()
  // 移动端不显示侧栏，桌面端按设置收起
  const siderCollapsed = useSettings((state) => state.siderCollapsed) && !isMobile
  const ready = useTopicStore((state) => state.ready)
  const initError = useTopicStore((state) => state.initError)
  const saveError = useTopicStore((state) => Object.values(state.topicSaveErrors).some(Boolean))
  const importingHistory = useTopicStore((state) => state.importingHistory)
  const topic = useTopicStore((state) =>
    state.activeId !== null && Object.hasOwn(state.topicCache, state.activeId)
      ? state.topicCache[state.activeId]
      : undefined
  )
  const topicLoadError = useTopicStore((state) =>
    state.activeId === null ? false : state.topicLoadErrors[state.activeId] === true
  )
  const frameRef = useMobileViewport(isMobile)
  const streaming = useTopicStore((state) =>
    state.activeId === null ? false : Object.hasOwn(state.streaming, state.activeId)
  )
  const activeId = useTopicStore((state) => state.activeId)
  const topics = useTopicStore((state) => state.topics)
  // 移动端首页是话题清单，点话题或新话题才进入话题页
  const mobileView = useMobileView()
  // 移动端文件页点文件后进入全屏预览页，与话题页一样隐藏底部主导航
  const filesPreviewPage = useLocalFiles(
    (state) => state.mobileView === 'preview' && state.selected !== null
  )
  const lastTopicId = useSettings((state) => state.lastTopicId)
  const restored = useRef(false)

  usePreventPageScroll(isMobile)

  useEffect(() => {
    document.documentElement.lang = locale
    document.title = t('appName')
  }, [locale, t])

  // 文件数、存储空间达到上限时，附件上只显示「上传失败」，原因用 toast 说明
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(bindTopicPersistence, [])
  // 移动端长按对象弹出添加上下文菜单
  useEffect(() => installContextLongPress(), [])

  // 搜索结果面板只属于当前话题
  useEffect(closeSearchPanel, [activeId])
  // 切换话题时停止朗读
  useEffect(stopReadAloud, [activeId])

  // 移动端冷启动恢复上次打开的话题；没有记录或已删除时停在清单页
  useEffect(() => {
    if (restored.current || !ready) {
      return
    }
    restored.current = true
    if (!isMobile || !lastTopicId) {
      return
    }
    if (topics.some((topic) => topic.id === lastTopicId)) {
      selectTopic(lastTopicId)
      showMobileTopic()
    }
  }, [ready, isMobile, lastTopicId, topics])

  useEffect(() => {
    void initTopic()
    // 首次打开先引导配置模型：没有可用模型时跳到智能助理设置的「自定义模型」
    ensureTopicBackend(null)
  }, [])

  // 移动端话题页与文件预览页整页显示，隐藏底部主导航
  const topicPage = isMobile && !assistantOpen && tab === 'home' && mobileView === 'topic'
  const fullPage = topicPage || (isMobile && !assistantOpen && tab === 'files' && filesPreviewPage)

  const topicScreen = (
    <main className={styles.main}>
      {saveError ? (
        <div className={styles.saveError} role="alert">
          <span>{t('topicSaveFailed')}</span>
          <Button variant="outlined" size="s" disabled={importingHistory} onClick={retrySaveTopics}>
            {t('retry')}
          </Button>
        </div>
      ) : null}
      <div className={styles.content}>
        {siderCollapsed ? <CollapsedSider /> : null}
        {!ready || (activeId !== null && !topic) ? (
          <div className={styles.loadingView}>
            {isMobile ? <MobileHeader /> : null}
            <div className={styles.loadingState} role="status" aria-live="polite">
              <span>
                {(!ready ? initError : topicLoadError)
                  ? t(!ready ? 'topicListLoadFailed' : 'topicLoadFailed')
                  : t('topicLoading')}
              </span>
              {(!ready ? initError : topicLoadError) ? (
                <Button
                  variant="outlined"
                  size="m"
                  onClick={() => {
                    if (!ready) {
                      void initTopic()
                    } else if (activeId !== null) {
                      selectTopic(activeId)
                    }
                  }}
                >
                  {t('retry')}
                </Button>
              ) : null}
            </div>
          </div>
        ) : topic ? (
          <TopicView topic={topic} streaming={streaming} siderCollapsed={siderCollapsed} />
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
        {showNativeTitleBar(isMobile) ? <TitleBar /> : null}
        <div className={styles.body}>
          {fullPage ? null : <TabBar />}
          <div className={styles.pageArea}>
            {assistantOpen ? (
              <AssistantSettings />
            ) : tab === 'home' ? (
              <>
                {isMobile ? null : siderCollapsed ? null : <Sider />}
                {isMobile && mobileView === 'list' ? <MobileTopicList /> : topicScreen}
              </>
            ) : tab === 'files' ? (
              <FilesPage scope="workspace" />
            ) : tab === 'mine' ? (
              <MinePage />
            ) : (
              <DiscoverPage />
            )}
            <SearchPanel />
          </div>
        </div>
      </div>
      <Toast />
      <ContextMenuHost />
    </>
  )
}

/** 发现模块的独立应用窗口只渲染对应小应用，其余窗口渲染主界面 */
export const App = () => {
  const appWindowId = getCurrentAppWindowId()
  return appWindowId ? <DiscoverAppWindow featureId={appWindowId} /> : <MainApp />
}

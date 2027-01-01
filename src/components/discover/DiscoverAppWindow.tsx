import { useEffect } from 'react'
import styles from '../../app/App.module.css'
import { findDiscoverApp, registerAndroidAppWindow } from '../../app/appWindow.js'
import { useIsMobile, useMobileViewport, usePreventPageScroll } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { onUploadNotice } from '../../services/attachments.js'
import { useSettings } from '../../services/settings.js'
import { bindTopicPersistence, initTopic } from '../../services/topic/store.js'
import { AssistantSettings } from '../assistant/AssistantSettings.js'
import { Toast } from '../base/Toast.js'
import { showToast } from '../base/toastState.js'
import { ContextMenuHost } from '../contextMenu/ContextMenu.js'
import { installContextLongPress } from '../contextMenu/longPress.js'
import { useAssistantSettingsOpen } from '../settings/settingsPageState.js'
import { TitleBar, showNativeTitleBar } from '../titlebar/TitleBar.js'
import { DISCOVER_APP_COMPONENTS } from './appRegistry.js'

/**
 * 发现模块小应用的独立窗口外壳：只渲染该应用本身（需要配置模型时叠放智能助理设置页），
 * 不显示主导航、底部标签栏与搜索面板；桌面端保留自绘标题栏。
 */
export const DiscoverAppWindow = ({ featureId }: { featureId: string }) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const locale = useSettings((state) => state.locale)
  const assistantOpen = useAssistantSettingsOpen()
  const feature = findDiscoverApp(featureId)
  const title = feature ? t(feature.nameKey) : t('appName')
  const AppComponent = DISCOVER_APP_COMPONENTS[featureId]
  const frameRef = useMobileViewport(isMobile)

  usePreventPageScroll(isMobile)

  useEffect(() => {
    document.documentElement.lang = locale
    document.title = title
  }, [locale, title])

  // 文件页的相关话题面板依赖话题列表与上传提示，这里补齐基础初始化（不主动弹出模型设置）
  useEffect(() => {
    registerAndroidAppWindow()
    void initTopic()
  }, [])
  useEffect(bindTopicPersistence, [])
  useEffect(() => onUploadNotice(showToast), [])
  useEffect(installContextLongPress, [])

  return (
    <>
      <div ref={frameRef} className={styles.frame}>
        {showNativeTitleBar(isMobile) ? <TitleBar title={title} /> : null}
        <div className={styles.body}>
          <div className={styles.pageArea}>
            {assistantOpen ? (
              <AssistantSettings />
            ) : AppComponent ? (
              <AppComponent />
            ) : (
              <div className={styles.loadingView}>
                <div className={styles.loadingState} role="status">
                  {t('discoverAppNotFound')}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <Toast />
      <ContextMenuHost />
    </>
  )
}

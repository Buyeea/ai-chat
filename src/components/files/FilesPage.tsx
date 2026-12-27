import { useEffect } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import {
  initLocalFiles,
  showMobileFileList,
  useLocalFiles,
} from '../../services/files/localFiles.js'
import { FileBrowser } from './FileBrowser.js'
import { FilePreview } from './FilePreview.js'
import { FilesLocation } from './FilesLocation.js'
import styles from './FilesPage.module.css'

/**
 * 文件页：桌面端与话题页一致，左侧侧边栏（存储位置 + 文件列表）与右侧预览；
 * 移动端首屏是文件清单，点文件进入全屏预览页，返回回到清单。
 */
export const FilesPage = () => {
  useEffect(() => {
    void initLocalFiles()
  }, [])
  const supported = useLocalFiles((state) => state.supported)
  const isMobile = useIsMobile()
  if (!supported) {
    return <UnsupportedFiles />
  }
  return isMobile ? <MobileFiles /> : <DesktopFiles />
}

const UnsupportedFiles = () => {
  const t = useTranslate()
  return (
    <div className={styles.unsupportedPage}>
      <div className={styles.pageTitle}>{t('tabFiles')}</div>
      <div className={styles.unsupportedBody}>{t('filesUnsupportedBrowser')}</div>
    </div>
  )
}

const DesktopFiles = () => {
  const t = useTranslate()
  return (
    <div className={styles.desktopPage}>
      <aside className={styles.sider}>
        <div className={styles.siderTop}>
          <div className={styles.siderTitle}>{t('tabFiles')}</div>
        </div>
        <FilesLocation />
        <FileBrowser />
      </aside>
      <section className={styles.previewPane}>
        <FilePreview />
      </section>
    </div>
  )
}

const MobileFiles = () => {
  const t = useTranslate()
  const mobileView = useLocalFiles((state) => state.mobileView)
  const selected = useLocalFiles((state) => state.selected)
  if (mobileView === 'preview' && selected) {
    return (
      <div className={styles.mobilePreviewPage}>
        <FilePreview onBack={showMobileFileList} />
      </div>
    )
  }
  return (
    <div className={styles.mobileListPage}>
      <div className={styles.mobileHeader}>
        <div className={styles.pageTitle}>{t('tabFiles')}</div>
      </div>
      <FilesLocation />
      <FileBrowser />
    </div>
  )
}

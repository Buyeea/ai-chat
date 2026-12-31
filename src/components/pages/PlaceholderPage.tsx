import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { discoverContext } from '../../services/topic/context.js'
import { openAddContextMenu } from '../contextMenu/addContext.js'
import { PageWindowControls, pageTitleBarDragRegion } from '../titlebar/WindowControls.js'
import styles from './PlaceholderPage.module.css'

/** 发现占位页：标题加空态说明，功能后续再填 */
export const PlaceholderPage = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  return (
    <div
      className={styles.page}
      data-discover-page="true"
      onContextMenu={(event) =>
        openAddContextMenu(event, () => discoverContext(t('discoverPlaceholder')))
      }
    >
      <div
        className={styles.header}
        data-tauri-drag-region={isMobile ? pageTitleBarDragRegion : undefined}
      >
        {t('tabDiscover')}
        <PageWindowControls />
      </div>
      <div className={styles.empty}>{t('discoverPlaceholder')}</div>
    </div>
  )
}

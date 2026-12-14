import { useTranslate } from '../../i18n/index.js'
import styles from './PlaceholderPage.module.css'

/** 文件 / 发现的占位页：标题加空态说明，功能后续再填 */
export const PlaceholderPage = ({ tab }: { tab: 'files' | 'discover' }) => {
  const t = useTranslate()
  return (
    <div className={styles.page}>
      <div className={styles.header}>{t(tab === 'files' ? 'tabFiles' : 'tabDiscover')}</div>
      <div className={styles.empty}>
        {t(tab === 'files' ? 'filesPlaceholder' : 'discoverPlaceholder')}
      </div>
    </div>
  )
}

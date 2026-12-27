import { useTranslate } from '../../i18n/index.js'
import styles from './PlaceholderPage.module.css'

/** 发现占位页：标题加空态说明，功能后续再填 */
export const PlaceholderPage = () => {
  const t = useTranslate()
  return (
    <div className={styles.page}>
      <div className={styles.header}>{t('tabDiscover')}</div>
      <div className={styles.empty}>{t('discoverPlaceholder')}</div>
    </div>
  )
}

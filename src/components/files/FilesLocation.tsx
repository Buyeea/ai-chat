import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import {
  authorizeFileLocation,
  chooseFileLocation,
  useLocalFiles,
} from '../../services/files/localFiles.js'
import { Button } from '../base/Button.js'
import { IconFolderOutline20 } from '../base/icons.js'
import styles from './FilesPage.module.css'

/** 设备存储位置：紧凑卡片，显示文件夹名称，右侧提供选择/切换，未授权时在下方显示授权与切换 */
export const FilesLocation = () => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const permission = useLocalFiles((state) => state.permission)
  const writable = useLocalFiles((state) => state.writable)
  return (
    <div className={styles.location}>
      <div className={styles.locationLabel}>
        {t('filesStorageLocation')}
        {rootName && permission === 'granted' && !writable ? ` · ${t('filesReadOnly')}` : ''}
      </div>
      <div className={styles.locationRow}>
        <span className={styles.locationIcon}>
          <IconFolderOutline20 />
        </span>
        <span
          className={clsx(styles.locationName, !rootName && styles.locationNameEmpty)}
          title={rootName || undefined}
        >
          {rootName || t('filesNoLocation')}
        </span>
        {!rootName ? (
          <Button variant="primary" size="s" onClick={() => void chooseFileLocation()}>
            {t('filesChooseLocation')}
          </Button>
        ) : permission === 'granted' ? (
          <Button variant="outlined" size="s" onClick={() => void chooseFileLocation()}>
            {t('filesChangeLocation')}
          </Button>
        ) : null}
      </div>
      {rootName && permission !== 'granted' ? (
        <div className={styles.locationActions}>
          <Button variant="primary" size="s" onClick={() => void authorizeFileLocation()}>
            {t('filesAuthorizeLocation')}
          </Button>
          <Button variant="outlined" size="s" onClick={() => void chooseFileLocation()}>
            {t('filesChangeLocation')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

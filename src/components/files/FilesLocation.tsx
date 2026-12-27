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

/** 设备存储位置：显示已选文件夹名称，提供选择、切换与授权入口 */
export const FilesLocation = () => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const permission = useLocalFiles((state) => state.permission)
  return (
    <div className={styles.location}>
      <div className={styles.locationLabel}>{t('filesStorageLocation')}</div>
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
      </div>
      {!rootName ? (
        <Button variant="primary" size="m" block onClick={() => void chooseFileLocation()}>
          {t('filesChooseLocation')}
        </Button>
      ) : permission === 'granted' ? (
        <Button variant="outlined" size="s" block onClick={() => void chooseFileLocation()}>
          {t('filesChangeLocation')}
        </Button>
      ) : (
        <div className={styles.locationActions}>
          <Button variant="primary" size="m" block onClick={() => void authorizeFileLocation()}>
            {t('filesAuthorizeLocation')}
          </Button>
          <Button variant="outlined" size="s" block onClick={() => void chooseFileLocation()}>
            {t('filesChangeLocation')}
          </Button>
        </div>
      )}
    </div>
  )
}

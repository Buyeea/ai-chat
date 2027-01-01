import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import { authorizeFileLocation, useLocalFiles } from '../../services/files/localFiles.js'
import type { FilesScope } from '../../services/files/scope.js'
import { Button } from '../base/Button.js'
import { IconChevronDownOutline14, IconFolderOutline20 } from '../base/icons.js'
import { FileLocationKindIcon } from './FileLocationKindIcon.js'
import { FileLocationMenu } from './FileLocationMenu.js'
import menuStyles from './FileLocationMenu.module.css'
import styles from './FilesPage.module.css'

/** 存储位置卡片：显示当前位置，点击切换位置展开菜单；设备本地未授权时提供授权入口 */
export const FilesLocation = ({ scope }: { scope: FilesScope }) => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const permission = useLocalFiles((state) => state.permission)
  const writable = useLocalFiles((state) => state.writable)
  const remoteLocationId = useLocalFiles((state) => state.remoteLocationId)
  const remoteLocationKind = useLocalFiles((state) => state.remoteLocationKind)
  const showReadOnly = !remoteLocationId && rootName !== '' && permission === 'granted' && !writable
  // 知识库侧边栏标题已显示「知识库」，头卡片不再重复标签，仅只读时提示
  const locationLabel = [
    scope === 'knowledge' ? '' : t('filesStorageLocation'),
    showReadOnly ? t('filesReadOnly') : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className={styles.location}>
      {locationLabel ? <div className={styles.locationLabel}>{locationLabel}</div> : null}
      <div className={styles.locationRow}>
        <span className={styles.locationIcon}>
          {remoteLocationKind ? (
            <FileLocationKindIcon kind={remoteLocationKind} />
          ) : (
            <IconFolderOutline20 />
          )}
        </span>
        <span
          className={clsx(styles.locationName, !rootName && styles.locationNameEmpty)}
          title={rootName || undefined}
        >
          {rootName || t('filesNoLocation')}
        </span>
        <FileLocationMenu scope={scope}>
          {({ open, toggle }) => (
            <Button
              variant={rootName ? 'outlined' : 'primary'}
              size="s"
              className={clsx(
                menuStyles.locationTrigger,
                rootName && menuStyles.locationTriggerQuiet
              )}
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={toggle}
            >
              {rootName ? t('filesChangeLocation') : t('filesChooseLocation')}
              <IconChevronDownOutline14 />
            </Button>
          )}
        </FileLocationMenu>
      </div>
      {!remoteLocationId && rootName && permission !== 'granted' ? (
        <div className={styles.locationActions}>
          <Button variant="primary" size="s" onClick={() => void authorizeFileLocation()}>
            {t('filesAuthorizeLocation')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}

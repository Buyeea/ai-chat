import clsx from 'clsx'
import type { ReactNode } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { getExtension } from '../../services/attachments.js'
import {
  goUpFileDirectory,
  openFileDirectory,
  refreshFileDirectory,
  selectLocalFile,
  useLocalFiles,
} from '../../services/files/localFiles.js'
import type { FileEntry } from '../../services/files/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconChevronLeftOutline20,
  IconChevronRightOutline14,
  IconFolderOutline20,
  IconRefreshOutline16,
} from '../base/icons.js'
import { FileIcon } from './FileIcon.js'
import styles from './FilesPage.module.css'

/** 侧边栏 / 移动端清单里的目录项：文件夹点击进入，文件点击在右侧或预览页打开 */
const EntryRow = ({ entry, active }: { entry: FileEntry; active: boolean }) => {
  const open = () => {
    if (entry.kind === 'directory') {
      openFileDirectory(entry)
    } else {
      selectLocalFile(entry)
    }
  }
  return (
    <button
      type="button"
      className={clsx(styles.entry, active && styles.entryActive)}
      title={entry.name}
      aria-current={active ? 'true' : undefined}
      onClick={open}
    >
      <span className={clsx(styles.entryIcon, entry.kind === 'directory' && styles.folderIcon)}>
        {entry.kind === 'directory' ? (
          <IconFolderOutline20 />
        ) : (
          <FileIcon ext={getExtension(entry.name)} />
        )}
      </span>
      <span className={styles.entryName}>{entry.name}</span>
      {entry.kind === 'directory' ? (
        <span className={styles.entryArrow}>
          <IconChevronRightOutline14 />
        </span>
      ) : null}
    </button>
  )
}

/** 文件浏览器：当前目录路径、返回上一级与文件列表，桌面侧边栏与移动端清单共用 */
export const FileBrowser = () => {
  const t = useTranslate()
  const initialized = useLocalFiles((state) => state.initialized)
  const rootName = useLocalFiles((state) => state.rootName)
  const permission = useLocalFiles((state) => state.permission)
  const path = useLocalFiles((state) => state.path)
  const entries = useLocalFiles((state) => state.entries)
  const loading = useLocalFiles((state) => state.loading)
  const error = useLocalFiles((state) => state.error)
  const selected = useLocalFiles((state) => state.selected)
  const canBrowse = rootName !== '' && permission === 'granted'

  let body: ReactNode
  if (!initialized || loading) {
    body = <div className={styles.browserHint}>{t('filesLoading')}</div>
  } else if (error) {
    body = (
      <div className={styles.browserHint}>
        <span>{t(error.key, error.params)}</span>
        {canBrowse ? (
          <Button variant="outlined" size="s" onClick={refreshFileDirectory}>
            {t('retry')}
          </Button>
        ) : null}
      </div>
    )
  } else if (!rootName) {
    body = <div className={styles.browserHint}>{t('filesChooseHint')}</div>
  } else if (permission !== 'granted') {
    body = <div className={styles.browserHint}>{t('filesAuthorizeHint')}</div>
  } else if (entries.length === 0) {
    body = <div className={styles.browserHint}>{t('filesEmptyFolder')}</div>
  } else {
    body = (
      <div className={styles.entries}>
        {entries.map((entry) => (
          <EntryRow
            key={`${entry.kind}:${entry.name}`}
            entry={entry}
            active={entry.kind === 'file' && selected?.name === entry.name}
          />
        ))}
      </div>
    )
  }

  return (
    <div className={styles.browser}>
      {canBrowse ? (
        <div className={styles.browserHeader}>
          {path.length > 0 ? (
            <IconButton
              size="xs"
              icon={<IconChevronLeftOutline20 />}
              tooltip={t('filesGoUp')}
              tooltipPlacement="bottom"
              onClick={goUpFileDirectory}
            />
          ) : null}
          <div className={styles.browserPath} title={[rootName, ...path].join(' / ')}>
            {path.length > 0 ? path.join(' / ') : rootName}
          </div>
          <IconButton
            size="xs"
            icon={<IconRefreshOutline16 />}
            tooltip={t('filesRefresh')}
            tooltipPlacement="bottom"
            onClick={refreshFileDirectory}
          />
        </div>
      ) : null}
      <div className={styles.browserBody}>{body}</div>
    </div>
  )
}

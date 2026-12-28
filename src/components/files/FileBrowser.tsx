import clsx from 'clsx'
import { Fragment, useEffect, useRef, type ReactNode } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { getExtension } from '../../services/attachments.js'
import {
  entryKey,
  goToFileDirectoryLevel,
  goUpFileDirectory,
  openFileDirectory,
  refreshFileDirectory,
  selectLocalFile,
  toggleFileSelection,
  useLocalFiles,
} from '../../services/files/localFiles.js'
import type { FileEntry } from '../../services/files/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { openAddContextMenu } from '../contextMenu/addContext.js'
import { fileEntryContext } from '../../services/topic/context.js'
import {
  IconCheckOutline16,
  IconChevronLeftOutline20,
  IconChevronRightOutline14,
  IconFolderOutline20,
  IconRefreshOutline16,
} from '../base/icons.js'
import { FileEntryMenu } from './FileEntryMenu.js'
import { FileIcon } from './FileIcon.js'
import { getEntryMetaText } from './entryMetaText.js'
import styles from './FilesPage.module.css'

/** 桌面侧边栏里的目录项：文件夹点击进入，文件点击在右侧预览；多选模式下点击切换选中 */
const EntryRow = ({
  entry,
  active,
  selected,
  selectionMode,
}: {
  entry: FileEntry
  active: boolean
  selected: boolean
  selectionMode: boolean
}) => {
  const t = useTranslate()
  const open = () => {
    if (selectionMode) {
      toggleFileSelection(entry)
      return
    }
    if (entry.kind === 'directory') {
      openFileDirectory(entry)
    } else {
      selectLocalFile(entry)
    }
  }
  return (
    <div
      className={styles.entryRow}
      data-entry-kind={entry.kind}
      data-entry-name={entry.name}
      onContextMenu={(event) =>
        openAddContextMenu(event, () => fileEntryContext(entry, useLocalFiles.getState().path))
      }
    >
      <button
        type="button"
        className={clsx(styles.entry, active && styles.entryActive)}
        title={entry.name}
        aria-current={active ? 'true' : undefined}
        onClick={open}
      >
        {selectionMode ? (
          <span className={clsx(styles.entryCheck, selected && styles.entryCheckActive)}>
            {selected ? <IconCheckOutline16 /> : null}
          </span>
        ) : (
          <span className={clsx(styles.entryIcon, entry.kind === 'directory' && styles.folderIcon)}>
            {entry.kind === 'directory' ? (
              <IconFolderOutline20 />
            ) : (
              <FileIcon ext={getExtension(entry.name)} />
            )}
          </span>
        )}
        <span className={styles.entryText}>
          <span className={styles.entryName}>{entry.name}</span>
          <span className={styles.entryMeta}>{getEntryMetaText(entry, t)}</span>
        </span>
        {!selectionMode && entry.kind === 'directory' ? (
          <span className={styles.entryArrow}>
            <IconChevronRightOutline14 />
          </span>
        ) : null}
      </button>
      {selectionMode ? null : (
        <span className={styles.entryMenu}>
          <FileEntryMenu entry={entry} />
        </span>
      )}
    </div>
  )
}

/** 文件浏览器：当前目录路径、返回上一级与文件列表，桌面侧边栏使用 */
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
  const selectionMode = useLocalFiles((state) => state.selectionMode)
  const selectedKeys = useLocalFiles((state) => state.selectedKeys)
  const canBrowse = rootName !== '' && permission === 'granted'
  const pathRef = useRef<HTMLDivElement>(null)
  // 从存储位置根目录到当前目录的各级目录，点击某一级进入对应目录
  const crumbs = [rootName, ...path]
  const pathKey = path.join('/')

  useEffect(() => {
    const element = pathRef.current
    if (element) {
      element.scrollLeft = element.scrollWidth
    }
  }, [pathKey, rootName])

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
    const selectedSet = new Set(selectedKeys)
    body = (
      <div className={styles.entries}>
        {entries.map((entry) => (
          <EntryRow
            key={entryKey(entry)}
            entry={entry}
            active={entry.kind === 'file' && selected?.name === entry.name}
            selected={selectedSet.has(entryKey(entry))}
            selectionMode={selectionMode}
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
          <div
            ref={pathRef}
            className={styles.browserPath}
            title={crumbs.filter(Boolean).join(' / ')}
          >
            {crumbs.map((segment, index) => (
              <Fragment key={`${index}:${segment}`}>
                {index > 0 ? (
                  <span className={styles.browserPathSeparator} aria-hidden="true">
                    /
                  </span>
                ) : null}
                {index === crumbs.length - 1 ? (
                  <span className={styles.browserPathCurrent} aria-current="page">
                    {segment}
                  </span>
                ) : (
                  <button
                    type="button"
                    className={styles.browserPathButton}
                    title={segment}
                    onClick={() => goToFileDirectoryLevel(index)}
                  >
                    {segment}
                  </button>
                )}
              </Fragment>
            ))}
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

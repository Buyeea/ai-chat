import clsx from 'clsx'
import { useEffect, useState, type ReactNode } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import {
  closeFileTopicDrawer,
  openFileTopicDrawer,
  useFileTopicDrawerOpen,
} from '../../app/fileTopicDrawer.js'
import { useTranslate } from '../../i18n/index.js'
import { getExtension } from '../../services/attachments.js'
import {
  authorizeFileLocation,
  chooseFileLocation,
  closeLocalFilePreview,
  ensureFilesScope,
  entryKey,
  goToFileDirectoryLevel,
  openFileDirectory,
  refreshFileDirectory,
  selectLocalFile,
  setFileSort,
  toggleFileSelection,
  useLocalFiles,
  type FileSortKey,
} from '../../services/files/localFiles.js'
import type { FilesScope } from '../../services/files/scope.js'
import type { FileEntry } from '../../services/files/types.js'
import { setFilesSiderCollapsed, useSettings } from '../../services/settings.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconCheckOutline16,
  IconChevronDownOutline14,
  IconChevronLeftOutline20,
  IconFolderFill20,
  IconFolderOutline20,
  IconPanelLeftOutline16,
} from '../base/icons.js'
import { FileActionBar } from './FileActionBar.js'
import { FileBrowser } from './FileBrowser.js'
import { FileDialogs } from './FileDialogs.js'
import { FileEntryMenu, openFileEntryMenu } from './FileEntryMenu.js'
import { FileIcon } from './FileIcon.js'
import { FilePreview } from './FilePreview.js'
import { FileLocationKindIcon } from './FileLocationKindIcon.js'
import { FileLocationMenu } from './FileLocationMenu.js'
import menuStyles from './FileLocationMenu.module.css'
import { FileTopicsDrawer, MobileTopicEntry } from './FileTopicsDrawer.js'
import { FileTopicsPanel } from './FileTopicsPanel.js'
import { FilesLocation } from './FilesLocation.js'
import { getEntryMetaText } from './entryMetaText.js'
import { PageWindowControls, pageTitleBarDragRegion } from '../titlebar/WindowControls.js'
import styles from './FilesPage.module.css'

/**
 * 文件页：桌面端左侧侧边栏（存储位置 + 文件列表 + 操作栏）、右侧预览与相关话题侧边栏；
 * 移动端首屏按参考图显示目录标签、排序栏与文件清单，底部操作栏在主导航上方，
 * 点文件进入全屏预览页，返回回到清单；话题以底部抽屉弹出。
 */
/** 文件页外框：按范围（工作区/知识库）加载独立的位置与目录数据，支持返回入口 */
export const FilesPage = ({
  scope = 'workspace',
  onBack,
}: {
  scope?: FilesScope
  onBack?: () => void
} = {}) => {
  const t = useTranslate()
  const [ready, setReady] = useState(() => {
    const state = useLocalFiles.getState()
    return state.scope === scope && state.initialized
  })
  useEffect(() => {
    const state = useLocalFiles.getState()
    if (state.scope === scope && state.initialized) {
      setReady(true)
      return
    }
    let active = true
    setReady(false)
    void ensureFilesScope(scope).then(() => {
      if (active) {
        setReady(true)
      }
    })
    return () => {
      active = false
    }
  }, [scope])
  const supported = useLocalFiles((state) => state.supported)
  const isMobile = useIsMobile()
  if (!ready) {
    return (
      <div className={styles.unsupportedPage}>
        <div
          className={styles.pageTitle}
          data-tauri-drag-region={isMobile ? pageTitleBarDragRegion : undefined}
        >
          {scope === 'knowledge' ? t('discoverKnowledgeBase') : t('tabFiles')}
          <PageWindowControls />
        </div>
        <div className={styles.unsupportedBody}>{t('filesLoading')}</div>
      </div>
    )
  }
  if (!supported) {
    return <UnsupportedFiles />
  }
  return (
    <>
      {isMobile ? (
        <MobileFiles scope={scope} onBack={onBack} />
      ) : (
        <DesktopFiles scope={scope} onBack={onBack} />
      )}
      <FileDialogs />
    </>
  )
}

const UnsupportedFiles = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  return (
    <div className={styles.unsupportedPage}>
      <div
        className={styles.pageTitle}
        data-tauri-drag-region={isMobile ? pageTitleBarDragRegion : undefined}
      >
        {t('tabFiles')}
        <PageWindowControls />
      </div>
      <div className={styles.unsupportedBody}>{t('filesUnsupportedBrowser')}</div>
    </div>
  )
}

const DesktopFiles = ({ scope, onBack }: { scope: FilesScope; onBack?: () => void }) => {
  const t = useTranslate()
  const title = scope === 'knowledge' ? t('discoverKnowledgeBase') : t('tabFiles')
  const collapsed = useSettings((state) => state.filesSiderCollapsed)
  return (
    <div className={styles.desktopPage}>
      {collapsed ? (
        <div className={styles.collapsedSider}>
          <div className={styles.collapsedGroup}>
            {onBack ? (
              <button
                type="button"
                className={styles.backButton}
                aria-label={t('back')}
                title={t('back')}
                onClick={onBack}
              >
                <IconChevronLeftOutline20 />
              </button>
            ) : null}
            <IconButton
              size="m"
              tone="primary"
              icon={<IconPanelLeftOutline16 />}
              tooltip={t('expandSiderbarButton')}
              tooltipPlacement="bottom"
              onClick={() => setFilesSiderCollapsed(false)}
            />
            <IconButton
              size="m"
              tone="primary"
              icon={<IconFolderOutline20 />}
              tooltip={t('filesChooseLocation')}
              tooltipPlacement="bottom"
              onClick={() => void chooseFileLocation()}
            />
          </div>
        </div>
      ) : (
        <aside className={styles.sider}>
          <div className={styles.siderTop}>
            {onBack ? (
              <button
                type="button"
                className={styles.backButton}
                aria-label={t('back')}
                title={t('back')}
                onClick={onBack}
              >
                <IconChevronLeftOutline20 />
              </button>
            ) : null}
            <div className={styles.siderTitle}>{title}</div>
            <IconButton
              size="m"
              icon={<IconPanelLeftOutline16 />}
              tooltip={t('collapseSiderbarButton')}
              tooltipPlacement="bottom"
              onClick={() => setFilesSiderCollapsed(true)}
            />
          </div>
          <FilesLocation scope={scope} />
          <FileBrowser />
          <FileActionBar variant="desktop" />
        </aside>
      )}
      <section className={styles.previewPane}>
        <FilePreview onClose={closeLocalFilePreview} />
      </section>
      <FileTopicsPanel />
    </div>
  )
}

const MobileFiles = ({ scope, onBack }: { scope: FilesScope; onBack?: () => void }) => {
  const t = useTranslate()
  const mobileView = useLocalFiles((state) => state.mobileView)
  const selected = useLocalFiles((state) => state.selected)
  const drawerOpen = useFileTopicDrawerOpen()
  const openDrawer = openFileTopicDrawer
  const closeDrawer = closeFileTopicDrawer
  const title = scope === 'knowledge' ? t('discoverKnowledgeBase') : t('tabFiles')
  // 离开文件页时收起话题抽屉，避免再次进入文件页时自动弹出
  useEffect(() => closeFileTopicDrawer, [])
  if (mobileView === 'preview' && selected) {
    return (
      <div className={styles.mobilePreviewPage}>
        <FilePreview
          onBack={closeLocalFilePreview}
          topicEntry={<MobileTopicEntry variant="header" onOpen={openDrawer} />}
        />
        {drawerOpen ? <FileTopicsDrawer onClose={closeDrawer} /> : null}
      </div>
    )
  }
  return (
    <div className={styles.mobileListPage}>
      <div className={styles.mobileHeader} data-tauri-drag-region={pageTitleBarDragRegion}>
        {onBack ? (
          <button
            type="button"
            className={styles.backButton}
            aria-label={t('back')}
            onClick={onBack}
          >
            <IconChevronLeftOutline20 />
          </button>
        ) : null}
        <div className={styles.pageTitle}>{title}</div>
        <MobileLocationControl scope={scope} />
        <PageWindowControls />
      </div>
      <MobileFilesBody />
      <MobileTopicEntry variant="floating" onOpen={openDrawer} />
      {drawerOpen ? <FileTopicsDrawer onClose={closeDrawer} /> : null}
    </div>
  )
}

/** 标题右侧的紧凑存储位置：显示位置名与切换位置菜单，设备本地未授权时提供授权入口 */
const MobileLocationControl = ({ scope }: { scope: FilesScope }) => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const permission = useLocalFiles((state) => state.permission)
  const writable = useLocalFiles((state) => state.writable)
  const remoteLocationId = useLocalFiles((state) => state.remoteLocationId)
  const remoteLocationKind = useLocalFiles((state) => state.remoteLocationKind)
  const showReadOnly = !remoteLocationId && rootName !== '' && permission === 'granted' && !writable
  return (
    <div className={styles.mobileLocation} data-tauri-drag-region="false">
      {remoteLocationKind ? (
        <span className={menuStyles.mobileLocationIcon}>
          <FileLocationKindIcon kind={remoteLocationKind} />
        </span>
      ) : null}
      <span
        className={clsx(styles.mobileLocationName, !rootName && styles.mobileLocationNameEmpty)}
        title={rootName || undefined}
      >
        {rootName || t('filesNoLocation')}
      </span>
      {showReadOnly ? (
        <span className={styles.mobileLocationReadOnly}>{t('filesReadOnly')}</span>
      ) : null}
      {!remoteLocationId && rootName && permission !== 'granted' ? (
        <button
          type="button"
          className={styles.mobileLocationButton}
          onClick={() => void authorizeFileLocation()}
        >
          {t('filesAuthorizeLocation')}
        </button>
      ) : null}
      <FileLocationMenu scope={scope}>
        {({ open, toggle }) => (
          <button
            type="button"
            className={clsx(
              styles.mobileLocationButton,
              menuStyles.mobileTrigger,
              !rootName && styles.mobileLocationButtonPrimary
            )}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={toggle}
          >
            {rootName ? t('filesChangeLocation') : t('filesChooseLocation')}
            <IconChevronDownOutline14 />
          </button>
        )}
      </FileLocationMenu>
    </div>
  )
}

/** 移动端初始化 / 未选位置 / 未授权时的提示与入口 */
const MobileFilesBody = () => {
  const t = useTranslate()
  const initialized = useLocalFiles((state) => state.initialized)
  const rootName = useLocalFiles((state) => state.rootName)
  const remoteLocationId = useLocalFiles((state) => state.remoteLocationId)
  const permission = useLocalFiles((state) => state.permission)
  const error = useLocalFiles((state) => state.error)
  if (!initialized) {
    return <div className={styles.mobileHint}>{t('filesLoading')}</div>
  }
  if (remoteLocationId) {
    if (error) {
      return (
        <div className={styles.mobileHint}>
          <span>{t(error.key, error.params)}</span>
          {permission === 'granted' ? (
            <Button variant="outlined" size="m" onClick={refreshFileDirectory}>
              {t('retry')}
            </Button>
          ) : null}
        </div>
      )
    }
    if (permission !== 'granted') {
      return (
        <div className={styles.mobileHint}>
          <span>{t('filesRemoteConnectFailed')}</span>
        </div>
      )
    }
    return <MobileBrowser />
  }
  if (!rootName) {
    return (
      <div className={styles.mobileHint}>
        <span>{error ? t(error.key, error.params) : t('filesChooseHint')}</span>
        <Button variant="primary" size="m" onClick={() => void chooseFileLocation()}>
          {t('filesChooseLocation')}
        </Button>
      </div>
    )
  }
  if (permission !== 'granted') {
    return (
      <div className={styles.mobileHint}>
        <span>{error ? t(error.key, error.params) : t('filesAuthorizeHint')}</span>
        <div className={styles.mobileHintActions}>
          <Button variant="primary" size="m" onClick={() => void authorizeFileLocation()}>
            {t('filesAuthorizeLocation')}
          </Button>
          <Button variant="outlined" size="m" onClick={() => void chooseFileLocation()}>
            {t('filesChangeLocation')}
          </Button>
        </div>
      </div>
    )
  }
  return <MobileBrowser />
}

const MobileBrowser = () => {
  const t = useTranslate()
  const path = useLocalFiles((state) => state.path)
  const entries = useLocalFiles((state) => state.entries)
  const loading = useLocalFiles((state) => state.loading)
  const error = useLocalFiles((state) => state.error)
  const sortKey = useLocalFiles((state) => state.sortKey)
  const selectionMode = useLocalFiles((state) => state.selectionMode)
  const selectedKeys = useLocalFiles((state) => state.selectedKeys)
  // 存储位置已在标题栏显示，标签行只保留「全部」（根目录）与各级子目录
  const currentLevel = path.length
  const sortOptions: { key: FileSortKey; label: string }[] = [
    { key: 'time', label: t('filesSortTime') },
    { key: 'name', label: t('filesSortName') },
    { key: 'size', label: t('filesSortSize') },
    { key: 'type', label: t('filesSortType') },
  ]

  let body: ReactNode
  if (loading) {
    body = <div className={styles.mobileBodyHint}>{t('filesLoading')}</div>
  } else if (error) {
    body = (
      <div className={styles.mobileBodyHint}>
        <span>{t(error.key, error.params)}</span>
        <Button variant="outlined" size="s" onClick={refreshFileDirectory}>
          {t('retry')}
        </Button>
      </div>
    )
  } else if (entries.length === 0) {
    body = <div className={styles.mobileBodyHint}>{t('filesEmptyFolder')}</div>
  } else {
    const selectedSet = new Set(selectedKeys)
    body = (
      <div className={styles.mobileListSection}>
        <div className={styles.mobileCount}>{t('filesItemCount', { count: entries.length })}</div>
        {entries.map((entry) => {
          const key = entryKey(entry)
          return (
            <MobileEntryRow
              key={key}
              entry={entry}
              selected={selectedSet.has(key)}
              selectionMode={selectionMode}
            />
          )
        })}
      </div>
    )
  }

  return (
    <div className={styles.mobileBrowser}>
      <div className={styles.mobileCapsules}>
        <button
          type="button"
          className={clsx(styles.mobileCapsule, currentLevel === 0 && styles.mobileCapsuleActive)}
          aria-current={currentLevel === 0 ? 'true' : undefined}
          onClick={() => goToFileDirectoryLevel(0)}
        >
          {t('filesAll')}
        </button>
        {path.map((name, index) => (
          <button
            key={`${index}:${name}`}
            type="button"
            className={clsx(
              styles.mobileCapsule,
              index + 1 === currentLevel && styles.mobileCapsuleActive
            )}
            title={name}
            aria-current={index + 1 === currentLevel ? 'true' : undefined}
            onClick={() => goToFileDirectoryLevel(index + 1)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className={styles.mobileSortBar}>
        {sortOptions.map((option) => (
          <button
            key={option.key}
            type="button"
            className={clsx(
              styles.mobileSortItem,
              sortKey === option.key && styles.mobileSortItemActive
            )}
            aria-pressed={sortKey === option.key}
            onClick={() => setFileSort(option.key)}
          >
            {option.label}
          </button>
        ))}
      </div>
      <div className={styles.mobileBody}>{body}</div>
      <FileActionBar variant="mobile" />
    </div>
  )
}

const MobileEntryRow = ({
  entry,
  selected,
  selectionMode,
}: {
  entry: FileEntry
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
      className={clsx(styles.mobileRow, selected && styles.mobileRowSelected)}
      data-entry-kind={entry.kind}
      data-entry-name={entry.name}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
        openFileEntryMenu(event.clientX, event.clientY, entry, { showReference: true })
      }}
    >
      <button type="button" className={styles.mobileRowMain} onClick={open}>
        <span
          className={clsx(
            styles.mobileRowIcon,
            entry.kind === 'directory' && styles.mobileRowIconFolder
          )}
        >
          {entry.kind === 'directory' ? (
            <IconFolderFill20 />
          ) : (
            <FileIcon ext={getExtension(entry.name)} />
          )}
        </span>
        <span className={styles.mobileRowText}>
          <span className={styles.mobileRowName}>{entry.name}</span>
          <span className={styles.mobileRowMeta}>{getEntryMetaText(entry, t)}</span>
        </span>
      </button>
      {selectionMode ? (
        <button
          type="button"
          className={clsx(styles.mobileCheck, selected && styles.mobileCheckActive)}
          aria-label={entry.name}
          aria-pressed={selected}
          onClick={() => toggleFileSelection(entry)}
        >
          {selected ? <IconCheckOutline16 /> : null}
        </button>
      ) : (
        <span className={styles.mobileRowMenu}>
          <FileEntryMenu entry={entry} showReference />
        </span>
      )}
    </div>
  )
}

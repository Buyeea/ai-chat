import clsx from 'clsx'
import { useEffect, useState, type DragEvent } from 'react'
import { useTranslate, type TranslationMessage } from '../../i18n/index.js'
import { formatSize, getExtension } from '../../services/attachments.js'
import {
  adoptDroppedDirectory,
  chooseBrowserStorageLocation,
  closeFileDialog,
  copyLocalEntries,
  createLocalDirectory,
  createLocalFile,
  deleteLocalEntries,
  entryKey,
  listFileSubdirectories,
  moveLocalEntries,
  renameLocalEntry,
  useLocalFiles,
  type FileDialog,
} from '../../services/files/localFiles.js'
import { isInvalidFileDestination } from '../../services/files/filePath.js'
import type { EntryHandle, FileEntry, LegacyFsEntry } from '../../services/files/types.js'
import { formatDateTime } from '../../utils/format.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import {
  IconChevronLeftOutline20,
  IconChevronRightOutline14,
  IconFolderFill20,
  IconFolderOutline20,
} from '../base/icons.js'
import styles from './FilesPage.module.css'

/** 文件页操作弹窗：新建、重命名、删除确认、移动/复制目标选择、详情 */
export const FileDialogs = () => {
  const dialog = useLocalFiles((state) => state.dialog)
  if (!dialog) {
    return null
  }
  switch (dialog.type) {
    case 'createFile':
    case 'createFolder':
      return <NameDialog key={dialog.type} dialog={dialog} />
    case 'rename':
      return <NameDialog key={`rename:${entryKey(dialog.entry)}`} dialog={dialog} />
    case 'delete':
      return (
        <DeleteDialog
          key={`delete:${dialog.entries.map(entryKey).join(',')}`}
          entries={dialog.entries}
        />
      )
    case 'move':
    case 'copy':
      return (
        <MoveCopyDialog
          key={`${dialog.type}:${dialog.entries.map(entryKey).join(',')}`}
          type={dialog.type}
          entries={dialog.entries}
        />
      )
    case 'details':
      return <DetailsDialog key={`details:${entryKey(dialog.entry)}`} entry={dialog.entry} />
    case 'location':
      return <LocationDialog />
    default:
      return null
  }
}

/** 拖拽项上可选的 File System Access 目录句柄与传统目录项入口 */
type DropItem = DataTransferItem & {
  getAsFileSystemHandle?: () => Promise<EntryHandle | null>
  webkitGetAsEntry?: () => LegacyFsEntry | null
}

/** 兼容弹窗：无法弹出授权确认框时，通过拖拽文件夹或浏览器内置存储选择位置 */
const LocationDialog = () => {
  const t = useTranslate()
  const busy = useLocalFiles((state) => state.busy)
  const [dragActive, setDragActive] = useState(false)
  const [error, setError] = useState<TranslationMessage | null>(null)

  // 弹窗打开期间阻止拖拽文件夹或文件到页面其他位置触发浏览器跳转
  useEffect(() => {
    const prevent = (event: Event) => event.preventDefault()
    window.addEventListener('dragover', prevent)
    window.addEventListener('drop', prevent)
    return () => {
      window.removeEventListener('dragover', prevent)
      window.removeEventListener('drop', prevent)
    }
  }, [])

  const useStorage = async () => {
    if (busy) {
      return
    }
    setError(null)
    const result = await chooseBrowserStorageLocation()
    if (result) {
      setError(result)
      return
    }
    closeFileDialog()
  }

  const onDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragActive(false)
    if (busy) {
      return
    }
    const items = Array.from(event.dataTransfer.items) as DropItem[]
    const item = items.find((entry) => entry.kind === 'file')
    if (!item) {
      setError({ key: 'filesDropFolderInvalid' })
      return
    }
    setError(null)
    // 传统入口必须在 drop 事件同步阶段读取，句柄解析失败时作为只读回退
    const legacyEntry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null
    let handle: EntryHandle | null = null
    if (item.getAsFileSystemHandle) {
      try {
        handle = await item.getAsFileSystemHandle()
      } catch {
        handle = null
      }
    }
    const directoryHandle = handle?.kind === 'directory' ? handle : null
    const legacyDirectory = legacyEntry?.isDirectory ? legacyEntry : null
    if (!directoryHandle && !legacyDirectory) {
      setError({ key: 'filesDropFolderInvalid' })
      return
    }
    try {
      const result = await adoptDroppedDirectory(directoryHandle, legacyDirectory)
      if (result) {
        setError(result)
        return
      }
      closeFileDialog()
    } catch {
      setError({ key: 'filesOperationFailed' })
    }
  }

  return (
    <Modal
      title={t('filesLocationTitle')}
      closable
      onClose={closeFileDialog}
      footer={
        <Button variant="outlined" size="m" onClick={closeFileDialog}>
          {t('close')}
        </Button>
      }
    >
      <div className={styles.locationDialog}>
        <div className={styles.dialogText}>{t('filesLocationCompatHint')}</div>
        <div
          className={clsx(styles.dropZone, dragActive && styles.dropZoneActive)}
          onDragOver={(event) => {
            event.preventDefault()
            setDragActive(true)
          }}
          onDragEnter={(event) => {
            event.preventDefault()
            setDragActive(true)
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={(event) => void onDrop(event)}
        >
          <span className={styles.dropZoneIcon}>
            <IconFolderFill20 />
          </span>
          <span className={styles.dropZoneTitle}>{t('filesDropFolder')}</span>
          <span className={styles.dropZoneHint}>{t('filesDropFolderHint')}</span>
        </div>
        <Button variant="primary" size="m" block disabled={busy} onClick={() => void useStorage()}>
          {t('filesUseBrowserStorage')}
        </Button>
        <div className={styles.locationDialogNote}>{t('filesBrowserStorageHint')}</div>
        {error ? <div className={styles.dialogError}>{t(error.key, error.params)}</div> : null}
      </div>
    </Modal>
  )
}

const NameDialog = ({
  dialog,
}: {
  dialog: Extract<FileDialog, { type: 'createFile' | 'createFolder' | 'rename' }>
}) => {
  const t = useTranslate()
  const busy = useLocalFiles((state) => state.busy)
  const [value, setValue] = useState(dialog.type === 'rename' ? dialog.entry.name : '')
  const [error, setError] = useState<TranslationMessage | null>(null)
  const title =
    dialog.type === 'createFile'
      ? t('filesCreateFileTitle')
      : dialog.type === 'createFolder'
        ? t('filesCreateFolderTitle')
        : t('filesRenameTitle')
  const actionLabel = dialog.type === 'rename' ? t('filesSaveAction') : t('filesCreateAction')

  const close = () => {
    if (!busy) {
      closeFileDialog()
    }
  }

  const submit = async () => {
    if (busy) {
      return
    }
    const result =
      dialog.type === 'createFile'
        ? await createLocalFile(value)
        : dialog.type === 'createFolder'
          ? await createLocalDirectory(value)
          : await renameLocalEntry(dialog.entry, value)
    if (result) {
      setError(result)
      return
    }
    closeFileDialog()
  }

  return (
    <Modal
      title={title}
      closable
      onClose={close}
      footer={
        <>
          <Button variant="outlined" size="m" disabled={busy} onClick={close}>
            {t('cancel')}
          </Button>
          <Button variant="primary" size="m" disabled={busy} onClick={() => void submit()}>
            {actionLabel}
          </Button>
        </>
      }
    >
      <input
        className={styles.dialogInput}
        value={value}
        placeholder={t('filesNamePlaceholder')}
        autoFocus
        onFocus={(event) => {
          if (dialog.type === 'rename') {
            event.target.select()
          }
        }}
        onChange={(event) => {
          setValue(event.target.value)
          setError(null)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void submit()
          }
        }}
      />
      {error ? <div className={styles.dialogError}>{t(error.key, error.params)}</div> : null}
    </Modal>
  )
}

const DeleteDialog = ({ entries }: { entries: FileEntry[] }) => {
  const t = useTranslate()
  const busy = useLocalFiles((state) => state.busy)
  const [error, setError] = useState<TranslationMessage | null>(null)

  const close = () => {
    if (!busy) {
      closeFileDialog()
    }
  }

  const confirm = async () => {
    if (busy) {
      return
    }
    const result = await deleteLocalEntries(entries)
    if (result) {
      setError(result)
      return
    }
    closeFileDialog()
  }

  const description =
    entries.length === 1 && entries[0]
      ? t('filesDeleteDescriptionOne', { name: entries[0].name })
      : t('filesDeleteDescription', { count: entries.length })

  return (
    <Modal
      title={t('filesDeleteTitle')}
      onClose={close}
      footer={
        <>
          <Button variant="outlined" size="m" autoFocus disabled={busy} onClick={close}>
            {t('cancel')}
          </Button>
          <Button variant="danger" size="m" disabled={busy} onClick={() => void confirm()}>
            {t('delete')}
          </Button>
        </>
      }
    >
      <div className={styles.dialogText}>{description}</div>
      {error ? <div className={styles.dialogError}>{t(error.key, error.params)}</div> : null}
    </Modal>
  )
}

const MoveCopyDialog = ({ type, entries }: { type: 'move' | 'copy'; entries: FileEntry[] }) => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const sourcePath = useLocalFiles((state) => state.path)
  const busy = useLocalFiles((state) => state.busy)
  const [targetPath, setTargetPath] = useState<string[]>(() => useLocalFiles.getState().path)
  const [folders, setFolders] = useState<string[] | null>(null)
  const [error, setError] = useState<TranslationMessage | null>(null)
  const invalid = isInvalidFileDestination(entries, sourcePath, targetPath, type)

  useEffect(() => {
    let active = true
    setFolders(null)
    void listFileSubdirectories(targetPath).then((names) => {
      if (active) {
        setFolders(names)
      }
    })
    return () => {
      active = false
    }
  }, [targetPath])

  const close = () => {
    if (!busy) {
      closeFileDialog()
    }
  }

  const confirm = async () => {
    if (busy || invalid) {
      return
    }
    const result =
      type === 'move'
        ? await moveLocalEntries(entries, targetPath)
        : await copyLocalEntries(entries, targetPath)
    if (result) {
      setError(result)
      return
    }
    closeFileDialog()
  }

  const locationText = [rootName, ...targetPath].filter(Boolean).join(' / ')

  return (
    <Modal
      title={t(type === 'move' ? 'filesMoveTitle' : 'filesCopyTitle')}
      closable
      onClose={close}
      footer={
        <>
          <Button variant="outlined" size="m" disabled={busy} onClick={close}>
            {t('cancel')}
          </Button>
          <Button
            variant="primary"
            size="m"
            disabled={busy || invalid}
            onClick={() => void confirm()}
          >
            {t(type === 'move' ? 'filesMoveAction' : 'filesCopyAction')}
          </Button>
        </>
      }
    >
      <div className={styles.dialogPath}>
        {targetPath.length > 0 ? (
          <IconButton
            size="xs"
            icon={<IconChevronLeftOutline20 />}
            tooltip={t('filesGoUp')}
            tooltipPlacement="bottom"
            onClick={() => {
              setTargetPath((current) => current.slice(0, -1))
              setError(null)
            }}
          />
        ) : null}
        <span className={styles.dialogPathText} title={locationText}>
          {locationText}
        </span>
      </div>
      <div className={styles.dialogFolderList}>
        {folders === null ? (
          <div className={styles.dialogHint}>{t('filesLoading')}</div>
        ) : folders.length === 0 ? (
          <div className={styles.dialogHint}>{t('filesNoSubfolders')}</div>
        ) : (
          folders.map((name) => (
            <button
              key={name}
              type="button"
              className={styles.dialogFolder}
              onClick={() => {
                setTargetPath((current) => [...current, name])
                setError(null)
              }}
            >
              <span className={styles.dialogFolderIcon}>
                <IconFolderOutline20 />
              </span>
              <span className={styles.dialogFolderName}>{name}</span>
              <span className={styles.dialogFolderArrow}>
                <IconChevronRightOutline14 />
              </span>
            </button>
          ))
        )}
      </div>
      {invalid ? <div className={styles.dialogError}>{t('filesDestinationInvalid')}</div> : null}
      {error ? <div className={styles.dialogError}>{t(error.key, error.params)}</div> : null}
    </Modal>
  )
}

const DetailsDialog = ({ entry }: { entry: FileEntry }) => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const path = useLocalFiles((state) => state.path)
  const liveEntry = useLocalFiles((state) => {
    const found = state.entries.find((item) => entryKey(item) === entryKey(entry))
    return found ?? entry
  })
  const ext = getExtension(liveEntry.name)
  const typeLabel =
    liveEntry.kind === 'directory'
      ? t('filesDetailsFolderType')
      : [t('filesDetailsFileType'), ext].filter(Boolean).join(' · ')
  const location = [rootName, ...path].filter(Boolean).join(' / ')
  const rows: { label: string; value: string }[] = [
    { label: t('filesDetailsName'), value: liveEntry.name },
    { label: t('filesDetailsType'), value: typeLabel },
    { label: t('filesDetailsLocation'), value: location || '—' },
    liveEntry.kind === 'directory'
      ? {
          label: t('filesDetailsItems'),
          value:
            liveEntry.childCount === undefined
              ? '—'
              : t('filesItemCount', { count: liveEntry.childCount }),
        }
      : {
          label: t('filesDetailsSize'),
          value: liveEntry.size === undefined ? '—' : formatSize(liveEntry.size),
        },
    {
      label: t('filesDetailsModified'),
      value:
        liveEntry.modifiedAt === undefined ? '—' : (formatDateTime(liveEntry.modifiedAt) ?? '—'),
    },
  ]

  return (
    <Modal
      title={t('filesDetailsTitle')}
      closable
      onClose={closeFileDialog}
      footer={
        <Button variant="primary" size="m" onClick={closeFileDialog}>
          {t('close')}
        </Button>
      }
    >
      <div className={styles.detailsList}>
        {rows.map((row) => (
          <div key={row.label} className={styles.detailsRow}>
            <span className={styles.detailsLabel}>{row.label}</span>
            <span className={styles.detailsValue}>{row.value}</span>
          </div>
        ))}
      </div>
    </Modal>
  )
}

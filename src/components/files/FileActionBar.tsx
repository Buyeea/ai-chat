import clsx from 'clsx'
import { useRef, type ReactNode } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  enterFileSelectionMode,
  exitFileSelectionMode,
  getSelectedFileEntries,
  openFileDialog,
  uploadLocalFiles,
  useLocalFiles,
} from '../../services/files/localFiles.js'
import { showToast } from '../base/toastState.js'
import {
  IconCloseOutline16,
  IconCopyOutline16,
  IconFilePlusOutline20,
  IconFolderPlusOutline20,
  IconMoveOutline16,
  IconMultiSelectOutline20,
  IconTrashOutline16,
  IconUploadCloudOutline20,
} from '../base/icons.js'
import styles from './FilesPage.module.css'

const ActionButton = ({
  label,
  icon,
  danger = false,
  disabled = false,
  onClick,
}: {
  label: string
  icon: ReactNode
  danger?: boolean
  disabled?: boolean
  onClick: () => void
}) => (
  <button
    type="button"
    className={clsx(styles.actionItem, danger && styles.actionItemDanger)}
    disabled={disabled}
    onClick={onClick}
  >
    <span className={styles.actionIcon}>{icon}</span>
    <span className={styles.actionLabel}>{label}</span>
  </button>
)

/** 文件操作栏：普通模式为上传/新建文件/新建文件夹/多选，多选模式为退出/移动/复制/删除 */
export const FileActionBar = ({ variant }: { variant: 'mobile' | 'desktop' }) => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const permission = useLocalFiles((state) => state.permission)
  const writable = useLocalFiles((state) => state.writable)
  const entries = useLocalFiles((state) => state.entries)
  const selectionMode = useLocalFiles((state) => state.selectionMode)
  const selectedCount = useLocalFiles((state) => state.selectedKeys.length)
  const busy = useLocalFiles((state) => state.busy)
  const inputRef = useRef<HTMLInputElement>(null)
  // 只读位置（如无写权限的拖拽文件夹）不显示写入类操作
  const canBrowse = rootName !== '' && permission === 'granted' && writable

  if (!canBrowse) {
    return null
  }

  const onPickFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) {
      return
    }
    const result = await uploadLocalFiles(Array.from(files))
    if (result) {
      showToast({ ...result, type: 'error' })
    }
  }

  const openSelectedDialog = (type: 'move' | 'copy' | 'delete') => {
    const selected = getSelectedFileEntries()
    if (selected.length === 0) {
      return
    }
    openFileDialog({ type, entries: selected })
  }

  const hasSelection = selectedCount > 0

  return (
    <div
      role="toolbar"
      className={clsx(styles.actionBar, variant === 'mobile' && styles.actionBarMobile)}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const files = event.target.files
          event.target.value = ''
          void onPickFiles(files)
        }}
      />
      {selectionMode ? (
        <>
          <ActionButton
            label={t('filesExitSelection')}
            icon={<IconCloseOutline16 />}
            onClick={exitFileSelectionMode}
          />
          <ActionButton
            label={t('filesMove')}
            icon={<IconMoveOutline16 />}
            disabled={!hasSelection || busy}
            onClick={() => openSelectedDialog('move')}
          />
          <ActionButton
            label={t('filesCopy')}
            icon={<IconCopyOutline16 />}
            disabled={!hasSelection || busy}
            onClick={() => openSelectedDialog('copy')}
          />
          <ActionButton
            label={t('delete')}
            icon={<IconTrashOutline16 />}
            danger
            disabled={!hasSelection || busy}
            onClick={() => openSelectedDialog('delete')}
          />
        </>
      ) : (
        <>
          <ActionButton
            label={t('filesUpload')}
            icon={<IconUploadCloudOutline20 />}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          />
          <ActionButton
            label={t('filesNewFile')}
            icon={<IconFilePlusOutline20 />}
            disabled={busy}
            onClick={() => openFileDialog({ type: 'createFile' })}
          />
          <ActionButton
            label={t('filesNewFolder')}
            icon={<IconFolderPlusOutline20 />}
            disabled={busy}
            onClick={() => openFileDialog({ type: 'createFolder' })}
          />
          <ActionButton
            label={t('filesMultiSelect')}
            icon={<IconMultiSelectOutline20 />}
            disabled={entries.length === 0 || busy}
            onClick={enterFileSelectionMode}
          />
        </>
      )}
    </div>
  )
}

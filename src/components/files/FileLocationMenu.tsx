import clsx from 'clsx'
import { useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import {
  addLocalFileLocation,
  chooseLocalFileLocation,
  removeLocalFileLocation,
  selectLocalFileLocation,
  selectRemoteFileLocation,
  useLocalFiles,
} from '../../services/files/localFiles.js'
import {
  localLocationDisplayName,
  useLocalLocations,
  type LocalLocationEntry,
} from '../../services/files/localLocations.js'
import {
  FILE_LOCATION_KIND_LABEL_KEYS,
  removeFileLocation,
  useFileLocations,
  type FileLocationConfig,
  type RemoteLocationKind,
} from '../../services/files/remoteLocations.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import { Button } from '../base/Button.js'
import {
  IconCheckOutline16,
  IconChevronRightOutline14,
  IconEditOutline16,
  IconFolderOutline20,
  IconPlusOutline16,
  IconTrashOutline16,
} from '../base/icons.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { FileLocationKindIcon } from './FileLocationKindIcon.js'
import { StorageConfigDialog } from './StorageConfigDialog.js'
import styles from './FileLocationMenu.module.css'

/** 新增存储子菜单的选项：设备本地与三种远程存储 */
type AddStorageKind = 'local' | RemoteLocationKind
const ADD_STORAGE_KINDS: AddStorageKind[] = ['local', 's3', 'ssh', 'webdav']

type EditorState = { kind: RemoteLocationKind; config?: FileLocationConfig }

/** 文件存储位置切换菜单：设备本地与已添加的远程存储统一展示，新增存储含设备本地与 S3 / SSH / WebDAV */
export const FileLocationMenu = ({
  children,
  align = 'end',
}: {
  children: (props: { open: boolean; toggle: () => void }) => ReactNode
  align?: 'start' | 'end'
}) => {
  const t = useTranslate()
  const locations = useFileLocations((state) => state.locations)
  const localLocations = useLocalLocations((state) => state.locations)
  const remoteLocationId = useLocalFiles((state) => state.remoteLocationId)
  const activeLocalKey = useLocalFiles((state) => state.activeLocalKey)
  const rootName = useLocalFiles((state) => state.rootName)
  const [open, setOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [deleting, setDeleting] = useState<FileLocationConfig | null>(null)
  const [deletingLocal, setDeletingLocal] = useState<LocalLocationEntry | null>(null)
  const close = () => setOpen(false)
  const { anchorRef, floatingRef, position } = useAnchoredPosition<HTMLSpanElement, HTMLDivElement>(
    open,
    { align, alignOffset: align === 'start' ? -5 : 5, offset: 4 }
  )
  useDismiss(open, [anchorRef, floatingRef], close)

  // 菜单收起时重置「新增存储」的展开状态，下次打开保持简洁
  useEffect(() => {
    if (!open) {
      setAddOpen(false)
    }
  }, [open])

  const selectLocal = (key: string) => {
    close()
    void selectLocalFileLocation(key)
  }

  const selectPlaceholder = () => {
    close()
    void chooseLocalFileLocation()
  }

  const selectRemote = (config: FileLocationConfig) => {
    close()
    selectRemoteFileLocation(config)
  }

  const addStorage = (kind: AddStorageKind) => {
    close()
    if (kind === 'local') {
      void addLocalFileLocation()
      return
    }
    setEditor({ kind })
  }

  const editStorage = (config: FileLocationConfig) => {
    close()
    setEditor({ kind: config.kind, config })
  }

  const deleteStorage = (config: FileLocationConfig) => {
    close()
    setDeleting(config)
  }

  const confirmDelete = () => {
    if (!deleting) {
      return
    }
    removeFileLocation(deleting.id)
    showToast({ key: 'filesStorageDeleted' })
    setDeleting(null)
  }

  const deleteLocal = (entry: LocalLocationEntry) => {
    close()
    setDeletingLocal(entry)
  }

  const confirmDeleteLocal = () => {
    if (!deletingLocal) {
      return
    }
    void removeLocalFileLocation(deletingLocal.key)
    showToast({ key: 'filesLocalLocationDeleted' })
    setDeletingLocal(null)
  }

  return (
    <>
      <span ref={anchorRef} className={styles.anchor}>
        {children({ open, toggle: () => setOpen((value) => !value) })}
      </span>
      {open
        ? createPortal(
            <div
              ref={floatingRef}
              className={styles.menu}
              style={position ?? undefined}
              role="menu"
              onClick={(event) => event.stopPropagation()}
            >
              <div className={styles.sectionLabel}>{t('filesStorageLocation')}</div>
              {localLocations.length === 0 ? (
                <div className={clsx(styles.storageRow, !remoteLocationId && styles.itemActive)}>
                  <button
                    type="button"
                    role="menuitem"
                    className={styles.storageMain}
                    onClick={selectPlaceholder}
                  >
                    <span className={styles.itemIcon}>
                      <IconFolderOutline20 />
                    </span>
                    <span className={styles.storageText}>
                      <span className={styles.storageName}>{rootName || t('filesNoLocation')}</span>
                      <span className={styles.storageKind}>{t('filesDeviceLocal')}</span>
                    </span>
                    {!remoteLocationId ? (
                      <span className={styles.check}>
                        <IconCheckOutline16 />
                      </span>
                    ) : null}
                  </button>
                </div>
              ) : (
                localLocations.map((entry) => {
                  const active = !remoteLocationId && activeLocalKey === entry.key
                  return (
                    <div
                      key={entry.key}
                      className={clsx(styles.storageRow, active && styles.itemActive)}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        className={styles.storageMain}
                        onClick={() => selectLocal(entry.key)}
                      >
                        <span className={styles.itemIcon}>
                          <IconFolderOutline20 />
                        </span>
                        <span className={styles.storageText}>
                          <span className={styles.storageName}>
                            {localLocationDisplayName(entry)}
                          </span>
                          <span className={styles.storageKind}>{t('filesDeviceLocal')}</span>
                        </span>
                        {active ? (
                          <span className={styles.check}>
                            <IconCheckOutline16 />
                          </span>
                        ) : null}
                      </button>
                      <span className={styles.storageActions}>
                        <button
                          type="button"
                          className={styles.actionButton}
                          aria-label={t('filesLocalLocationDelete')}
                          title={t('filesLocalLocationDelete')}
                          onClick={() => deleteLocal(entry)}
                        >
                          <IconTrashOutline16 />
                        </button>
                      </span>
                    </div>
                  )
                })
              )}

              {locations.map((config) => {
                const active = remoteLocationId === config.id
                return (
                  <div
                    key={config.id}
                    className={clsx(styles.storageRow, active && styles.itemActive)}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className={styles.storageMain}
                      onClick={() => selectRemote(config)}
                    >
                      <span className={styles.itemIcon}>
                        <FileLocationKindIcon kind={config.kind} />
                      </span>
                      <span className={styles.storageText}>
                        <span className={styles.storageName}>{config.name}</span>
                        <span className={styles.storageKind}>
                          {t(FILE_LOCATION_KIND_LABEL_KEYS[config.kind])}
                        </span>
                      </span>
                      {active ? (
                        <span className={styles.check}>
                          <IconCheckOutline16 />
                        </span>
                      ) : null}
                    </button>
                    <span className={styles.storageActions}>
                      <button
                        type="button"
                        className={styles.actionButton}
                        aria-label={t('filesStorageEdit')}
                        title={t('filesStorageEdit')}
                        onClick={() => editStorage(config)}
                      >
                        <IconEditOutline16 />
                      </button>
                      <button
                        type="button"
                        className={styles.actionButton}
                        aria-label={t('filesStorageDelete')}
                        title={t('filesStorageDelete')}
                        onClick={() => deleteStorage(config)}
                      >
                        <IconTrashOutline16 />
                      </button>
                    </span>
                  </div>
                )
              })}

              <div className={styles.divider} />
              <button
                type="button"
                className={styles.item}
                aria-expanded={addOpen}
                onClick={() => setAddOpen((value) => !value)}
              >
                <span className={styles.itemIcon}>
                  <IconPlusOutline16 />
                </span>
                <span className={styles.itemLabel}>{t('filesAddStorage')}</span>
                <span className={clsx(styles.chevron, addOpen && styles.chevronOpen)}>
                  <IconChevronRightOutline14 />
                </span>
              </button>
              {addOpen ? (
                <div className={styles.submenu}>
                  {ADD_STORAGE_KINDS.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      role="menuitem"
                      className={styles.item}
                      onClick={() => addStorage(kind)}
                    >
                      <span className={styles.itemIcon}>
                        {kind === 'local' ? (
                          <IconFolderOutline20 />
                        ) : (
                          <FileLocationKindIcon kind={kind} />
                        )}
                      </span>
                      <span className={styles.itemLabel}>
                        {kind === 'local'
                          ? t('filesDeviceLocal')
                          : t(FILE_LOCATION_KIND_LABEL_KEYS[kind])}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>,
            document.body
          )
        : null}
      {editor ? (
        <StorageConfigDialog
          key={`${editor.kind}:${editor.config?.id ?? 'new'}`}
          kind={editor.kind}
          config={editor.config}
          onClose={() => setEditor(null)}
        />
      ) : null}
      {deletingLocal ? (
        <Modal
          title={t('filesLocalLocationDeleteTitle')}
          onClose={() => setDeletingLocal(null)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setDeletingLocal(null)}>
                {t('cancel')}
              </Button>
              <Button variant="danger" size="m" onClick={confirmDeleteLocal}>
                {t('delete')}
              </Button>
            </>
          }
        >
          <div className={styles.deleteText}>
            {t('filesLocalLocationDeleteDescription', {
              name: localLocationDisplayName(deletingLocal),
            })}
          </div>
        </Modal>
      ) : null}
      {deleting ? (
        <Modal
          title={t('filesStorageDeleteTitle')}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <Button variant="outlined" size="m" onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button variant="danger" size="m" onClick={confirmDelete}>
                {t('delete')}
              </Button>
            </>
          }
        >
          <div className={styles.deleteText}>
            {t('filesStorageDeleteDescription', { name: deleting.name })}
          </div>
        </Modal>
      ) : null}
    </>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { getExtension } from '../../services/attachments.js'
import { listLocalDirectory, useLocalFiles } from '../../services/files/localFiles.js'
import { getPreviewKind } from '../../services/files/preview.js'
import type { FileEntry, FileHandle } from '../../services/files/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import {
  IconChevronLeftOutline20,
  IconChevronRightOutline14,
  IconFolderOutline20,
} from '../base/icons.js'
import { FileIcon } from './FileIcon.js'
import styles from './InsertFileDialog.module.css'

/** 插入资源类型：图片只列图片文件，文件列其余文件 */
export type InsertFileMode = 'image' | 'file'

/** 选择结果：相对存储位置根目录的完整路径与文件句柄 */
export type InsertFileSelection = {
  path: string[]
  name: string
  handle: FileHandle
}

/** 应用内文件选择器：从存储位置根目录浏览已有文件，供格式栏插入图片 / 文件使用 */
export const InsertFileDialog = ({
  mode,
  onClose,
  onSelect,
}: {
  mode: InsertFileMode
  onClose: () => void
  onSelect: (selection: InsertFileSelection) => void
}) => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const [path, setPath] = useState<string[]>([])
  const [entries, setEntries] = useState<FileEntry[] | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [revision, setRevision] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    rootRef.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    let active = true
    setStatus('loading')
    listLocalDirectory(path)
      .then((result) => {
        if (!active) {
          return
        }
        setEntries(result)
        setStatus(result ? 'ready' : 'error')
      })
      .catch(() => {
        if (!active) {
          return
        }
        setEntries(null)
        setStatus('error')
      })
    return () => {
      active = false
    }
  }, [path, revision])

  const visible = useMemo(() => {
    if (!entries) {
      return []
    }
    return entries.filter((entry) => {
      if (entry.kind === 'directory') {
        return true
      }
      const isImage = getPreviewKind(entry.name) === 'image'
      return mode === 'image' ? isImage : !isImage
    })
  }, [entries, mode])

  const crumbs = [rootName || '/', ...path].join(' / ')
  const title = mode === 'image' ? t('filesInsertImageTitle') : t('filesInsertFileTitle')

  return (
    <Modal
      title={title}
      closable
      onClose={onClose}
      footer={
        <Button variant="outlined" size="m" onClick={onClose}>
          {t('cancel')}
        </Button>
      }
    >
      <div ref={rootRef} className={styles.body} tabIndex={-1}>
        <div className={styles.nav}>
          <IconButton
            size="m"
            tone="primary"
            icon={<IconChevronLeftOutline20 />}
            tooltip={t('filesGoUp')}
            disabled={path.length === 0}
            onClick={() => setPath((prev) => prev.slice(0, -1))}
          />
          <span className={styles.path} title={crumbs}>
            {crumbs}
          </span>
          {status === 'error' ? (
            <Button variant="outlined" size="s" onClick={() => setRevision((value) => value + 1)}>
              {t('filesRefresh')}
            </Button>
          ) : null}
        </div>
        <div className={styles.list}>
          {status === 'loading' ? <div className={styles.hint}>{t('filesLoading')}</div> : null}
          {status === 'error' ? <div className={styles.hint}>{t('filesLoadFailed')}</div> : null}
          {status === 'ready' && visible.length === 0 ? (
            <div className={styles.hint}>
              {mode === 'image' ? t('filesInsertEmptyImage') : t('filesInsertEmptyFile')}
            </div>
          ) : null}
          {status === 'ready'
            ? visible.map((entry) => (
                <button
                  key={`${entry.kind}:${entry.name}`}
                  type="button"
                  className={styles.row}
                  title={entry.name}
                  onClick={() => {
                    if (entry.kind === 'directory') {
                      setPath((prev) => [...prev, entry.name])
                      return
                    }
                    onSelect({
                      path: [...path, entry.name],
                      name: entry.name,
                      handle: entry.handle,
                    })
                  }}
                >
                  <span className={styles.rowIcon}>
                    {entry.kind === 'directory' ? (
                      <IconFolderOutline20 />
                    ) : (
                      <FileIcon ext={getExtension(entry.name)} />
                    )}
                  </span>
                  <span className={styles.rowName}>{entry.name}</span>
                  {entry.kind === 'directory' ? (
                    <span className={styles.rowArrow}>
                      <IconChevronRightOutline14 />
                    </span>
                  ) : null}
                </button>
              ))
            : null}
        </div>
      </div>
    </Modal>
  )
}

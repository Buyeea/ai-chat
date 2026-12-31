import { useEffect, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { isValidFileName } from '../../services/files/fileOps.js'
import {
  listWorkspaceSubdirectories,
  saveReplyToWorkspace,
} from '../../services/files/workspaceSave.js'
import type { TopicFileLink } from '../../services/topic/types.js'
import { useTopicStore } from '../../services/topic/store.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { IconFolderOutline20, IconSaveOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import styles from './SaveToWorkspace.module.css'

const pad = (value: number) => String(value).padStart(2, '0')

/** 默认文件名：回复-年月日-时分秒.md */
const defaultFileName = () => {
  const now = new Date()
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `回复-${date}-${time}.md`
}

const SaveToWorkspaceDialog = ({
  link,
  text,
  onClose,
}: {
  link: TopicFileLink
  text: string
  onClose: () => void
}) => {
  const t = useTranslate()
  const [name, setName] = useState(defaultFileName)
  const [path, setPath] = useState<string[]>([])
  const [folders, setFolders] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void listWorkspaceSubdirectories(link, path).then((items) => {
      if (!cancelled) {
        setFolders(items)
        setLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [link, path])

  const submit = async () => {
    const trimmed = name.trim()
    if (!isValidFileName(trimmed)) {
      showToast({ key: 'saveToWorkspaceInvalidName', type: 'error' })
      return
    }
    setSaving(true)
    try {
      const result = await saveReplyToWorkspace(link, path, trimmed, text)
      if (result.ok) {
        showToast({ key: 'saveToWorkspaceSuccess', params: { name: result.name } })
        onClose()
      } else {
        showToast({ ...result.message, type: 'error' })
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title={t('saveToWorkspaceTitle')}
      onClose={() => {
        if (!saving) {
          onClose()
        }
      }}
      footer={
        <>
          <Button variant="outlined" disabled={saving} onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button variant="primary" disabled={saving} onClick={() => void submit()}>
            {t('saveToWorkspaceConfirm')}
          </Button>
        </>
      }
    >
      <div className={styles.body}>
        <label className={styles.field}>
          <span className={styles.label}>{t('saveToWorkspaceFileName')}</span>
          <input
            className={styles.input}
            value={name}
            autoFocus
            onFocus={(event) => event.target.select()}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void submit()
              }
            }}
          />
        </label>
        <div className={styles.field}>
          <span className={styles.label}>{t('saveToWorkspaceDirectory')}</span>
          <div className={styles.crumbs}>
            <button
              type="button"
              className={path.length === 0 ? styles.crumbCurrent : styles.crumb}
              onClick={() => setPath([])}
            >
              {t('saveToWorkspaceRoot')}
            </button>
            {path.map((segment, index) => (
              <span key={`${index}:${segment}`} className={styles.crumbGroup}>
                <span className={styles.separator}>/</span>
                <button
                  type="button"
                  className={index === path.length - 1 ? styles.crumbCurrent : styles.crumb}
                  onClick={() => setPath(path.slice(0, index + 1))}
                >
                  {segment}
                </button>
              </span>
            ))}
          </div>
          {path.length > 0 ? (
            <button
              type="button"
              className={styles.upButton}
              onClick={() => setPath(path.slice(0, -1))}
            >
              {t('saveToWorkspaceParent')}
            </button>
          ) : null}
          <div className={styles.folderList}>
            {loading ? (
              <div className={styles.empty}>{t('filesLoading')}</div>
            ) : folders.length === 0 ? (
              <div className={styles.empty}>{t('saveToWorkspaceEmptyFolder')}</div>
            ) : (
              folders.map((folder) => (
                <button
                  key={folder}
                  type="button"
                  className={styles.folderRow}
                  onClick={() => setPath([...path, folder])}
                >
                  <IconFolderOutline20 />
                  <span className={styles.folderName}>{folder}</span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}

/** 助手回复操作：为工作区话题提供“保存到工作区”，仅工作区关联的话题显示 */
export const SaveToWorkspaceButton = ({ topicId, text }: { topicId: string; text: string }) => {
  const t = useTranslate()
  const link = useTopicStore(
    (state) =>
      (Object.hasOwn(state.topicCache, topicId)
        ? state.topicCache[topicId]?.fileLink
        : undefined) ?? state.topics.find((topic) => topic.id === topicId)?.fileLink
  )
  const [open, setOpen] = useState(false)
  if (!link || link.scope !== 'workspace' || !text) {
    return null
  }
  return (
    <>
      <IconButton
        icon={<IconSaveOutline16 />}
        tooltip={t('saveToWorkspace')}
        tooltipPlacement="bottom"
        onClick={() => setOpen(true)}
      />
      {open ? (
        <SaveToWorkspaceDialog link={link} text={text} onClose={() => setOpen(false)} />
      ) : null}
    </>
  )
}

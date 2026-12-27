import clsx from 'clsx'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { useLocalFiles } from '../../services/files/localFiles.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import {
  IconChevronDownOutline14,
  IconCloseOutline16,
  IconLinkOutline16,
  IconPlusOutline16,
  IconTopicOutline20,
} from '../base/icons.js'
import {
  FileChatBody,
  FileSessionDeleteButton,
  FileSessionRenameButton,
  SessionRenameInput,
  useFileScopeLink,
  useFileSessionSelection,
  useLinkedSessions,
} from './FileChat.js'
import styles from './FileSessions.module.css'

/** 移动端文件列表页 / 预览页的对话入口：显示关联对话数量，点击打开底部抽屉 */
export const MobileChatEntry = ({
  variant,
  onOpen,
}: {
  variant: 'floating' | 'header'
  onOpen: () => void
}) => {
  const t = useTranslate()
  const locationId = useLocalFiles((state) => state.locationId)
  const selected = useLocalFiles((state) => state.selected)
  const mobileView = useLocalFiles((state) => state.mobileView)
  const scope = useFileScopeLink(mobileView === 'preview' && selected !== null)
  const linked = useLinkedSessions(scope)
  if (!locationId) {
    return null
  }
  const label = linked.length > 0 ? `${t('filesChatOpen')} (${linked.length})` : t('filesChatOpen')
  return (
    <button
      type="button"
      className={clsx(variant === 'floating' ? styles.chatFab : styles.chatHeaderButton)}
      aria-label={label}
      title={label}
      onClick={onOpen}
    >
      <IconTopicOutline20 />
      {linked.length > 0 ? <span className={styles.chatBadge}>{linked.length}</span> : null}
    </button>
  )
}

/** 移动端底部抽屉对话页：标题栏显示当前对话并提供切换对话与新建对话 */
export const FileSessionsDrawer = ({ onClose }: { onClose: () => void }) => {
  const t = useTranslate()
  const selected = useLocalFiles((state) => state.selected)
  const mobileView = useLocalFiles((state) => state.mobileView)
  const scope = useFileScopeLink(mobileView === 'preview' && selected !== null)
  const { linked, selectedId, select } = useFileSessionSelection(scope)
  const current = linked.find((session) => session.id === selectedId)
  const title = selectedId === null ? t('untitledChat') : current?.title || t('untitledChat')
  const [renamingId, setRenamingId] = useState<string | null>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div className={styles.drawerOverlay} role="dialog" aria-modal="true" aria-label={title}>
      <div className={styles.drawerBackdrop} onClick={onClose} />
      <div className={styles.drawerSheet}>
        <div className={styles.drawerHeader}>
          <IconButton
            size="xl"
            tone="primary"
            icon={<IconCloseOutline16 />}
            tooltip={t('close')}
            onClick={onClose}
          />
          {current && renamingId === current.id ? (
            <SessionRenameInput
              session={current}
              className={styles.drawerTitleInput}
              onDone={() => setRenamingId(null)}
            />
          ) : (
            <div className={styles.drawerTitle}>{title}</div>
          )}
          {current && renamingId !== current.id ? (
            <FileSessionRenameButton
              session={current}
              size="m"
              onRename={() => setRenamingId(current.id)}
            />
          ) : null}
          <FileSessionDeleteButton session={current} size="m" />
          <Menu
            align="end"
            options={[
              {
                key: 'new',
                label: t('newChat'),
                icon: <IconPlusOutline16 />,
                onSelect: () => select(null),
              },
              ...linked.map((session) => ({
                key: session.id,
                label: session.title || t('untitledChat'),
                icon: <IconLinkOutline16 />,
                onSelect: () => select(session.id),
              })),
            ]}
          >
            {({ toggle }) => (
              <button type="button" className={styles.switchButton} onClick={toggle}>
                {t('filesChatSwitch')}
                <IconChevronDownOutline14 />
              </button>
            )}
          </Menu>
        </div>
        <FileChatBody
          scope={scope}
          sessionId={selectedId}
          linkedCount={linked.length}
          onCreated={select}
        />
      </div>
    </div>,
    document.body
  )
}

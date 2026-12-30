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
  FileTopicBody,
  FileTopicDeleteButton,
  FileTopicRenameButton,
  TopicRenameInput,
  useFileScopeLink,
  useFileTopicSelection,
  useLinkedTopics,
} from './FileTopic.js'
import styles from './FileTopics.module.css'

/** 移动端文件列表页 / 预览页的话题入口：显示关联话题数量，点击打开底部抽屉 */
export const MobileTopicEntry = ({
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
  const linked = useLinkedTopics(scope)
  if (!locationId) {
    return null
  }
  const label =
    linked.length > 0 ? `${t('filesTopicOpen')} (${linked.length})` : t('filesTopicOpen')
  return (
    <button
      type="button"
      className={clsx(variant === 'floating' ? styles.topicFab : styles.topicHeaderButton)}
      aria-label={label}
      title={label}
      onClick={onOpen}
    >
      <IconTopicOutline20 />
      {linked.length > 0 ? <span className={styles.topicBadge}>{linked.length}</span> : null}
    </button>
  )
}

/** 移动端底部抽屉话题页：标题栏显示当前话题并提供切换话题与新建话题 */
export const FileTopicsDrawer = ({ onClose }: { onClose: () => void }) => {
  const t = useTranslate()
  const selected = useLocalFiles((state) => state.selected)
  const mobileView = useLocalFiles((state) => state.mobileView)
  const scope = useFileScopeLink(mobileView === 'preview' && selected !== null)
  const { linked, selectedId, select } = useFileTopicSelection(scope)
  const current = linked.find((topic) => topic.id === selectedId)
  const title = selectedId === null ? t('untitledTopic') : current?.title || t('untitledTopic')
  const [renamingId, setRenamingId] = useState<string | null>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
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
            <TopicRenameInput
              topic={current}
              className={styles.drawerTitleInput}
              onDone={() => setRenamingId(null)}
            />
          ) : (
            <div className={styles.drawerTitle}>{title}</div>
          )}
          {current && renamingId !== current.id ? (
            <FileTopicRenameButton
              topic={current}
              size="m"
              onRename={() => setRenamingId(current.id)}
            />
          ) : null}
          <FileTopicDeleteButton topic={current} size="m" />
          <Menu
            align="end"
            options={[
              {
                key: 'new',
                label: t('newTopic'),
                icon: <IconPlusOutline16 />,
                onSelect: () => select(null),
              },
              ...linked.map((topic) => ({
                key: topic.id,
                label: topic.title || t('untitledTopic'),
                icon: <IconLinkOutline16 />,
                onSelect: () => select(topic.id),
              })),
            ]}
          >
            {({ toggle }) => (
              <button type="button" className={styles.switchButton} onClick={toggle}>
                {t('filesTopicSwitch')}
                <IconChevronDownOutline14 />
              </button>
            )}
          </Menu>
        </div>
        <FileTopicBody
          scope={scope}
          topicId={selectedId}
          linkedCount={linked.length}
          onCreated={select}
        />
      </div>
    </div>,
    document.body
  )
}

import clsx from 'clsx'
import { memo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconEditOutline16, IconEllipsisOutline16, IconTrashOutline16 } from '../base/icons.js'
import { renameSession, loadSessionForContext, selectSession } from '../../services/chat/store.js'
import type { SessionSummary } from '../../services/chat/types.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { openAddContextMenu } from '../contextMenu/addContext.js'
import { sessionContext } from '../../services/chat/context.js'
import styles from './SessionItem.module.css'

export const SessionItem = memo(function SessionItem({
  session,
  active,
  onDelete,
  onOpen,
}: {
  session: SessionSummary
  active: boolean
  onDelete: () => void
  /** 选中后回调：移动端清单页据此切到聊天页 */
  onOpen?: () => void
}) {
  const t = useTranslate()
  const [editing, setEditing] = useState(false)
  const displayTitle = session.title || t('untitledChat')

  if (editing) {
    const finish = (title: string) => {
      setEditing(false)
      if (title.trim() && title.trim() !== displayTitle) {
        renameSession(session.id, title.trim())
      }
    }
    return (
      <input
        className={styles.renameInput}
        defaultValue={displayTitle}
        autoFocus
        onFocus={(event) => event.target.select()}
        onBlur={(event) => finish(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            finish(event.currentTarget.value)
          } else if (event.key === 'Escape') {
            setEditing(false)
          }
        }}
      />
    )
  }

  return (
    <div
      className={clsx(styles.item, active && styles.active)}
      data-session-id={session.id}
      onClick={() => {
        selectSession(session.id)
        onOpen?.()
      }}
      onContextMenu={(event) =>
        openAddContextMenu(event, async () =>
          sessionContext(session, await loadSessionForContext(session.id))
        )
      }
    >
      <div className={styles.title}>{displayTitle}</div>
      <Menu
        options={[
          {
            key: 'rename',
            label: t('sessionItemMenuRenameOption'),
            icon: <IconEditOutline16 />,
            onSelect: () => setEditing(true),
          },
          {
            key: 'delete',
            label: t('delete'),
            icon: <IconTrashOutline16 />,
            danger: true,
            onSelect: onDelete,
          },
        ]}
      >
        {({ open, toggle }) => (
          // 菜单打开期间保持按钮占位：鼠标移入菜单后会话项失去 hover，
          // 若按钮随 hover 隐藏，锚点尺寸归零会让菜单跳到视口左上角。
          <div
            className={clsx(styles.action, open && styles.actionOpen)}
            onClick={(event) => event.stopPropagation()}
          >
            <IconButton icon={<IconEllipsisOutline16 />} aria-label={t('more')} onClick={toggle} />
          </div>
        )}
      </Menu>
    </div>
  )
})

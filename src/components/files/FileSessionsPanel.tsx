import clsx from 'clsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import { IconChevronDownOutline14, IconLinkOutline16, IconPlusOutline16 } from '../base/icons.js'
import {
  FileChatBody,
  FileSessionDeleteButton,
  FileSessionRenameButton,
  SessionRenameInput,
  useFileScopeLink,
  useFileSessionSelection,
} from './FileChat.js'
import styles from './FileSessions.module.css'

/**
 * 桌面端文件页右侧的相关对话侧边栏：顶部 Tab 显示与当前目录或当前打开文件关联的对话，
 * 放不下时在 Tab 行最右侧显示切换菜单；内容为完整可发送消息的话题页。
 */
export const FileSessionsPanel = () => {
  const t = useTranslate()
  const scope = useFileScopeLink(true)
  const { linked, selectedId, select } = useFileSessionSelection(scope)
  const current = linked.find((session) => session.id === selectedId)
  const tabsRef = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  const [renamingId, setRenamingId] = useState<string | null>(null)

  // Tab 总宽度超出可用宽度时显示切换按钮
  useLayoutEffect(() => {
    const tabs = tabsRef.current
    if (!tabs) {
      return
    }
    const update = () => setOverflow(tabs.scrollWidth > tabs.clientWidth + 1)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(tabs)
    return () => observer.disconnect()
  }, [linked])

  // 通过切换菜单选中屏幕外的 Tab 时滚到可见位置
  useEffect(() => {
    if (selectedId === null) {
      return
    }
    const tab = tabsRef.current?.querySelector<HTMLElement>(
      `[data-session-id="${CSS.escape(selectedId)}"]`
    )
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selectedId])

  return (
    <aside className={styles.panel}>
      <div className={styles.panelHeader}>
        <div className={styles.panelTitle}>{t('filesChatPanelTitle')}</div>
        {current && renamingId !== current.id ? (
          <FileSessionRenameButton session={current} onRename={() => setRenamingId(current.id)} />
        ) : null}
        <FileSessionDeleteButton session={current} />
        <IconButton
          icon={<IconPlusOutline16 />}
          tooltip={t('newChat')}
          tooltipPlacement="bottom"
          onClick={() => select(null)}
        />
      </div>
      {linked.length > 0 ? (
        <div className={styles.tabsRow}>
          <div ref={tabsRef} className={styles.tabs} role="tablist">
            {linked.map((session) => {
              if (session.id === renamingId) {
                return (
                  <SessionRenameInput
                    key={session.id}
                    session={session}
                    className={styles.tabInput}
                    onDone={() => setRenamingId(null)}
                  />
                )
              }
              const active = session.id === selectedId
              const title = session.title || t('untitledChat')
              return (
                <button
                  key={session.id}
                  type="button"
                  role="tab"
                  data-session-id={session.id}
                  aria-selected={active}
                  className={clsx(styles.tab, active && styles.tabActive)}
                  title={title}
                  onClick={() => select(session.id)}
                >
                  {title}
                </button>
              )
            })}
          </div>
          {overflow ? (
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
                <button
                  type="button"
                  className={styles.tabsMore}
                  aria-label={t('filesChatSwitch')}
                  title={t('filesChatSwitch')}
                  onClick={toggle}
                >
                  <IconChevronDownOutline14 />
                </button>
              )}
            </Menu>
          ) : null}
        </div>
      ) : null}
      <FileChatBody
        scope={scope}
        sessionId={selectedId}
        linkedCount={linked.length}
        onCreated={select}
      />
    </aside>
  )
}

import clsx from 'clsx'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { useTranslate } from '../../i18n/index.js'
import { setFilesPanelWidth, setFilesTopicCollapsed, useSettings } from '../../services/settings.js'
import { IconButton } from '../base/IconButton.js'
import { Menu } from '../base/Menu.js'
import {
  IconChevronDownOutline14,
  IconLinkOutline16,
  IconPanelRightOutline16,
  IconPlusOutline16,
} from '../base/icons.js'
import { openAddContextMenu } from '../contextMenu/addContext.js'
import { topicContext } from '../../services/topic/context.js'
import { loadTopicForContext } from '../../services/topic/store.js'
import {
  FileTopicBody,
  FileTopicDeleteButton,
  FileTopicRenameButton,
  TopicRenameInput,
  useFileScopeLink,
  useFileTopicSelection,
} from './FileTopic.js'
import styles from './FileTopics.module.css'

const MIN_PANEL_WIDTH = 260
const MAX_PANEL_WIDTH = 640
const FILES_SIDER_WIDTH = 261
const PREVIEW_MIN_WIDTH = 200

/** 右侧话题侧边栏最大宽度：为左侧文件栏和预览区保留基本空间 */
const maxPanelWidth = (panel: HTMLElement | null) => {
  const containerWidth = panel?.parentElement?.clientWidth || window.innerWidth
  return Math.max(
    MIN_PANEL_WIDTH,
    Math.min(MAX_PANEL_WIDTH, containerWidth - FILES_SIDER_WIDTH - PREVIEW_MIN_WIDTH)
  )
}

const clampPanelWidth = (width: number, panel: HTMLElement | null) =>
  Math.min(Math.max(Math.round(width), MIN_PANEL_WIDTH), maxPanelWidth(panel))

/**
 * 桌面端文件页右侧的相关话题侧边栏：顶部 Tab 显示与当前目录或当前打开文件关联的话题，
 * 放不下时在 Tab 行最右侧显示切换菜单；内容为完整可发送消息的话题页。
 * 可收起为右侧窄条，点击窄条上的按钮或侧边栏标题栏的收起按钮切换，状态保存在设置中。
 */
export const FileTopicsPanel = () => {
  const t = useTranslate()
  const collapsed = useSettings((state) => state.filesTopicCollapsed)
  const scope = useFileScopeLink(true)
  const { linked, selectedId, select } = useFileTopicSelection(scope)
  const current = linked.find((topic) => topic.id === selectedId)
  const tabsRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const dragRef = useRef<{ pointerId: number; startX: number; startWidth: number } | null>(null)
  const [overflow, setOverflow] = useState(false)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const storedWidth = useSettings((state) => state.filesPanelWidth)
  const [width, setWidth] = useState<number | null>(storedWidth > 0 ? storedWidth : null)
  const [dragging, setDragging] = useState(false)

  // 记住的宽度在窗口变窄或屏幕变化后限制在可用范围内
  useEffect(() => {
    if (storedWidth <= 0) {
      return
    }
    setWidth(clampPanelWidth(storedWidth, panelRef.current))
  }, [storedWidth])

  useEffect(() => {
    const onResize = () => {
      setWidth((current) => {
        if (current === null) {
          return current
        }
        const next = clampPanelWidth(current, panelRef.current)
        return next === current ? current : next
      })
    }
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // 拖拽期间锁定页面文本选择与鼠标指针形状
  useEffect(() => {
    if (!dragging) {
      return
    }
    const previousUserSelect = document.body.style.userSelect
    const previousCursor = document.body.style.cursor
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'
    return () => {
      document.body.style.userSelect = previousUserSelect
      document.body.style.cursor = previousCursor
    }
  }, [dragging])

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return
    }
    const panel = panelRef.current
    if (!panel) {
      return
    }
    event.preventDefault()
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: panel.getBoundingClientRect().width,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
  }

  const moveResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) {
      return
    }
    setWidth(clampPanelWidth(drag.startWidth + drag.startX - event.clientX, panelRef.current))
  }

  const finishResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) {
      return
    }
    const panel = panelRef.current
    const currentWidth = panel ? panel.getBoundingClientRect().width : (width ?? MIN_PANEL_WIDTH)
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    setDragging(false)
    const next = clampPanelWidth(currentWidth, panel)
    setWidth(next)
    setFilesPanelWidth(next)
  }

  const stepResize = (delta: number) => {
    const panel = panelRef.current
    const currentWidth = width ?? panel?.getBoundingClientRect().width ?? MIN_PANEL_WIDTH
    const next = clampPanelWidth(currentWidth + delta, panel)
    setWidth(next)
    setFilesPanelWidth(next)
  }

  const onResizerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      stepResize(16)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      stepResize(-16)
    }
  }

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
  }, [linked, collapsed])

  // 通过切换菜单选中屏幕外的 Tab 时滚到可见位置
  useEffect(() => {
    if (selectedId === null) {
      return
    }
    const tab = tabsRef.current?.querySelector<HTMLElement>(
      `[data-topic-id="${CSS.escape(selectedId)}"]`
    )
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selectedId, collapsed])

  return (
    <aside
      ref={panelRef}
      className={clsx(styles.panel, collapsed && styles.panelCollapsed)}
      style={collapsed || width === null ? undefined : { width }}
    >
      {collapsed ? (
        <div className={styles.collapsedBar}>
          <IconButton
            size="m"
            icon={<IconPanelRightOutline16 />}
            tooltip={t('filesTopicExpandPanel')}
            tooltipPlacement="bottom"
            onClick={() => setFilesTopicCollapsed(false)}
          />
        </div>
      ) : (
        <>
          <div
            className={styles.resizer}
            role="separator"
            aria-orientation="vertical"
            aria-label={t('filesTopicResizePanel')}
            aria-valuemin={MIN_PANEL_WIDTH}
            aria-valuemax={MAX_PANEL_WIDTH}
            aria-valuenow={width ?? undefined}
            title={t('filesTopicResizePanel')}
            tabIndex={0}
            onPointerDown={startResize}
            onPointerMove={moveResize}
            onPointerUp={finishResize}
            onPointerCancel={finishResize}
            onKeyDown={onResizerKeyDown}
          />
          <div className={styles.panelHeader}>
            <div className={styles.panelTitle}>{t('filesTopicPanelTitle')}</div>
            {current && renamingId !== current.id ? (
              <FileTopicRenameButton topic={current} onRename={() => setRenamingId(current.id)} />
            ) : null}
            <FileTopicDeleteButton topic={current} />
            <IconButton
              icon={<IconPlusOutline16 />}
              tooltip={t('newTopic')}
              tooltipPlacement="bottom"
              onClick={() => select(null)}
            />
            <IconButton
              icon={<IconPanelRightOutline16 />}
              tooltip={t('filesTopicCollapsePanel')}
              tooltipPlacement="bottom"
              onClick={() => setFilesTopicCollapsed(true)}
            />
          </div>
          {linked.length > 0 ? (
            <div className={styles.tabsRow}>
              <div ref={tabsRef} className={styles.tabs} role="tablist">
                {linked.map((topic) => {
                  if (topic.id === renamingId) {
                    return (
                      <TopicRenameInput
                        key={topic.id}
                        topic={topic}
                        className={styles.tabInput}
                        onDone={() => setRenamingId(null)}
                      />
                    )
                  }
                  const active = topic.id === selectedId
                  const title = topic.title || t('untitledTopic')
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      role="tab"
                      data-topic-id={topic.id}
                      aria-selected={active}
                      className={clsx(styles.tab, active && styles.tabActive)}
                      title={title}
                      onClick={() => select(topic.id)}
                      onContextMenu={(event) =>
                        openAddContextMenu(event, async () =>
                          topicContext(topic, await loadTopicForContext(topic.id))
                        )
                      }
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
                    <button
                      type="button"
                      className={styles.tabsMore}
                      aria-label={t('filesTopicSwitch')}
                      title={t('filesTopicSwitch')}
                      onClick={toggle}
                    >
                      <IconChevronDownOutline14 />
                    </button>
                  )}
                </Menu>
              ) : null}
            </div>
          ) : null}
          <FileTopicBody
            scope={scope}
            topicId={selectedId}
            linkedCount={linked.length}
            onCreated={select}
          />
        </>
      )}
    </aside>
  )
}

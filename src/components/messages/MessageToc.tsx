import clsx from 'clsx'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { MessageTocItem } from '../../services/chat/toc.js'
import { IconCloseOutline16, IconTocOutline16 } from '../base/icons.js'
import styles from './MessageToc.module.css'

/** 判定当前项的滚动阈值：消息顶部进入距容器顶部该距离内即视为当前项 */
const DESKTOP_ACTIVE_OFFSET = 96
const MOBILE_ACTIVE_OFFSET = 32

/**
 * 浮动对话目录：右侧悬浮按钮展开用户提问清单，滚动时高亮当前提问，点击平滑定位并收起。
 * 提问少于 2 条时不显示。
 */
export const MessageToc = ({
  sessionId,
  items,
  scrollRef,
  isMobile,
  onJump,
}: {
  sessionId: string
  items: MessageTocItem[]
  scrollRef: RefObject<HTMLDivElement | null>
  isMobile: boolean
  onJump: (messageId: string) => void
}) => {
  const t = useTranslate()
  const panelId = useId()
  const [open, setOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const itemsSignature = items.map((item) => item.id).join('|')
  const visible = items.length >= 2

  useEffect(() => {
    setOpen(false)
  }, [sessionId])

  useEffect(() => {
    if (!visible) {
      setOpen(false)
    }
  }, [visible])

  const updateActive = useCallback(() => {
    const scroll = scrollRef.current
    if (!scroll) {
      return
    }
    const threshold =
      scroll.getBoundingClientRect().top + (isMobile ? MOBILE_ACTIVE_OFFSET : DESKTOP_ACTIVE_OFFSET)
    let current = itemsRef.current[0]?.id ?? null
    for (const item of itemsRef.current) {
      const element = scroll.querySelector<HTMLElement>(
        `[data-message-id="${CSS.escape(item.id)}"]`
      )
      if (!element) {
        continue
      }
      if (element.getBoundingClientRect().top <= threshold) {
        current = item.id
      } else {
        break
      }
    }
    setActiveId(current)
  }, [isMobile, scrollRef])

  // 展开时监听滚动，节流计算当前提问并高亮。
  useLayoutEffect(() => {
    if (!open || !visible) {
      return
    }
    const scroll = scrollRef.current
    if (!scroll) {
      return
    }
    updateActive()
    let frame = 0
    const onScroll = () => {
      if (frame) {
        return
      }
      frame = requestAnimationFrame(() => {
        frame = 0
        updateActive()
      })
    }
    scroll.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scroll.removeEventListener('scroll', onScroll)
      if (frame) {
        cancelAnimationFrame(frame)
      }
    }
  }, [open, visible, itemsSignature, updateActive, scrollRef])

  // 当前项变化时把目录项滚入清单可视区。
  useLayoutEffect(() => {
    if (!open || activeId === null) {
      return
    }
    const list = listRef.current
    const item = list?.querySelector<HTMLElement>(`[data-toc-id="${CSS.escape(activeId)}"]`)
    if (!list || !item) {
      return
    }
    const top = item.offsetTop
    const bottom = top + item.offsetHeight
    if (top < list.scrollTop) {
      list.scrollTop = top
    } else if (bottom > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom - list.clientHeight
    }
  }, [open, activeId])

  // 点击目录外区域或按 Esc 关闭目录。
  useEffect(() => {
    if (!open) {
      return
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (target && (panelRef.current?.contains(target) || buttonRef.current?.contains(target))) {
        return
      }
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  if (!visible) {
    return null
  }

  return (
    <div className={styles.root}>
      <button
        ref={buttonRef}
        type="button"
        className={clsx(styles.button, open && styles.buttonActive)}
        aria-label={t('messageTocTitle')}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={t('messageTocTitle')}
        onClick={() => setOpen((value) => !value)}
      >
        <IconTocOutline16 />
      </button>
      {open ? (
        <div
          ref={panelRef}
          id={panelId}
          className={styles.panel}
          role="navigation"
          aria-label={t('messageTocTitle')}
        >
          <div className={styles.header}>
            <span className={styles.title}>{t('messageTocTitle')}</span>
            <button
              type="button"
              className={styles.close}
              aria-label={t('close')}
              onClick={() => setOpen(false)}
            >
              <IconCloseOutline16 />
            </button>
          </div>
          <div ref={listRef} className={styles.list}>
            {items.map((item, index) => {
              const label = item.text || t('messageTocEmpty')
              const active = item.id === activeId
              return (
                <button
                  key={item.id}
                  type="button"
                  data-toc-id={item.id}
                  className={clsx(styles.item, active && styles.itemActive)}
                  aria-current={active ? 'true' : undefined}
                  title={label}
                  onClick={() => {
                    onJump(item.id)
                    setOpen(false)
                  }}
                >
                  <span className={styles.index}>{index + 1}</span>
                  <span className={styles.text}>{label}</span>
                </button>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}

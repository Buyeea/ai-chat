import clsx from 'clsx'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type {
  FocusEvent as ReactFocusEvent,
  PointerEvent as ReactPointerEvent,
  RefObject,
} from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { MessageTocItem } from '../../services/topic/toc.js'
import styles from './MessageToc.module.css'

/** 判定当前项的滚动阈值：消息顶部进入距容器顶部该距离内即视为当前项 */
const DESKTOP_ACTIVE_OFFSET = 96
const MOBILE_ACTIVE_OFFSET = 32
/** 收起状态下每个刻度占用的纵向高度，与展开清单行高一致以避免切换时跳动 */
const BAR_STEP = 20
const BAR_MAX_HEIGHT = 280
/** 移动端加大刻度触控区高度与总高度，便于手指点按 */
const MOBILE_BAR_STEP = 30
const MOBILE_BAR_MAX_HEIGHT = 320

/**
 * 浮动话题目录：右侧纵向刻度对应每条用户提问，当前提问刻度高亮为蓝色长条；
 * 鼠标移入、键盘聚焦或触摸点击时展开右侧提问清单，点击条目平滑定位。
 * 提问少于 2 条时不显示。
 */
export const MessageToc = ({
  topicId,
  items,
  scrollRef,
  isMobile,
  onJump,
}: {
  topicId: string
  items: MessageTocItem[]
  scrollRef: RefObject<HTMLDivElement | null>
  isMobile: boolean
  onJump: (messageId: string) => void
}) => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [activeId, setActiveId] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const pointerTypeRef = useRef<string>('mouse')
  const itemsRef = useRef(items)
  itemsRef.current = items
  const itemsSignature = items.map((item) => item.id).join('|')
  const visible = items.length >= 2

  useEffect(() => {
    setOpen(false)
  }, [topicId])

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

  // 始终监听滚动，节流计算当前提问并高亮对应刻度。
  useLayoutEffect(() => {
    if (!visible) {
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
  }, [visible, itemsSignature, updateActive, scrollRef])

  // 当前项变化时把清单条目滚入面板可视区。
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

  // 展开时点击目录外区域或按 Esc 关闭。
  useEffect(() => {
    if (!open) {
      return
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (target && rootRef.current?.contains(target)) {
        return
      }
      setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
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

  const handlePointerEnter = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointerTypeRef.current = event.pointerType
    if (event.pointerType === 'mouse') {
      setOpen(true)
    }
  }

  const handlePointerLeave = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse') {
      setOpen(false)
    }
  }

  const handleFocus = () => {
    setOpen(true)
  }

  const handleBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setOpen(false)
    }
  }

  const selectItem = (messageId: string) => {
    onJump(messageId)
    // 鼠标悬停时保持展开，触摸/键盘选择后收起。
    if (pointerTypeRef.current !== 'mouse') {
      setOpen(false)
    }
  }

  return (
    <div
      ref={rootRef}
      className={styles.root}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerDown={(event) => {
        pointerTypeRef.current = event.pointerType
      }}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      <div
        className={clsx(styles.bars, open && styles.barsHidden)}
        style={{
          height: `${Math.min(
            items.length * (isMobile ? MOBILE_BAR_STEP : BAR_STEP),
            isMobile ? MOBILE_BAR_MAX_HEIGHT : BAR_MAX_HEIGHT
          )}px`,
        }}
      >
        {items.map((item) => {
          const label = item.text || t('messageTocEmpty')
          const active = item.id === activeId
          return (
            <button
              key={item.id}
              type="button"
              className={styles.barHit}
              aria-label={label}
              title={label}
              onClick={() => setOpen(true)}
            >
              <span className={clsx(styles.bar, active && styles.barActive)} />
            </button>
          )
        })}
      </div>
      {open ? (
        <div className={styles.panel} role="navigation" aria-label={t('messageTocTitle')}>
          <div ref={listRef} className={styles.list}>
            {items.map((item) => {
              const label = item.text || t('messageTocEmpty')
              const active = item.id === activeId
              return (
                <button
                  key={item.id}
                  type="button"
                  data-toc-id={item.id}
                  className={clsx(styles.row, active && styles.rowActive)}
                  aria-current={active ? 'true' : undefined}
                  title={label}
                  onClick={() => selectItem(item.id)}
                >
                  <span className={styles.rowText}>{label}</span>
                  <span className={styles.tick}>
                    <span className={clsx(styles.bar, active && styles.barActive)} />
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      ) : null}
    </div>
  )
}

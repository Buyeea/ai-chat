import clsx from 'clsx'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { FocusEvent as ReactFocusEvent, PointerEvent as ReactPointerEvent } from 'react'
import styles from './FloatingToc.module.css'

/** 悬浮目录条目：id 用于定位与高亮，level 用于按标题层级缩进 */
export type FloatingTocItem = {
  id: string
  text: string
  level?: number
}

const BAR_STEP = 20
const BAR_MAX_HEIGHT = 280
/** 移动端加大刻度触控区高度与总高度，便于手指点按 */
const MOBILE_BAR_STEP = 30
const MOBILE_BAR_MAX_HEIGHT = 320
/** 标题过多时右侧刻度均匀抽样的上限，避免刻度过密 */
const DEFAULT_BAR_LIMIT = 40

/**
 * 右侧浮动目录：收起时显示纵向刻度，当前项高亮为蓝色长条；
 * 鼠标移入、键盘聚焦或触摸点击时展开清单，点击条目跳转，点外部或按 Esc 收起。
 */
export const FloatingToc = ({
  items,
  activeId,
  isMobile,
  onJump,
  label,
  emptyLabel,
  minItems = 1,
  resetKey = '',
  barLimit = DEFAULT_BAR_LIMIT,
}: {
  items: FloatingTocItem[]
  activeId: string | null
  isMobile: boolean
  onJump: (id: string) => void
  label: string
  emptyLabel: string
  /** 少于该条目数时不显示目录 */
  minItems?: number
  /** 切换文档或话题时收起清单 */
  resetKey?: string
  barLimit?: number
}) => {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const pointerTypeRef = useRef<string>('mouse')
  const visible = items.length >= minItems

  useEffect(() => {
    setOpen(false)
  }, [resetKey])

  useEffect(() => {
    if (!visible) {
      setOpen(false)
    }
  }, [visible])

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

  const barItems = useMemo(() => {
    if (items.length <= barLimit || barLimit <= 1) {
      return items
    }
    return Array.from(
      { length: barLimit },
      (_, index) => items[Math.round((index * (items.length - 1)) / (barLimit - 1))]
    )
  }, [items, barLimit])

  // 抽样时把当前项映射到最接近的刻度，保证滚动高亮始终可见。
  const activeBarId = useMemo(() => {
    if (activeId === null) {
      return null
    }
    if (items.length <= barItems.length) {
      return activeId
    }
    const activeIndex = items.findIndex((item) => item.id === activeId)
    if (activeIndex < 0) {
      return null
    }
    const barIndex = Math.round((activeIndex * (barItems.length - 1)) / (items.length - 1))
    return barItems[barIndex]?.id ?? null
  }, [activeId, items, barItems])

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

  const selectItem = (id: string) => {
    onJump(id)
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
            barItems.length * (isMobile ? MOBILE_BAR_STEP : BAR_STEP),
            isMobile ? MOBILE_BAR_MAX_HEIGHT : BAR_MAX_HEIGHT
          )}px`,
        }}
      >
        {barItems.map((item) => {
          const text = item.text || emptyLabel
          const active = item.id === activeBarId
          return (
            <button
              key={item.id}
              type="button"
              className={styles.barHit}
              aria-label={text}
              title={text}
              onClick={() => setOpen(true)}
            >
              <span className={clsx(styles.bar, active && styles.barActive)} />
            </button>
          )
        })}
      </div>
      {open ? (
        <div className={styles.panel} role="navigation" aria-label={label}>
          <div ref={listRef} className={styles.list}>
            {items.map((item) => {
              const text = item.text || emptyLabel
              const active = item.id === activeId
              return (
                <button
                  key={item.id}
                  type="button"
                  data-toc-id={item.id}
                  className={clsx(styles.row, active && styles.rowActive)}
                  style={
                    item.level
                      ? { paddingLeft: `${8 + Math.min(item.level, 4) * 12}px` }
                      : undefined
                  }
                  aria-current={active ? 'true' : undefined}
                  title={text}
                  onClick={() => selectItem(item.id)}
                >
                  <span className={styles.rowText}>{text}</span>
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

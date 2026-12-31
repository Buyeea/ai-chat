import clsx from 'clsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import styles from './ContextMenu.module.css'
import { closeContextMenu, useContextMenuStore } from './contextMenuState.js'

const VIEWPORT_PADDING = 8

/** 全局右键菜单：显示在鼠标位置，点击外部、按 Esc、滚动或窗口尺寸变化时关闭 */
export const ContextMenuHost = () => {
  const menu = useContextMenuStore((state) => state.menu)
  const menuRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    if (!menu) {
      setPosition(null)
      return
    }
    const rect = menuRef.current?.getBoundingClientRect()
    const width = rect?.width ?? 0
    const height = rect?.height ?? 0
    setPosition({
      left: Math.max(
        VIEWPORT_PADDING,
        Math.min(menu.x, window.innerWidth - width - VIEWPORT_PADDING)
      ),
      top: Math.max(
        VIEWPORT_PADDING,
        Math.min(menu.y, window.innerHeight - height - VIEWPORT_PADDING)
      ),
    })
  }, [menu])

  useEffect(() => {
    if (!menu) {
      return
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (target && menuRef.current?.contains(target)) {
        return
      }
      closeContextMenu()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeContextMenu()
      }
    }
    const onClose = () => closeContextMenu()
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onClose, true)
    window.addEventListener('resize', onClose)
    window.addEventListener('blur', onClose)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onClose, true)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('blur', onClose)
    }
  }, [menu])

  if (!menu) {
    return null
  }

  return createPortal(
    <div
      ref={menuRef}
      className={styles.menu}
      style={{
        left: position?.left ?? menu.x,
        top: position?.top ?? menu.y,
      }}
      role="menu"
      onContextMenu={(event) => event.preventDefault()}
    >
      {menu.items.map((item) => (
        <div
          key={item.key}
          role="menuitem"
          className={clsx(styles.option, item.danger && styles.danger)}
          onClick={(event) => {
            event.stopPropagation()
            closeContextMenu()
            item.onSelect()
          }}
        >
          {item.icon ? <span className={styles.icon}>{item.icon}</span> : null}
          {item.label}
        </div>
      ))}
    </div>,
    document.body
  )
}

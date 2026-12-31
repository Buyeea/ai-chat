const LONG_PRESS_MS = 500
const MOVE_TOLERANCE = 10
/** 长按打开自定义菜单后，短时间内拦截浏览器长按产生的原生 contextmenu */
const SUPPRESS_NATIVE_MS = 900

const isEditableTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest('input, textarea, select, [contenteditable="true"]') !== null

/** 标注为选区菜单的可编辑区域内已选中部分内容 */
const hasSelectionWithin = (region: Element): boolean => {
  if (region instanceof HTMLTextAreaElement) {
    return (region.selectionEnd ?? 0) > (region.selectionStart ?? 0)
  }
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return false
  }
  const anchor = selection.anchorNode
  return anchor !== null && region.contains(anchor)
}

/**
 * 安装全局触摸长按监听：移动端长按对象时派发一次 contextmenu 事件，
 * 复用各处右键添加菜单；滑过阈值或提前抬起则取消。
 * 输入框等可编辑区域默认保留原生行为，标注选区菜单且在选区内长按时同样派发。
 */
export const installContextLongPress = (): (() => void) => {
  let timer: number | null = null
  let startX = 0
  let startY = 0
  let pressedTarget: Element | null = null
  let longPressedAt = 0
  let menuOpened = false

  const clearTimer = () => {
    if (timer !== null) {
      window.clearTimeout(timer)
      timer = null
    }
    pressedTarget = null
  }

  const onTouchStart = (event: TouchEvent) => {
    clearTimer()
    menuOpened = false
    if (event.touches.length !== 1) {
      return
    }
    const target = event.target
    if (!(target instanceof Element)) {
      return
    }
    if (isEditableTarget(target)) {
      const region = target.closest('[data-selection-context-menu]')
      if (!region || !hasSelectionWithin(region)) {
        return
      }
    }
    const touch = event.touches[0]
    startX = touch.clientX
    startY = touch.clientY
    pressedTarget = target
    timer = window.setTimeout(() => {
      timer = null
      const currentTarget = pressedTarget
      pressedTarget = null
      if (!currentTarget || !currentTarget.isConnected) {
        return
      }
      longPressedAt = performance.now()
      const dispatched = new MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        clientX: startX,
        clientY: startY,
        screenX: startX,
        screenY: startY,
        button: 2,
      })
      currentTarget.dispatchEvent(dispatched)
      if (!dispatched.defaultPrevented) {
        return
      }
      menuOpened = true
      // 长按已打开自定义菜单，清除可能同时产生的文本选区
      const selection = window.getSelection()
      if (
        selection &&
        !selection.isCollapsed &&
        selection.anchorNode &&
        currentTarget.contains(selection.anchorNode)
      ) {
        selection.removeAllRanges()
      }
    }, LONG_PRESS_MS)
  }

  const onTouchMove = (event: TouchEvent) => {
    if (timer === null) {
      return
    }
    const touch = event.touches[0]
    if (!touch) {
      return
    }
    if (
      Math.abs(touch.clientX - startX) > MOVE_TOLERANCE ||
      Math.abs(touch.clientY - startY) > MOVE_TOLERANCE
    ) {
      clearTimer()
    }
  }

  const onTouchEnd = (event: TouchEvent) => {
    clearTimer()
    if (!menuOpened) {
      return
    }
    menuOpened = false
    // 阻止长按松手后触发 click（避免同时打开对象）
    event.preventDefault()
  }

  const onTouchCancel = () => {
    clearTimer()
    menuOpened = false
  }

  // 浏览器自己派发的长按 contextmenu：优先使用原生事件，取消我们重复的定时器
  const onContextMenuCapture = (event: MouseEvent) => {
    if (!event.isTrusted) {
      return
    }
    if (timer !== null) {
      clearTimer()
      return
    }
    if (performance.now() - longPressedAt < SUPPRESS_NATIVE_MS) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  document.addEventListener('touchstart', onTouchStart, { passive: true })
  document.addEventListener('touchmove', onTouchMove, { passive: true })
  document.addEventListener('touchend', onTouchEnd, { passive: false })
  document.addEventListener('touchcancel', onTouchCancel, { passive: true })
  document.addEventListener('contextmenu', onContextMenuCapture, true)

  return () => {
    clearTimer()
    document.removeEventListener('touchstart', onTouchStart)
    document.removeEventListener('touchmove', onTouchMove)
    document.removeEventListener('touchend', onTouchEnd)
    document.removeEventListener('touchcancel', onTouchCancel)
    document.removeEventListener('contextmenu', onContextMenuCapture, true)
  }
}

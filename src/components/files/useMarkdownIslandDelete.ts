import { useEffect } from 'react'

/**
 * 编辑状态下点击图片或文件岛右上角的删除按钮：
 * 移除对应岛节点并把改动同步到草稿与撤销历史。
 */
export const useMarkdownIslandDelete = (
  containerRef: { current: HTMLDivElement | null },
  onChange: (el: HTMLDivElement) => void
) => {
  useEffect(() => {
    const el = containerRef.current
    if (!el) {
      return
    }
    const handleClick = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element)) {
        return
      }
      const button = target.closest('[data-island-delete]')
      if (!button || !el.contains(button)) {
        return
      }
      const island = button.closest('[data-md-island]')
      if (!island || !el.contains(island)) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      const parent = island.parentNode
      const next = island.nextSibling
      island.remove()
      el.focus({ preventScroll: true })
      const selection = window.getSelection()
      if (parent && selection) {
        const range = document.createRange()
        if (next && parent.contains(next)) {
          range.setStartBefore(next)
          range.collapse(true)
        } else {
          range.selectNodeContents(parent)
          range.collapse(false)
        }
        selection.removeAllRanges()
        selection.addRange(range)
      }
      onChange(el)
    }
    el.addEventListener('click', handleClick)
    return () => el.removeEventListener('click', handleClick)
  }, [containerRef, onChange])
}

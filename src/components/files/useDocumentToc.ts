import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react'
import {
  buildTocTree,
  flattenTocTree,
  isSameHeadings,
  resolveActiveHeading,
  type TocHeading,
} from './tocTree.js'

/** 视为当前标题时，标题顶部距滚动容器顶部的阈值（像素） */
const ACTIVE_THRESHOLD = 72

const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6'

/** 读取当前文档的滚动容器：预览与编辑态的 Markdown 滚动区都带有该标记 */
const findScrollRoot = (body: HTMLElement): HTMLElement =>
  body.querySelector<HTMLElement>('[data-markdown-scroll="true"]') ?? body

const findHeadingElements = (body: HTMLElement): HTMLElement[] =>
  Array.from(findScrollRoot(body).querySelectorAll<HTMLElement>(HEADING_SELECTOR))

const readHeadings = (body: HTMLElement): TocHeading[] => {
  const elements = findHeadingElements(body)
  const headings: TocHeading[] = []
  elements.forEach((element, index) => {
    const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (text) {
      headings.push({ index, depth: Number(element.tagName.slice(1)), text })
    }
  })
  return headings
}

/**
 * 文档目录状态：监听当前文档 DOM 提取标题并保持更新，按层级生成目录树，
 * 记录折叠的标题、滚动时高亮当前标题，并提供点击条目平滑定位。
 */
export const useDocumentToc = ({
  bodyRef,
  enabled,
  resetKey,
}: {
  bodyRef: RefObject<HTMLDivElement | null>
  enabled: boolean
  /** 切换文件时变化，用于重置折叠与激活状态 */
  resetKey: string
}) => {
  const [headings, setHeadings] = useState<TocHeading[]>([])
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(() => new Set())
  const [activeIndex, setActiveIndex] = useState<number | null>(null)

  useEffect(() => {
    setCollapsed(new Set())
    setActiveIndex(null)
  }, [resetKey])

  useEffect(() => {
    const body = bodyRef.current
    if (!body || !enabled) {
      setHeadings((prev) => (prev.length === 0 ? prev : []))
      return
    }
    let frame = 0
    const extract = () => {
      frame = 0
      const next = readHeadings(body)
      setHeadings((prev) => (isSameHeadings(prev, next) ? prev : next))
    }
    const schedule = () => {
      if (frame) {
        return
      }
      frame = requestAnimationFrame(extract)
    }
    extract()
    // 编辑或切换预览时标题文本与层级都可能变化，监听正文 DOM 变化
    const observer = new MutationObserver(schedule)
    observer.observe(body, { childList: true, subtree: true, characterData: true })
    return () => {
      observer.disconnect()
      if (frame) {
        cancelAnimationFrame(frame)
      }
    }
  }, [bodyRef, enabled, resetKey])

  useEffect(() => {
    const body = bodyRef.current
    if (!body || !enabled || headings.length === 0) {
      setActiveIndex(null)
      return
    }
    let frame = 0
    const update = () => {
      frame = 0
      const elements = findHeadingElements(body)
      const scrollRoot = findScrollRoot(body)
      const rootTop = scrollRoot.getBoundingClientRect().top
      const offsets = headings.map((heading) => {
        const element = elements[heading.index]
        return {
          index: heading.index,
          top: element ? element.getBoundingClientRect().top - rootTop : Number.POSITIVE_INFINITY,
        }
      })
      setActiveIndex(resolveActiveHeading(offsets, ACTIVE_THRESHOLD))
    }
    const schedule = () => {
      if (frame) {
        return
      }
      frame = requestAnimationFrame(update)
    }
    update()
    // 滚动事件不冒泡，用捕获阶段统一监听文档内滚动区域
    body.addEventListener('scroll', schedule, { capture: true, passive: true })
    window.addEventListener('resize', schedule)
    const observer = new MutationObserver(schedule)
    observer.observe(body, { childList: true, subtree: true })
    return () => {
      body.removeEventListener('scroll', schedule, true)
      window.removeEventListener('resize', schedule)
      observer.disconnect()
      if (frame) {
        cancelAnimationFrame(frame)
      }
    }
  }, [bodyRef, enabled, headings])

  const tree = useMemo(() => buildTocTree(headings), [headings])
  const rows = useMemo(() => flattenTocTree(tree, collapsed), [tree, collapsed])

  const toggleCollapsed = useCallback((index: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(index)) {
        next.delete(index)
      } else {
        next.add(index)
      }
      return next
    })
  }, [])

  const scrollToHeading = useCallback(
    (index: number) => {
      const body = bodyRef.current
      if (!body) {
        return
      }
      const element = findHeadingElements(body)[index]
      if (!element) {
        return
      }
      // 只滚动文档自己的滚动容器，并在标题上方保留少量间距
      const scrollRoot = findScrollRoot(body)
      const offset =
        element.getBoundingClientRect().top -
        scrollRoot.getBoundingClientRect().top +
        scrollRoot.scrollTop
      scrollRoot.scrollTo({ top: Math.max(offset - 8, 0), behavior: 'smooth' })
      setActiveIndex(index)
    },
    [bodyRef]
  )

  return {
    headings,
    tree,
    rows,
    collapsed,
    activeIndex,
    toggleCollapsed,
    scrollToHeading,
  }
}

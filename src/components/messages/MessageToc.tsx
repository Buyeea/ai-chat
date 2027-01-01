import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { MessageTocItem } from '../../services/topic/toc.js'
import { FloatingToc } from '../base/FloatingToc.js'

/** 判定当前项的滚动阈值：消息顶部进入距容器顶部该距离内即视为当前项 */
const DESKTOP_ACTIVE_OFFSET = 96
const MOBILE_ACTIVE_OFFSET = 32

/** 话题目录：右侧刻度与悬浮清单由 FloatingToc 提供，本组件按滚动位置计算当前提问 */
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
  const [activeId, setActiveId] = useState<string | null>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const itemsSignature = items.map((item) => item.id).join('|')
  const visible = items.length >= 2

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

  return (
    <FloatingToc
      items={items}
      activeId={activeId}
      isMobile={isMobile}
      onJump={onJump}
      label={t('messageTocTitle')}
      emptyLabel={t('messageTocEmpty')}
      minItems={2}
      resetKey={topicId}
    />
  )
}

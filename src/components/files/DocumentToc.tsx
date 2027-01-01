import { useTranslate } from '../../i18n/index.js'
import { FloatingToc, type FloatingTocItem } from '../base/FloatingToc.js'
import type { TocHeading } from './tocTree.js'

/** 文档目录：右侧刻度与悬浮清单，显示与操作方式与聊天页一致；标题按层级缩进 */
export const DocumentToc = ({
  headings,
  activeIndex,
  onSelect,
  resetKey,
  isMobile,
}: {
  headings: TocHeading[]
  activeIndex: number | null
  onSelect: (index: number) => void
  resetKey: string
  isMobile: boolean
}) => {
  const t = useTranslate()
  const minDepth = headings.reduce((min, heading) => Math.min(min, heading.depth), Infinity)
  const items: FloatingTocItem[] = headings.map((heading) => ({
    id: String(heading.index),
    text: heading.text,
    level: Number.isFinite(minDepth) ? heading.depth - minDepth : 0,
  }))
  return (
    <FloatingToc
      items={items}
      activeId={activeIndex === null ? null : String(activeIndex)}
      isMobile={isMobile}
      onJump={(id) => onSelect(Number(id))}
      label={t('filesToc')}
      emptyLabel={t('filesToc')}
      minItems={1}
      resetKey={resetKey}
    />
  )
}

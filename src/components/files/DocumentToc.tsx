import clsx from 'clsx'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useTranslate } from '../../i18n/index.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconChevronDownOutline14,
  IconChevronRightOutline14,
  IconCloseOutline16,
} from '../base/icons.js'
import type { TocHeading, TocRow } from './tocTree.js'
import styles from './DocumentToc.module.css'

/** 桌面端折叠状态的目录入口：贴在正文左侧边缘的竖向标签 */
export const DocumentTocTrigger = ({
  onOpen,
  editing = false,
}: {
  onOpen: () => void
  /** 编辑态下工具栏占据顶部，标签下移与正文开头对齐 */
  editing?: boolean
}) => {
  const t = useTranslate()
  const label = t('filesTocOpen')
  return (
    <button
      type="button"
      className={clsx(styles.trigger, editing && styles.triggerEditing)}
      aria-label={label}
      title={label}
      onClick={onOpen}
    >
      <span className={styles.triggerText}>{t('filesToc')}</span>
    </button>
  )
}

/** 桌面端目录侧边栏：层级列表、父级可折叠，点击条目跳转到对应标题；收起时仅做展开/收起过渡 */
export const DocumentTocPanel = ({
  open,
  rows,
  activeIndex,
  onToggle,
  onSelect,
  onClose,
}: {
  open: boolean
  rows: TocRow[]
  activeIndex: number | null
  onToggle: (index: number) => void
  onSelect: (index: number) => void
  onClose: () => void
}) => {
  const t = useTranslate()
  return (
    <aside
      className={clsx(styles.panel, open && styles.panelOpen)}
      aria-label={t('filesToc')}
      aria-hidden={!open}
    >
      <div className={styles.panelInner}>
        <div className={styles.panelHeader}>
          <div className={styles.panelTitle}>{t('filesToc')}</div>
          <IconButton
            icon={<IconCloseOutline16 />}
            tooltip={t('filesTocClose')}
            tooltipPlacement="bottom"
            onClick={onClose}
          />
        </div>
        <nav className={styles.panelList}>
          {rows.map((row) => {
            const { node } = row
            const active = node.index === activeIndex
            const collapseLabel = row.collapsed
              ? t('filesTocExpandSection')
              : t('filesTocCollapseSection')
            return (
              <div
                key={node.index}
                className={styles.panelRow}
                style={{ paddingLeft: `${8 + Math.min(row.level, 5) * 14}px` }}
              >
                {row.hasChildren ? (
                  <button
                    type="button"
                    className={styles.collapseButton}
                    aria-label={collapseLabel}
                    aria-expanded={!row.collapsed}
                    title={collapseLabel}
                    onClick={() => onToggle(node.index)}
                  >
                    {row.collapsed ? <IconChevronRightOutline14 /> : <IconChevronDownOutline14 />}
                  </button>
                ) : (
                  <span className={styles.collapsePlaceholder} aria-hidden="true" />
                )}
                <button
                  type="button"
                  className={clsx(styles.panelItem, active && styles.panelItemActive)}
                  title={node.text}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onSelect(node.index)}
                >
                  {node.text}
                </button>
              </div>
            )
          })}
        </nav>
      </div>
    </aside>
  )
}

/** 移动端底部抽屉目录：顶部拖拽条与居中标题，点击条目跳转并收起 */
export const DocumentTocDrawer = ({
  headings,
  activeIndex,
  onSelect,
  onClose,
}: {
  headings: TocHeading[]
  activeIndex: number | null
  onSelect: (index: number) => void
  onClose: () => void
}) => {
  const t = useTranslate()
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div
      className={styles.drawerOverlay}
      role="dialog"
      aria-modal="true"
      aria-label={t('filesToc')}
    >
      <div className={styles.drawerBackdrop} onClick={onClose} />
      <div className={styles.drawerSheet}>
        <div className={styles.drawerHandle} aria-hidden="true" />
        <div className={styles.drawerTitle}>{t('filesToc')}</div>
        <nav className={styles.drawerList}>
          {headings.map((heading) => {
            const active = heading.index === activeIndex
            return (
              <button
                key={heading.index}
                type="button"
                className={clsx(styles.drawerItem, active && styles.drawerItemActive)}
                aria-current={active ? 'true' : undefined}
                onClick={() => {
                  onSelect(heading.index)
                  onClose()
                }}
              >
                {heading.text}
              </button>
            )
          })}
        </nav>
      </div>
    </div>,
    document.body
  )
}

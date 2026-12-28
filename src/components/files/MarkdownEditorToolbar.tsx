import clsx from 'clsx'
import {
  memo,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Menu, type MenuOption } from '../base/Menu.js'
import {
  IconBoldOutline16,
  IconChevronDownOutline14,
  IconCodeBlockOutline16,
  IconCodeOutline16,
  IconDividerOutline16,
  IconFileOutline16,
  IconImageOutline16,
  IconItalicOutline16,
  IconLinkOutline16,
  IconListBulletOutline16,
  IconListOrderedOutline16,
  IconQuoteOutline16,
  IconRedoOutline16,
  IconTableOutline16,
  IconTodoOutline16,
  IconUndoOutline16,
} from '../base/icons.js'
import type { MarkdownFormatCommand } from './formatMarkdownDom.js'
import styles from './MarkdownEditorToolbar.module.css'

const preventMouseDown = (event: ReactMouseEvent<HTMLButtonElement>) => {
  // 保持编辑器内的选区，避免点击按钮时失焦
  event.preventDefault()
}

const ToolButton = ({
  icon,
  label,
  disabled,
  onClick,
}: {
  icon: ReactNode
  label: string
  disabled?: boolean
  onClick: () => void
}) => (
  <IconButton
    icon={icon}
    tooltip={label}
    tooltipPlacement="top"
    disabled={disabled}
    onMouseDown={preventMouseDown}
    onClick={onClick}
  />
)

/** 无法平铺时使用的分组菜单按钮：点击后在弹出菜单中展示该组全部功能 */
const GroupButton = ({ label, options }: { label: string; options: MenuOption[] }) => (
  <Menu options={options} align="start">
    {({ open, toggle }) => (
      <button
        type="button"
        className={clsx(styles.groupButton, open && styles.groupButtonOpen)}
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={preventMouseDown}
        onClick={toggle}
      >
        <span>{label}</span>
        <IconChevronDownOutline14 />
      </button>
    )}
  </Menu>
)

/** Markdown 编辑态格式工具栏：直接对预览 DOM 的选区执行格式命令 */
export const MarkdownEditorToolbar = memo(function MarkdownEditorToolbar({
  onCommand,
  onLink,
  onInsertImage,
  onInsertFile,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
}: {
  onCommand: (command: MarkdownFormatCommand) => void
  onLink: (url: string) => void
  onInsertImage: () => void
  onInsertFile: () => void
  onUndo: () => void
  onRedo: () => void
  canUndo: boolean
  canRedo: boolean
}) {
  const t = useTranslate()
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const [compact, setCompact] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)

  const updateLayout = useCallback(() => {
    const wrap = wrapRef.current
    const measure = measureRef.current
    if (!wrap || !measure) {
      return
    }
    // 按实际可用宽度决定平铺或分组，宽度放得下时始终完整平铺
    const next = measure.offsetWidth > wrap.clientWidth + 0.5
    setCompact((prev) => (prev === next ? prev : next))
  }, [])

  useLayoutEffect(() => {
    updateLayout()
    const wrap = wrapRef.current
    if (!wrap) {
      return
    }
    const observer = new ResizeObserver(updateLayout)
    observer.observe(wrap)
    let cancelled = false
    void document.fonts?.ready.then(() => {
      if (!cancelled) {
        updateLayout()
      }
    })
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [updateLayout])

  const closeLink = () => {
    setLinkOpen(false)
    setLinkUrl('')
  }
  const submitLink = () => {
    const url = linkUrl.trim()
    if (!url) {
      return
    }
    onLink(url)
    closeLink()
  }

  const headingOptions: MenuOption[] = [
    {
      key: 'heading1',
      label: t('filesFormatHeading1'),
      icon: <span className={styles.textIcon}>H1</span>,
      onSelect: () => onCommand('heading1'),
    },
    {
      key: 'heading2',
      label: t('filesFormatHeading2'),
      icon: <span className={styles.textIcon}>H2</span>,
      onSelect: () => onCommand('heading2'),
    },
    {
      key: 'heading3',
      label: t('filesFormatHeading3'),
      icon: <span className={styles.textIcon}>H3</span>,
      onSelect: () => onCommand('heading3'),
    },
  ]
  const styleOptions: MenuOption[] = [
    {
      key: 'bold',
      label: t('filesFormatBold'),
      icon: <IconBoldOutline16 />,
      onSelect: () => onCommand('bold'),
    },
    {
      key: 'italic',
      label: t('filesFormatItalic'),
      icon: <IconItalicOutline16 />,
      onSelect: () => onCommand('italic'),
    },
    {
      key: 'inlineCode',
      label: t('filesFormatInlineCode'),
      icon: <IconCodeOutline16 />,
      onSelect: () => onCommand('inlineCode'),
    },
    {
      key: 'codeBlock',
      label: t('filesFormatCodeBlock'),
      icon: <IconCodeBlockOutline16 />,
      onSelect: () => onCommand('codeBlock'),
    },
  ]
  const listOptions: MenuOption[] = [
    {
      key: 'bulletList',
      label: t('filesFormatBulletList'),
      icon: <IconListBulletOutline16 />,
      onSelect: () => onCommand('bulletList'),
    },
    {
      key: 'orderedList',
      label: t('filesFormatOrderedList'),
      icon: <IconListOrderedOutline16 />,
      onSelect: () => onCommand('orderedList'),
    },
    {
      key: 'todo',
      label: t('filesFormatTodo'),
      icon: <IconTodoOutline16 />,
      onSelect: () => onCommand('todo'),
    },
    {
      key: 'quote',
      label: t('filesFormatQuote'),
      icon: <IconQuoteOutline16 />,
      onSelect: () => onCommand('quote'),
    },
  ]
  const insertBlockOptions: MenuOption[] = [
    {
      key: 'link',
      label: t('filesFormatLink'),
      icon: <IconLinkOutline16 />,
      onSelect: () => setLinkOpen((open) => !open),
    },
    {
      key: 'table',
      label: t('filesFormatTable'),
      icon: <IconTableOutline16 />,
      onSelect: () => onCommand('table'),
    },
    {
      key: 'divider',
      label: t('filesFormatDivider'),
      icon: <IconDividerOutline16 />,
      onSelect: () => onCommand('divider'),
    },
  ]
  const insertAssetOptions: MenuOption[] = [
    {
      key: 'image',
      label: t('filesFormatInsertImage'),
      icon: <IconImageOutline16 />,
      onSelect: onInsertImage,
    },
    {
      key: 'file',
      label: t('filesFormatInsertFile'),
      icon: <IconFileOutline16 />,
      onSelect: onInsertFile,
    },
  ]
  const insertOptions: MenuOption[] = [...insertBlockOptions, ...insertAssetOptions]

  const renderFlatGroup = (options: MenuOption[]) => (
    <div className={styles.group}>
      {options.map((option) => (
        <ToolButton
          key={option.key}
          icon={option.icon}
          label={option.label}
          onClick={option.onSelect}
        />
      ))}
    </div>
  )

  const flatContent = (
    <>
      <div className={styles.group}>
        <ToolButton
          icon={<IconUndoOutline16 />}
          label={t('filesFormatUndo')}
          disabled={!canUndo}
          onClick={onUndo}
        />
        <ToolButton
          icon={<IconRedoOutline16 />}
          label={t('filesFormatRedo')}
          disabled={!canRedo}
          onClick={onRedo}
        />
      </div>
      <span className={styles.divider} aria-hidden="true" />
      {renderFlatGroup(headingOptions)}
      <span className={styles.divider} aria-hidden="true" />
      {renderFlatGroup(styleOptions)}
      <span className={styles.divider} aria-hidden="true" />
      {renderFlatGroup(listOptions)}
      <span className={styles.divider} aria-hidden="true" />
      {renderFlatGroup(insertBlockOptions)}
      <span className={styles.divider} aria-hidden="true" />
      {renderFlatGroup(insertAssetOptions)}
    </>
  )

  const compactContent = (
    <>
      <div className={styles.group}>
        <ToolButton
          icon={<IconUndoOutline16 />}
          label={t('filesFormatUndo')}
          disabled={!canUndo}
          onClick={onUndo}
        />
        <ToolButton
          icon={<IconRedoOutline16 />}
          label={t('filesFormatRedo')}
          disabled={!canRedo}
          onClick={onRedo}
        />
      </div>
      <span className={styles.divider} aria-hidden="true" />
      <div className={styles.group}>
        <GroupButton label={t('filesFormatGroupHeading')} options={headingOptions} />
        <GroupButton label={t('filesFormatGroupStyle')} options={styleOptions} />
        <GroupButton label={t('filesFormatGroupList')} options={listOptions} />
        <GroupButton label={t('filesFormatGroupInsert')} options={insertOptions} />
      </div>
    </>
  )

  return (
    <>
      <div ref={wrapRef} className={styles.wrapper}>
        <div className={styles.toolbar} role="toolbar" aria-label={t('filesFormatToolbar')}>
          {compact ? compactContent : flatContent}
        </div>
        {/* 隐藏的量测层：始终按完整平铺布局渲染，用于判断当前可用宽度是否放得下 */}
        <div ref={measureRef} className={clsx(styles.toolbar, styles.measure)} aria-hidden="true">
          {flatContent}
        </div>
      </div>
      {linkOpen ? (
        <form
          className={styles.linkRow}
          onSubmit={(event) => {
            event.preventDefault()
            submitLink()
          }}
        >
          <input
            className={styles.linkInput}
            value={linkUrl}
            aria-label={t('filesFormatLinkPlaceholder')}
            placeholder={t('filesFormatLinkPlaceholder')}
            autoFocus
            spellCheck={false}
            onChange={(event) => setLinkUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault()
                closeLink()
              }
            }}
          />
          <Button variant="primary" size="s" type="submit" disabled={!linkUrl.trim()}>
            {t('confirm')}
          </Button>
          <Button variant="outlined" size="s" onClick={closeLink}>
            {t('cancel')}
          </Button>
        </form>
      ) : null}
    </>
  )
})

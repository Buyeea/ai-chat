import { memo, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import {
  IconBoldOutline16,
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
  return (
    <>
      <div className={styles.toolbar} role="toolbar" aria-label={t('filesFormatToolbar')}>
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
          <ToolButton
            icon={<span className={styles.textIcon}>H1</span>}
            label={t('filesFormatHeading1')}
            onClick={() => onCommand('heading1')}
          />
          <ToolButton
            icon={<span className={styles.textIcon}>H2</span>}
            label={t('filesFormatHeading2')}
            onClick={() => onCommand('heading2')}
          />
          <ToolButton
            icon={<span className={styles.textIcon}>H3</span>}
            label={t('filesFormatHeading3')}
            onClick={() => onCommand('heading3')}
          />
        </div>
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.group}>
          <ToolButton
            icon={<IconBoldOutline16 />}
            label={t('filesFormatBold')}
            onClick={() => onCommand('bold')}
          />
          <ToolButton
            icon={<IconItalicOutline16 />}
            label={t('filesFormatItalic')}
            onClick={() => onCommand('italic')}
          />
          <ToolButton
            icon={<IconCodeOutline16 />}
            label={t('filesFormatInlineCode')}
            onClick={() => onCommand('inlineCode')}
          />
          <ToolButton
            icon={<IconCodeBlockOutline16 />}
            label={t('filesFormatCodeBlock')}
            onClick={() => onCommand('codeBlock')}
          />
        </div>
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.group}>
          <ToolButton
            icon={<IconListBulletOutline16 />}
            label={t('filesFormatBulletList')}
            onClick={() => onCommand('bulletList')}
          />
          <ToolButton
            icon={<IconListOrderedOutline16 />}
            label={t('filesFormatOrderedList')}
            onClick={() => onCommand('orderedList')}
          />
          <ToolButton
            icon={<IconTodoOutline16 />}
            label={t('filesFormatTodo')}
            onClick={() => onCommand('todo')}
          />
          <ToolButton
            icon={<IconQuoteOutline16 />}
            label={t('filesFormatQuote')}
            onClick={() => onCommand('quote')}
          />
        </div>
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.group}>
          <ToolButton
            icon={<IconLinkOutline16 />}
            label={t('filesFormatLink')}
            onClick={() => setLinkOpen((open) => !open)}
          />
          <ToolButton
            icon={<IconTableOutline16 />}
            label={t('filesFormatTable')}
            onClick={() => onCommand('table')}
          />
          <ToolButton
            icon={<IconDividerOutline16 />}
            label={t('filesFormatDivider')}
            onClick={() => onCommand('divider')}
          />
        </div>
        <span className={styles.divider} aria-hidden="true" />
        <div className={styles.group}>
          <ToolButton
            icon={<IconImageOutline16 />}
            label={t('filesFormatInsertImage')}
            onClick={onInsertImage}
          />
          <ToolButton
            icon={<IconFileOutline16 />}
            label={t('filesFormatInsertFile')}
            onClick={onInsertFile}
          />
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

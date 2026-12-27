import clsx from 'clsx'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { formatSize, getExtension } from '../../services/attachments.js'
import { useLocalFiles, type SelectedLocalFile } from '../../services/files/localFiles.js'
import { getPreviewKind, getPreviewMime, type PreviewKind } from '../../services/files/preview.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { openAddContextMenu } from '../contextMenu/addContext.js'
import { fileEntryContext, fileSelectionContext } from '../../services/topic/context.js'
import {
  IconChevronLeftOutline20,
  IconCloseOutline16,
  IconDownloadOutline16,
  IconFolderOutline20,
  IconRightUpOutline14,
} from '../base/icons.js'
import { Markdown } from '../markdown/Markdown.js'
import { FileIcon } from './FileIcon.js'
import styles from './FilesPage.module.css'

/** 文本类预览的最大体积，超过后只提供新窗口打开与下载 */
const TEXT_PREVIEW_MAX_BYTES = 2 * 1024 * 1024

type PreviewState = {
  file: SelectedLocalFile
  kind: PreviewKind
  status: 'loading' | 'ready' | 'error'
  url?: string
  text?: string
  size?: number
  tooLarge?: boolean
}

const openInNewTab = (url: string) => {
  const link = document.createElement('a')
  link.href = url
  link.target = '_blank'
  link.rel = 'noreferrer'
  document.body.append(link)
  link.click()
  link.remove()
}

const downloadFile = (url: string, name: string) => {
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
}

/**
 * 文件预览：读取选中的本机文件，按类型展示图片、PDF、文本/代码、Markdown、音频与视频；
 * 其余类型或过大的文本显示文件信息并提供新窗口打开、下载。
 */
export const FilePreview = ({
  onBack,
  onClose,
  topicEntry,
}: {
  onBack?: () => void
  /** 桌面端关闭预览 */
  onClose?: () => void
  /** 移动端预览页标题栏右侧的话题入口 */
  topicEntry?: ReactNode
}) => {
  const t = useTranslate()
  const selected = useLocalFiles((state) => state.selected)
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!selected) {
      setPreview(null)
      return
    }
    let active = true
    let createdUrl: string | null = null
    const kind = getPreviewKind(selected.name)
    setPreview({ file: selected, kind, status: 'loading' })
    const run = async () => {
      try {
        const file = await selected.handle.getFile()
        if (!active) {
          return
        }
        const mime = getPreviewMime(selected.name, file.type)
        // 复制成带正确 MIME 的 Blob，部分系统给不出本机文件的类型
        const blob = file.slice(0, file.size, mime)
        createdUrl = URL.createObjectURL(blob)
        if ((kind === 'text' || kind === 'markdown') && file.size > TEXT_PREVIEW_MAX_BYTES) {
          setPreview({
            file: selected,
            kind,
            status: 'ready',
            url: createdUrl,
            size: file.size,
            tooLarge: true,
          })
          return
        }
        const text = kind === 'text' || kind === 'markdown' ? await file.text() : undefined
        if (!active) {
          return
        }
        setPreview({
          file: selected,
          kind,
          status: 'ready',
          url: createdUrl,
          text,
          size: file.size,
        })
      } catch {
        if (active) {
          setPreview({ file: selected, kind, status: 'error' })
        }
      }
    }
    void run()
    return () => {
      active = false
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl)
      }
    }
  }, [selected])

  if (!selected) {
    return (
      <div className={styles.preview}>
        <div className={styles.emptyPreview}>
          <span className={styles.emptyIcon}>
            <IconFolderOutline20 />
          </span>
          <span>{t('filesSelectHint')}</span>
        </div>
      </div>
    )
  }

  const current = preview?.file === selected ? preview : null
  const ext = getExtension(selected.name)
  const meta = [ext, current?.size === undefined ? '' : formatSize(current.size)]
    .filter(Boolean)
    .join(' ')
  const fallback =
    current?.status === 'ready' && (current.tooLarge || current.kind === 'unsupported')
  const actionUrl = current?.status === 'ready' && current.url && !fallback ? current.url : null
  const markFailed = () =>
    setPreview((prev) => (prev && prev.file === selected ? { ...prev, status: 'error' } : prev))

  const renderBody = () => {
    if (!current || current.status === 'loading') {
      return <div className={styles.previewHint}>{t('filesPreviewLoading')}</div>
    }
    if (current.status === 'error' || !current.url) {
      return <div className={styles.previewHint}>{t('filesPreviewFailed')}</div>
    }
    const { kind, url, text, tooLarge } = current
    if (tooLarge || kind === 'unsupported') {
      return (
        <div className={styles.fallback}>
          <span className={styles.fallbackIcon}>
            <FileIcon ext={ext} />
          </span>
          <div className={styles.fallbackName}>{selected.name}</div>
          <div className={styles.fallbackMeta}>{meta}</div>
          <div className={styles.fallbackHint}>
            {tooLarge ? t('filesPreviewTooLarge') : t('filesPreviewUnsupported')}
          </div>
          <div className={styles.fallbackActions}>
            <Button variant="outlined" size="m" onClick={() => openInNewTab(url)}>
              {t('filesOpenInNewTab')}
            </Button>
            <Button variant="primary" size="m" onClick={() => downloadFile(url, selected.name)}>
              {t('filesDownload')}
            </Button>
          </div>
        </div>
      )
    }
    switch (kind) {
      case 'image':
        return (
          <div className={styles.mediaWrap}>
            <img className={styles.image} src={url} alt={selected.name} onError={markFailed} />
          </div>
        )
      case 'pdf':
        return <iframe className={styles.pdf} src={url} title={selected.name} />
      case 'text':
        return (
          <div className={styles.codeArea}>
            <pre className={styles.code}>{text ?? ''}</pre>
          </div>
        )
      case 'markdown':
        return (
          <div className={styles.markdownArea}>
            <Markdown
              content={text ?? ''}
              loading={false}
              cacheKey={selected.name}
              disableLink={false}
            />
          </div>
        )
      case 'audio':
        return (
          <div className={styles.mediaWrap}>
            <audio className={styles.audio} controls src={url} onError={markFailed} />
          </div>
        )
      case 'video':
        return (
          <div className={styles.mediaWrap}>
            <video className={styles.video} controls src={url} onError={markFailed} />
          </div>
        )
      default:
        return <div className={styles.previewHint}>{t('filesPreviewUnsupported')}</div>
    }
  }

  return (
    <div
      className={styles.preview}
      onContextMenu={
        selected
          ? (event) => {
              // 预览正文中选中了部分内容时，把选中片段作为上下文；否则添加整个文件
              const selection = window.getSelection()
              const body = bodyRef.current
              if (selection && !selection.isCollapsed && selection.rangeCount > 0 && body) {
                const range = selection.getRangeAt(0)
                const text = selection.toString().trim()
                if (text && body.contains(range.commonAncestorContainer)) {
                  openAddContextMenu(event, () =>
                    fileSelectionContext(selected.name, useLocalFiles.getState().path, text)
                  )
                  return
                }
              }
              openAddContextMenu(event, () =>
                fileEntryContext(
                  { kind: 'file', name: selected.name, handle: selected.handle },
                  useLocalFiles.getState().path
                )
              )
            }
          : undefined
      }
    >
      <div className={clsx(styles.previewHeader, onBack && styles.previewHeaderWithBack)}>
        {onBack ? (
          <IconButton
            size="xl"
            tone="primary"
            icon={<IconChevronLeftOutline20 />}
            aria-label={t('back')}
            onClick={onBack}
          />
        ) : null}
        <div className={styles.previewTitleWrap}>
          <div className={styles.previewName} title={selected.name} data-preview-name="true">
            {selected.name}
          </div>
          {meta ? <div className={styles.previewMeta}>{meta}</div> : null}
        </div>
        {actionUrl || topicEntry || onClose ? (
          <div className={styles.previewActions}>
            {topicEntry}
            {actionUrl ? (
              <>
                <IconButton
                  icon={<IconRightUpOutline14 />}
                  tooltip={t('filesOpenInNewTab')}
                  tooltipPlacement="bottom"
                  onClick={() => openInNewTab(actionUrl)}
                />
                <IconButton
                  icon={<IconDownloadOutline16 />}
                  tooltip={t('filesDownload')}
                  tooltipPlacement="bottom"
                  onClick={() => downloadFile(actionUrl, selected.name)}
                />
              </>
            ) : null}
            {onClose ? (
              <IconButton
                icon={<IconCloseOutline16 />}
                tooltip={t('close')}
                tooltipPlacement="bottom"
                onClick={onClose}
              />
            ) : null}
          </div>
        ) : null}
      </div>
      <div ref={bodyRef} className={styles.previewBody} data-preview-body="true">
        {renderBody()}
      </div>
    </div>
  )
}

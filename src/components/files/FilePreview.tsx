import clsx from 'clsx'
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react'
import { isMobileViewport, useIsMobile } from '../../app/viewport.js'
import { useTranslate, type TranslationMessage } from '../../i18n/index.js'
import { openUrlOrBlob, saveBlobFile } from '../../platform/system.js'
import { formatSize, getExtension } from '../../services/attachments.js'
import {
  saveLocalFile,
  useLocalFiles,
  type SelectedLocalFile,
} from '../../services/files/localFiles.js'
import { getPreviewKind, getPreviewMime, type PreviewKind } from '../../services/files/preview.js'
import { relativePath } from '../../services/files/relativePath.js'
import { domToMarkdown } from '../../services/markdown/fromDom.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { showToast } from '../base/toastState.js'
import { openAddContextMenu } from '../contextMenu/addContext.js'
import { openSelectionContextMenu } from '../contextMenu/selectionContextMenu.js'
import { PageWindowControls, pageTitleBarDragRegion } from '../titlebar/WindowControls.js'
import { fileEntryContext, fileSelectionContext } from '../../services/topic/context.js'
import { copyText, readClipboardText } from '../../utils/clipboard.js'
import {
  IconChevronLeftOutline20,
  IconCloseOutline16,
  IconDownloadOutline16,
  IconEditOutline16,
  IconFolderOutline20,
  IconTocOutline20,
} from '../base/icons.js'
import { useMarkdownIslandDelete } from './useMarkdownIslandDelete.js'
import { Markdown } from '../markdown/Markdown.js'
import { createLocalMarkdownResolver, LocalMarkdownContext } from '../markdown/localAssets.js'
import { FileIcon } from './FileIcon.js'
import { DocumentTocDrawer, DocumentTocPanel, DocumentTocTrigger } from './DocumentToc.js'
import { useDocumentToc } from './useDocumentToc.js'
import {
  AUTO_SAVE_DELAY_MS,
  abortSaveQueue,
  createSaveQueue,
  editSaveStatus,
  enqueueSave,
  finishSave,
  type SaveQueue,
} from './editorAutoSave.js'
import {
  canRedoHistory,
  canUndoHistory,
  createEditorHistory,
  recordEditorHistory,
  redoEditorHistory,
  undoEditorHistory,
  type EditorHistory,
} from './editorHistory.js'
import {
  InsertFileDialog,
  type InsertFileMode,
  type InsertFileSelection,
} from './InsertFileDialog.js'
import { MarkdownEditorToolbar } from './MarkdownEditorToolbar.js'
import {
  applyMarkdownFormat,
  insertMarkdownFile,
  insertMarkdownImage,
  insertMarkdownLink,
  type MarkdownFormatCommand,
} from './formatMarkdownDom.js'
import styles from './FilesPage.module.css'

/** 文本类预览与编辑的最大体积，超过后只提供新窗口打开与下载 */
const TEXT_PREVIEW_MAX_BYTES = 2 * 1024 * 1024

/** 撤销 / 重做后把光标放到内容末尾，便于继续输入 */
const focusEditorEnd = (root: HTMLDivElement) => {
  root.focus({ preventScroll: true })
  const selection = window.getSelection()
  if (!selection) {
    return
  }
  const contentRoot = root.querySelector(':scope > .ds-markdown')
  let target: Element | null = contentRoot
  while (target) {
    const last = target.lastElementChild
    if (!last || last.hasAttribute('data-md-island')) {
      break
    }
    const tag = last.tagName
    target = last
    if (tag === 'UL' || tag === 'OL' || tag === 'LI' || tag === 'BLOCKQUOTE' || tag === 'DIV') {
      continue
    }
    if (tag === 'TABLE') {
      const cell = last.querySelector('td:last-child, th:last-child')
      if (cell) {
        target = cell
      }
      break
    }
    break
  }
  const range = document.createRange()
  if (target) {
    range.selectNodeContents(target)
  } else {
    range.selectNodeContents(root)
  }
  range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}

/** 未保存的编辑草稿：按存储位置、目录与文件名记录，切换文件或页面后回来仍可继续保存或放弃 */
const fileDrafts = new Map<string, string>()

const draftKey = (locationId: string, path: string[], name: string) =>
  `${locationId}|${path.join('/')}|${name}`

if (typeof window !== 'undefined') {
  // 有未保存的草稿时，刷新或关闭页面前由浏览器提示确认
  window.addEventListener('beforeunload', (event) => {
    if (fileDrafts.size === 0) {
      return
    }
    event.preventDefault()
    event.returnValue = ''
  })
}

type PreviewState = {
  file: SelectedLocalFile
  kind: PreviewKind
  status: 'loading' | 'ready' | 'error'
  url?: string
  text?: string
  size?: number
  tooLarge?: boolean
}

type EditState = {
  /** 正在编辑的文件键，切换文件后不匹配的编辑状态不展示 */
  key: string
  /** 正在编辑的文件句柄，供切走或退出后的保存队列继续写回 */
  file: SelectedLocalFile
  /** 进入编辑时用于渲染的初始内容；编辑过程中保持不变，避免重建预览破坏光标 */
  initial: string
  /** 当前草稿 */
  draft: string
  /** 编辑前文件中已保存的内容，用于判断是否有改动 */
  base: string
  kind: 'markdown' | 'text'
  saving: boolean
  error: TranslationMessage | null
}

type SaveJob = {
  key: string
  file: SelectedLocalFile
  content: string
}

const isSameSaveTarget = (left: SaveJob, right: SaveJob) =>
  left.key === right.key && left.file === right.file

const openInNewTab = (url: string, name: string) => {
  void openUrlOrBlob(url, name).catch((error: unknown) => {
    // eslint-disable-next-line no-console
    console.error('[files] 打开预览失败', error)
  })
}

const downloadFile = (url: string, name: string) => {
  void (async () => {
    try {
      if (url.startsWith('blob:')) {
        const blob = await (await fetch(url)).blob()
        await saveBlobFile(name, blob)
        return
      }
      const link = document.createElement('a')
      link.href = url
      link.download = name
      document.body.append(link)
      link.click()
      link.remove()
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[files] 下载文件失败', error)
    }
  })()
}

/** 以纯文本方式粘贴，避免把外部富文本格式带进预览 DOM */
const insertPlainText = (text: string) => {
  try {
    return document.execCommand('insertText', false, text)
  } catch {
    return false
  }
}

/** 编辑区通过该句柄响应选中内容菜单的剪切与粘贴 */
type InplaceEditorActions = {
  cut: () => void
  paste: () => void
}

type EditorActionsRef = { current: InplaceEditorActions | null }

/**
 * Markdown 可编辑预览：保持渲染后的样式，直接在预览 DOM 上编辑；
 * 每次输入由 DOM 还原出 Markdown 草稿交给外层保存。
 */
const MarkdownInplaceEditor = memo(function MarkdownInplaceEditor({
  initial,
  label,
  baseDir,
  onChange,
  onSave,
  actionsRef,
}: {
  initial: string
  label: string
  /** 当前文档所在目录（相对存储位置根目录），用于计算插入资源的相对路径 */
  baseDir: string[]
  onChange: (value: string) => void
  onSave: () => void
  actionsRef?: EditorActionsRef
}) {
  const t = useTranslate()
  const ref = useRef<HTMLDivElement>(null)
  const savedRangeRef = useRef<Range | null>(null)
  const menuRangeRef = useRef<Range | null>(null)
  const insertedUrlsRef = useRef<string[]>([])
  const [insertMode, setInsertMode] = useState<InsertFileMode | null>(null)
  const [view, setView] = useState({ content: initial, revision: 0 })
  const [historyState, setHistoryState] = useState({ canUndo: false, canRedo: false })
  const historyRef = useRef<EditorHistory>(createEditorHistory(initial))
  useEffect(() => {
    ref.current?.focus()
  }, [])
  useEffect(() => {
    if (view.revision === 0) {
      return
    }
    const el = ref.current
    if (el) {
      focusEditorEnd(el)
    }
  }, [view.revision])
  useEffect(
    () => () => {
      // 编辑器关闭时释放插入图片使用的临时地址
      insertedUrlsRef.current.forEach((url) => URL.revokeObjectURL(url))
      insertedUrlsRef.current = []
    },
    []
  )
  useEffect(() => {
    // 切换选区时记住编辑器内的选区，供工具栏在焦点离开编辑器后恢复
    const handleSelectionChange = () => {
      const el = ref.current
      const selection = window.getSelection()
      if (!el || !selection || selection.rangeCount === 0) {
        return
      }
      const range = selection.getRangeAt(0)
      if (el.contains(range.commonAncestorContainer)) {
        savedRangeRef.current = range.cloneRange()
      }
    }
    document.addEventListener('selectionchange', handleSelectionChange)
    return () => document.removeEventListener('selectionchange', handleSelectionChange)
  }, [])
  const handleContextMenu = useCallback(() => {
    // 打开菜单前快照非空选区，避免点击菜单项时选区被折叠影响剪切与粘贴
    const el = ref.current
    const selection = window.getSelection()
    const range =
      selection && !selection.isCollapsed && selection.rangeCount > 0
        ? selection.getRangeAt(0)
        : null
    menuRangeRef.current =
      el && range && el.contains(range.commonAncestorContainer) ? range.cloneRange() : null
  }, [])
  const syncHistoryState = useCallback(() => {
    const history = historyRef.current
    const canUndo = canUndoHistory(history)
    const canRedo = canRedoHistory(history)
    setHistoryState((prev) =>
      prev.canUndo === canUndo && prev.canRedo === canRedo ? prev : { canUndo, canRedo }
    )
  }, [])
  const recordHistory = useCallback(
    (value: string, typing: boolean) => {
      recordEditorHistory(historyRef.current, value, typing, Date.now())
      syncHistoryState()
    },
    [syncHistoryState]
  )
  const commitChange = useCallback(
    (el: HTMLDivElement, typing = false) => {
      const value = domToMarkdown(el)
      recordHistory(value, typing)
      onChange(value)
    },
    [onChange, recordHistory]
  )
  useMarkdownIslandDelete(ref, commitChange)
  const applyHistoryContent = useCallback(
    (content: string) => {
      // 重新挂载渲染组件以恢复快照对应的 DOM
      setView((prev) => ({ content, revision: prev.revision + 1 }))
      syncHistoryState()
      onChange(content)
    },
    [onChange, syncHistoryState]
  )
  const undo = useCallback(() => {
    const content = undoEditorHistory(historyRef.current)
    if (content !== null) {
      applyHistoryContent(content)
    }
  }, [applyHistoryContent])
  const redo = useCallback(() => {
    const content = redoEditorHistory(historyRef.current)
    if (content !== null) {
      applyHistoryContent(content)
    }
  }, [applyHistoryContent])
  const handleInput = useCallback(() => {
    if (ref.current) {
      commitChange(ref.current, true)
    }
  }, [commitChange])
  const handleCommand = useCallback(
    (command: MarkdownFormatCommand) => {
      const el = ref.current
      if (!el) {
        return
      }
      const changed = applyMarkdownFormat(el, command, savedRangeRef.current, {
        tableColumnLabel: t('filesFormatTableColumn'),
        todoText: t('filesFormatTodoItem'),
      })
      if (changed) {
        commitChange(el)
      }
    },
    [commitChange, t]
  )
  const handleLink = useCallback(
    (url: string) => {
      const el = ref.current
      if (!el) {
        return
      }
      if (insertMarkdownLink(el, url, savedRangeRef.current)) {
        commitChange(el)
      }
    },
    [commitChange]
  )
  const openImagePicker = useCallback(() => setInsertMode('image'), [])
  const openFilePicker = useCallback(() => setInsertMode('file'), [])
  const handlePick = useCallback(
    (mode: InsertFileMode, selection: InsertFileSelection) => {
      const el = ref.current
      if (!el) {
        return
      }
      const relative = relativePath(baseDir, selection.path)
      if (mode === 'file') {
        if (insertMarkdownFile(el, selection.name, relative, savedRangeRef.current)) {
          commitChange(el)
        }
        return
      }
      void (async () => {
        try {
          const file = await selection.handle.getFile()
          if (ref.current !== el) {
            return
          }
          const blob = new Blob([file], { type: getPreviewMime(selection.name, file.type) })
          const src = URL.createObjectURL(blob)
          if (!insertMarkdownImage(el, selection.name, relative, src, savedRangeRef.current)) {
            URL.revokeObjectURL(src)
            return
          }
          insertedUrlsRef.current.push(src)
          commitChange(el)
        } catch {
          showToast({ key: 'filesOperationFailed', type: 'error' })
        }
      })()
    },
    [baseDir, commitChange]
  )
  const handleClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const el = ref.current
      if (!el) {
        return
      }
      const target = event.target
      if (!(target instanceof Element)) {
        return
      }
      const checkbox = target.closest('.ds-markdown-task-checkbox')
      if (!checkbox || !el.contains(checkbox) || !checkbox.closest('.ds-markdown-task-list-item')) {
        return
      }
      const checked = (checkbox.textContent ?? '').includes('☑')
      checkbox.textContent = checked ? '□  ' : '☑  '
      el.focus({ preventScroll: true })
      commitChange(el)
    },
    [commitChange]
  )
  const insertText = useCallback(
    (el: HTMLDivElement, text: string) => {
      if (!insertPlainText(text)) {
        const selection = window.getSelection()
        if (!selection || selection.rangeCount === 0) {
          return
        }
        const range = selection.getRangeAt(0)
        if (!el.contains(range.commonAncestorContainer)) {
          return
        }
        range.deleteContents()
        const node = document.createTextNode(text)
        range.insertNode(node)
        range.setStartAfter(node)
        range.collapse(true)
        selection.removeAllRanges()
        selection.addRange(range)
      }
      const selection = window.getSelection()
      if (selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0)
        if (el.contains(range.commonAncestorContainer)) {
          savedRangeRef.current = range.cloneRange()
        }
      }
      commitChange(el)
    },
    [commitChange]
  )
  const handlePaste = useCallback(
    (event: ClipboardEvent<HTMLDivElement>) => {
      event.preventDefault()
      const text = event.clipboardData.getData('text/plain')
      const el = ref.current
      if (!text || !el) {
        return
      }
      insertText(el, text)
    },
    [insertText]
  )
  const selectionRange = useCallback((): Range | null => {
    const el = ref.current
    const range = menuRangeRef.current ?? savedRangeRef.current
    if (!el || !range || range.collapsed || !el.contains(range.commonAncestorContainer)) {
      return null
    }
    return range
  }, [])
  const cutSelection = useCallback(() => {
    const el = ref.current
    const range = selectionRange()
    if (!el || !range) {
      return
    }
    const text = range.toString()
    if (!text) {
      return
    }
    void copyText(text).then((copied) => {
      if (ref.current !== el) {
        return
      }
      if (!copied) {
        showToast({ key: 'cutFailed', type: 'error' })
        return
      }
      const next = range.cloneRange()
      next.deleteContents()
      next.collapse(true)
      menuRangeRef.current = null
      el.focus({ preventScroll: true })
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(next)
      savedRangeRef.current = next.cloneRange()
      commitChange(el)
      showToast({ key: 'cutDone' })
    })
  }, [commitChange, selectionRange])
  const pasteSelection = useCallback(() => {
    const el = ref.current
    if (!el) {
      return
    }
    void readClipboardText().then((text) => {
      if (ref.current !== el) {
        return
      }
      if (text === null) {
        showToast({ key: 'pasteFailed', type: 'error' })
        return
      }
      if (!text) {
        return
      }
      const range = selectionRange()
      menuRangeRef.current = null
      el.focus({ preventScroll: true })
      const selection = window.getSelection()
      if (range && selection) {
        selection.removeAllRanges()
        selection.addRange(range)
      }
      insertText(el, text)
      showToast({ key: 'pasteDone' })
    })
  }, [insertText, selectionRange])
  useEffect(() => {
    if (!actionsRef) {
      return
    }
    actionsRef.current = { cut: cutSelection, paste: pasteSelection }
    return () => {
      actionsRef.current = null
    }
  }, [actionsRef, cutSelection, pasteSelection])
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) {
        return
      }
      const key = event.key.toLowerCase()
      if (key === 's') {
        event.preventDefault()
        onSave()
        return
      }
      if (key === 'z') {
        event.preventDefault()
        if (event.shiftKey) {
          redo()
        } else {
          undo()
        }
        return
      }
      if (key === 'y') {
        event.preventDefault()
        redo()
        return
      }
      if (key === 'b') {
        event.preventDefault()
        handleCommand('bold')
        return
      }
      if (key === 'i') {
        event.preventDefault()
        handleCommand('italic')
      }
    },
    [handleCommand, onSave, redo, undo]
  )
  return (
    <>
      <MarkdownEditorToolbar
        onCommand={handleCommand}
        onLink={handleLink}
        onInsertImage={openImagePicker}
        onInsertFile={openFilePicker}
        onUndo={undo}
        onRedo={redo}
        canUndo={historyState.canUndo}
        canRedo={historyState.canRedo}
      />
      <div
        ref={ref}
        className={clsx(styles.markdownArea, styles.markdownAreaEditing)}
        data-markdown-scroll="true"
        data-selection-context-menu="true"
        data-markdown-editing="true"
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        role="textbox"
        aria-multiline="true"
        aria-label={label}
        onInput={handleInput}
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        onPaste={handlePaste}
        onKeyDown={handleKeyDown}
        onDrop={(event) => event.preventDefault()}
      >
        <Markdown
          key={`file-editor-${view.revision}`}
          content={view.content}
          source={view.content}
          loading={false}
          cacheKey="file-editor"
          disableLink={false}
        />
      </div>
      {insertMode ? (
        <InsertFileDialog
          mode={insertMode}
          onClose={() => setInsertMode(null)}
          onSelect={(selection) => {
            const mode = insertMode
            setInsertMode(null)
            handlePick(mode, selection)
          }}
        />
      ) : null}
    </>
  )
})

/** 纯文本 / 代码文件编辑：与预览一致的等宽区域，用文本域承载以完整保留空白与换行 */
const TextInplaceEditor = memo(function TextInplaceEditor({
  value,
  label,
  onChange,
  onSave,
  actionsRef,
}: {
  value: string
  label: string
  onChange: (value: string) => void
  onSave: () => void
  actionsRef?: EditorActionsRef
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const pendingCaretRef = useRef<{ start: number; end: number } | null>(null)
  useEffect(() => {
    const caret = pendingCaretRef.current
    const el = ref.current
    if (!caret || !el) {
      return
    }
    pendingCaretRef.current = null
    el.focus({ preventScroll: true })
    el.setSelectionRange(caret.start, caret.end)
  }, [value])
  const cutSelection = useCallback(() => {
    const el = ref.current
    if (!el) {
      return
    }
    const start = el.selectionStart ?? 0
    const end = el.selectionEnd ?? 0
    if (end <= start) {
      return
    }
    const text = value.slice(start, end)
    void copyText(text).then((copied) => {
      if (ref.current !== el) {
        return
      }
      if (!copied) {
        showToast({ key: 'cutFailed', type: 'error' })
        return
      }
      pendingCaretRef.current = { start, end: start }
      onChange(value.slice(0, start) + value.slice(end))
      showToast({ key: 'cutDone' })
    })
  }, [onChange, value])
  const pasteSelection = useCallback(() => {
    const el = ref.current
    if (!el) {
      return
    }
    const start = el.selectionStart ?? 0
    const end = el.selectionEnd ?? 0
    void readClipboardText().then((text) => {
      if (ref.current !== el) {
        return
      }
      if (text === null) {
        showToast({ key: 'pasteFailed', type: 'error' })
        return
      }
      if (!text) {
        return
      }
      const caret = start + text.length
      pendingCaretRef.current = { start: caret, end: caret }
      onChange(value.slice(0, start) + text + value.slice(end))
      showToast({ key: 'pasteDone' })
    })
  }, [onChange, value])
  useEffect(() => {
    if (!actionsRef) {
      return
    }
    actionsRef.current = { cut: cutSelection, paste: pasteSelection }
    return () => {
      actionsRef.current = null
    }
  }, [actionsRef, cutSelection, pasteSelection])
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        onSave()
      }
    },
    [onSave]
  )
  return (
    <div className={clsx(styles.codeArea, styles.codeAreaEditing)}>
      <textarea
        ref={ref}
        className={styles.codeEditor}
        data-selection-context-menu="true"
        value={value}
        aria-label={label}
        autoFocus
        spellCheck={false}
        wrap="off"
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
      />
    </div>
  )
})

/**
 * 文件预览：读取选中的本机文件，按类型展示图片、PDF、文本/代码、Markdown、音频与视频；
 * 其余类型或过大的文本显示文件信息并提供新窗口打开、下载。
 * 可写位置中的文本与 Markdown 支持在预览样式下直接编辑并写回文件，未保存的草稿在切换文件后保留。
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
  const locationId = useLocalFiles((state) => state.locationId)
  const path = useLocalFiles((state) => state.path)
  const writable = useLocalFiles((state) => state.writable)
  const [preview, setPreview] = useState<PreviewState | null>(null)
  const [editing, setEditing] = useState<EditState | null>(null)
  const editingRef = useRef<EditState | null>(null)
  const [renderRevision, setRenderRevision] = useState(0)
  const bodyRef = useRef<HTMLDivElement>(null)
  const editorActionsRef = useRef<InplaceEditorActions | null>(null)
  const urlRef = useRef<string | null>(null)
  const mountedRef = useRef(true)
  const saveQueueRef = useRef<SaveQueue<SaveJob>>(createSaveQueue<SaveJob>())
  const saveWaitersRef = useRef<Array<(ok: boolean) => void>>([])
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  // 文件预览页内 Markdown 的本地相对路径解析器：预览态可点击文件标签打开，编辑态只负责显示
  const localResolver = useMemo(
    () => createLocalMarkdownResolver(path, locationId),
    [locationId, path]
  )
  const editorResolver = useMemo(() => ({ resolve: localResolver.resolve }), [localResolver])

  /** 同步更新编辑状态与最新引用，供异步保存与事件回调始终读到最新草稿 */
  const applyEditing = useCallback((updater: (prev: EditState | null) => EditState | null) => {
    const next = updater(editingRef.current)
    if (next === editingRef.current) {
      return
    }
    editingRef.current = next
    setEditing(next)
  }, [])

  const updateDraft = useCallback(
    (value: string) => {
      applyEditing((prev) => {
        if (!prev) {
          return prev
        }
        if (value === prev.base) {
          fileDrafts.delete(prev.key)
        } else {
          fileDrafts.set(prev.key, value)
        }
        if (prev.draft === value && prev.error === null) {
          return prev
        }
        return { ...prev, draft: value, error: null }
      })
    },
    [applyEditing]
  )

  const settleSaveWaiters = useCallback((ok: boolean) => {
    const waiters = saveWaitersRef.current
    saveWaitersRef.current = []
    for (const resolve of waiters) {
      resolve(ok)
    }
  }, [])

  /** 顺序执行保存队列：在途期间的新改动合并为最新一份，当前保存结束后继续写回 */
  const runSaveQueue = useCallback(
    async (queue: SaveQueue<SaveJob>, firstJob: SaveJob) => {
      let job: SaveJob | null = firstJob
      while (job) {
        const jobKey = job.key
        const jobFile = job.file
        const active = editingRef.current
        const activeMatches = active !== null && active.key === jobKey && active.file === jobFile
        // 编辑中且草稿已回到已保存内容时跳过；否则总是写回最新草稿，避免旧任务覆盖新输入
        const skip = activeMatches && active.draft === active.base
        const content = activeMatches ? active.draft : job.content
        if (!skip) {
          applyEditing((prev) =>
            prev &&
            prev.key === jobKey &&
            prev.file === jobFile &&
            (!prev.saving || prev.error !== null)
              ? { ...prev, saving: true, error: null }
              : prev
          )
          const result = await saveLocalFile(jobFile, content)
          if (result) {
            abortSaveQueue(queue)
            applyEditing((prev) => {
              if (!prev) {
                return prev
              }
              const matched = prev.key === jobKey && prev.file === jobFile
              const nextError = matched ? result : prev.error
              if (!prev.saving && prev.error === nextError) {
                return prev
              }
              return { ...prev, saving: false, error: nextError }
            })
            settleSaveWaiters(false)
            return
          }
          if (fileDrafts.get(jobKey) === content) {
            fileDrafts.delete(jobKey)
          }
          if (mountedRef.current && useLocalFiles.getState().selected === jobFile) {
            const blob = new Blob([content], { type: getPreviewMime(jobFile.name) })
            const url = URL.createObjectURL(blob)
            if (urlRef.current) {
              URL.revokeObjectURL(urlRef.current)
            }
            urlRef.current = url
            setPreview((prev) =>
              prev && prev.file === jobFile
                ? { ...prev, text: content, size: blob.size, url }
                : prev
            )
          }
          applyEditing((prev) =>
            prev && prev.key === jobKey && prev.file === jobFile
              ? { ...prev, base: content, error: null }
              : prev
          )
        }
        job = finishSave(queue)
      }
      applyEditing((prev) => (prev && prev.saving ? { ...prev, saving: false } : prev))
      settleSaveWaiters(true)
    },
    [applyEditing, settleSaveWaiters]
  )

  /**
   * 立即触发保存并等待队列清空：
   * job 为 null 时只等待进行中的保存结束；返回 false 表示有保存失败。
   */
  const flushSave = useCallback(
    (job: SaveJob | null): Promise<boolean> => {
      const queue = saveQueueRef.current
      if (!job && !queue.running) {
        return Promise.resolve(true)
      }
      const promise = new Promise<boolean>((resolve) => {
        saveWaitersRef.current.push(resolve)
      })
      if (job) {
        applyEditing((prev) =>
          prev && prev.key === job.key && prev.file === job.file && !prev.saving
            ? { ...prev, saving: true, error: null }
            : prev
        )
        const first = enqueueSave(queue, job, isSameSaveTarget)
        if (first) {
          void runSaveQueue(queue, first)
        }
      }
      return promise
    },
    [applyEditing, runSaveQueue]
  )

  /** 手动保存（Ctrl / Cmd + S）：立即写回当前草稿 */
  const requestSave = useCallback(() => {
    const current = editingRef.current
    if (!current || current.draft === current.base) {
      return
    }
    void flushSave({ key: current.key, file: current.file, content: current.draft })
  }, [flushSave])

  useEffect(() => {
    if (!selected) {
      applyEditing(() => null)
      setPreview(null)
      return
    }
    let active = true
    const kind = getPreviewKind(selected.name)
    const state = useLocalFiles.getState()
    const key = draftKey(state.locationId, state.path, selected.name)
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
        const url = URL.createObjectURL(blob)
        if (urlRef.current) {
          URL.revokeObjectURL(urlRef.current)
        }
        urlRef.current = url
        if ((kind === 'text' || kind === 'markdown') && file.size > TEXT_PREVIEW_MAX_BYTES) {
          setPreview({
            file: selected,
            kind,
            status: 'ready',
            url,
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
          url,
          text,
          size: file.size,
        })
        if (text === undefined) {
          return
        }
        const editKind = kind === 'markdown' ? 'markdown' : 'text'
        // 该文件有未保存的草稿时直接回到编辑状态，继续保存或放弃
        const draft = fileDrafts.get(key)
        if (draft === text) {
          fileDrafts.delete(key)
        } else if (draft !== undefined) {
          applyEditing(() => ({
            key,
            file: selected,
            initial: draft,
            draft,
            base: text,
            kind: editKind,
            saving: false,
            error: null,
          }))
          return
        }
        // 桌面端打开或切换文件时直接进入编辑；移动端仍需点击编辑按钮
        if (!isMobileViewport() && state.writable) {
          applyEditing(() => ({
            key,
            file: selected,
            initial: text,
            draft: text,
            base: text,
            kind: editKind,
            saving: false,
            error: null,
          }))
        }
      } catch {
        if (active) {
          setPreview({ file: selected, kind, status: 'error' })
        }
      }
    }
    void run()
    return () => {
      active = false
      // 切换文件或离开页面时，立即触发仍未保存的改动
      const currentEdit = editingRef.current
      if (currentEdit) {
        if (currentEdit.draft !== currentEdit.base) {
          void flushSave({
            key: currentEdit.key,
            file: currentEdit.file,
            content: currentEdit.draft,
          })
        }
        applyEditing(() => null)
      }
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current)
        urlRef.current = null
      }
    }
  }, [selected, applyEditing, flushSave])

  // 停止输入一段时间后自动保存当前草稿
  const autoSaveDraft =
    editing && editing.key === draftKey(locationId, path, selected?.name ?? '')
      ? editing.draft
      : undefined
  const autoSaveFile = editing?.file
  useEffect(() => {
    if (autoSaveDraft === undefined || !autoSaveFile) {
      return
    }
    const current = editingRef.current
    if (!current || current.draft === current.base) {
      return
    }
    const timer = window.setTimeout(() => {
      const latest = editingRef.current
      if (!latest || latest.draft === latest.base) {
        return
      }
      void flushSave({
        key: latest.key,
        file: latest.file,
        content: latest.draft,
      })
    }, AUTO_SAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [autoSaveDraft, autoSaveFile, flushSave])

  const isMobile = useIsMobile()
  const [tocOpen, setTocOpen] = useState(false)
  const [tocDrawerOpen, setTocDrawerOpen] = useState(false)
  const tocResetKey = selected ? draftKey(locationId, path, selected.name) : ''
  const tocEditing =
    editing !== null && selected !== null && editing.key === tocResetKey ? editing : null
  const tocEnabled =
    selected !== null &&
    (tocEditing
      ? tocEditing.kind === 'markdown'
      : preview !== null &&
        preview.file === selected &&
        preview.status === 'ready' &&
        !preview.tooLarge &&
        preview.kind === 'markdown')
  const {
    headings: tocHeadings,
    rows: tocRows,
    activeIndex: tocActiveIndex,
    toggleCollapsed: toggleTocCollapsed,
    scrollToHeading,
  } = useDocumentToc({ bodyRef, enabled: tocEnabled, resetKey: tocResetKey })
  useEffect(() => {
    setTocOpen(false)
    setTocDrawerOpen(false)
  }, [tocResetKey])
  useEffect(() => {
    if (tocHeadings.length === 0) {
      setTocOpen(false)
      setTocDrawerOpen(false)
    }
  }, [tocHeadings.length])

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
  const editKey = draftKey(locationId, path, selected.name)
  const activeEdit = editing && editing.key === editKey ? editing : null
  const saveStatus = activeEdit
    ? editSaveStatus(activeEdit.draft, activeEdit.base, activeEdit.saving)
    : null
  const editable =
    activeEdit === null &&
    writable &&
    current?.status === 'ready' &&
    !current.tooLarge &&
    (current.kind === 'text' || current.kind === 'markdown')
  const ext = getExtension(selected.name)
  const baseMeta = [ext, current?.size === undefined ? '' : formatSize(current.size)]
    .filter(Boolean)
    .join(' ')
  const meta = saveStatus
    ? [
        baseMeta,
        t(
          saveStatus === 'saving'
            ? 'filesSaving'
            : saveStatus === 'unsaved'
              ? 'filesUnsaved'
              : 'filesSaved'
        ),
      ]
        .filter(Boolean)
        .join(' · ')
    : baseMeta
  const fallback =
    current?.status === 'ready' && (current.tooLarge || current.kind === 'unsupported')
  const actionUrl = current?.status === 'ready' && current.url && !fallback ? current.url : null
  const markFailed = () =>
    setPreview((prev) => (prev && prev.file === selected ? { ...prev, status: 'error' } : prev))

  const startEdit = () => {
    if (!current || current.text === undefined) {
      return
    }
    const text = current.text
    applyEditing(() => ({
      key: editKey,
      file: current.file,
      initial: text,
      draft: text,
      base: text,
      kind: current.kind === 'markdown' ? 'markdown' : 'text',
      saving: false,
      error: null,
    }))
  }

  /** 完成编辑：有未保存改动时先保存，失败则保留编辑态与错误提示 */
  const finishEdit = async () => {
    const active = editingRef.current
    if (!active) {
      return
    }
    if (active.draft === active.base && !saveQueueRef.current.running) {
      fileDrafts.delete(active.key)
    } else {
      let ok =
        active.draft === active.base
          ? await flushSave(null)
          : await flushSave({ key: active.key, file: active.file, content: active.draft })
      if (!ok) {
        return
      }
      // 等待保存期间若又有改动，继续保存最新草稿
      let latest = editingRef.current
      while (latest && latest.key === active.key && latest.draft !== latest.base) {
        ok = await flushSave({ key: latest.key, file: latest.file, content: latest.draft })
        if (!ok) {
          return
        }
        latest = editingRef.current
      }
    }
    const latest = editingRef.current
    if (!latest || latest.key !== active.key) {
      return
    }
    applyEditing(() => null)
    // 直接编辑时已改动过预览 DOM，重新挂载以恢复为文件内容
    setRenderRevision((revision) => revision + 1)
  }

  const hasToc = tocHeadings.length > 0
  const markdownBody =
    activeEdit !== null
      ? activeEdit.kind === 'markdown'
      : current?.status === 'ready' && !current.tooLarge && current.kind === 'markdown'

  /** Markdown 文档正文：桌面端目录从左侧覆盖文件目录侧边栏，正文保持原有宽度 */
  const renderDocumentLayout = (content: ReactNode, editingMode: boolean) => {
    const desktopToc = !isMobile && hasToc
    const showTrigger = desktopToc && !tocOpen
    return (
      <div className={styles.documentLayout}>
        {desktopToc ? (
          <DocumentTocPanel
            open={tocOpen}
            rows={tocRows}
            activeIndex={tocActiveIndex}
            onToggle={toggleTocCollapsed}
            onSelect={scrollToHeading}
            onClose={() => setTocOpen(false)}
          />
        ) : null}
        <div className={styles.documentMain}>
          {showTrigger ? (
            <DocumentTocTrigger editing={editingMode} onOpen={() => setTocOpen(true)} />
          ) : null}
          {content}
        </div>
      </div>
    )
  }

  const renderBody = () => {
    if (activeEdit) {
      const content = (
        <>
          {activeEdit.kind === 'markdown' ? (
            <MarkdownInplaceEditor
              key={`edit-${activeEdit.key}`}
              initial={activeEdit.initial}
              label={t('filesEditorLabel')}
              baseDir={path}
              onChange={updateDraft}
              onSave={requestSave}
              actionsRef={editorActionsRef}
            />
          ) : (
            <TextInplaceEditor
              value={activeEdit.draft}
              label={t('filesEditorLabel')}
              onChange={updateDraft}
              onSave={requestSave}
              actionsRef={editorActionsRef}
            />
          )}
          {activeEdit.error ? (
            <div className={styles.editorError} role="alert">
              {t(activeEdit.error.key, activeEdit.error.params)}
            </div>
          ) : null}
        </>
      )
      return activeEdit.kind === 'markdown' ? renderDocumentLayout(content, true) : content
    }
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
            <Button variant="outlined" size="m" onClick={() => openInNewTab(url, selected.name)}>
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
        return renderDocumentLayout(
          <div className={styles.markdownArea} data-markdown-scroll="true">
            <Markdown
              key={`view-${renderRevision}-${selected.name}`}
              content={text ?? ''}
              loading={false}
              cacheKey={selected.name}
              disableLink={false}
            />
          </div>,
          false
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

  /** 当前右键或长按位置选中的文本：编辑文本域取选区内容，其余按预览正文选区 */
  const contextMenuSelection = (event: ReactMouseEvent): string => {
    const body = bodyRef.current
    const target = event.target
    if (body && target instanceof HTMLTextAreaElement && body.contains(target)) {
      const start = target.selectionStart ?? 0
      const end = target.selectionEnd ?? 0
      return end > start ? target.value.slice(start, end).trim() : ''
    }
    const selection = window.getSelection()
    if (
      body &&
      selection &&
      !selection.isCollapsed &&
      selection.rangeCount > 0 &&
      body.contains(selection.getRangeAt(0).commonAncestorContainer)
    ) {
      return selection.toString().trim()
    }
    return ''
  }

  return (
    <div
      className={styles.preview}
      onContextMenu={
        selected
          ? (event) => {
              // 选中部分内容时：预览弹出复制与引用到话题，编辑时增加剪切与粘贴；否则引用整个文件
              const text = contextMenuSelection(event)
              if (text) {
                event.preventDefault()
                event.stopPropagation()
                openSelectionContextMenu({
                  x: event.clientX,
                  y: event.clientY,
                  text,
                  editing: activeEdit !== null,
                  onCut: () => editorActionsRef.current?.cut(),
                  onPaste: () => editorActionsRef.current?.paste(),
                  addContext: () =>
                    fileSelectionContext(selected.name, useLocalFiles.getState().path, text),
                  t,
                })
                return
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
      <div
        className={clsx(styles.previewHeader, onBack && styles.previewHeaderWithBack)}
        data-tauri-drag-region={isMobile ? pageTitleBarDragRegion : undefined}
      >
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
        {activeEdit || actionUrl || topicEntry || onClose || (isMobile && hasToc) ? (
          <div className={clsx(styles.previewActions, activeEdit && styles.previewActionsEditing)}>
            {activeEdit ? (
              <>
                {isMobile && hasToc ? (
                  <IconButton
                    icon={<IconTocOutline20 />}
                    tooltip={t('filesTocOpen')}
                    tooltipPlacement="bottom"
                    onClick={() => setTocDrawerOpen(true)}
                  />
                ) : null}
                <Button variant="primary" size="s" onClick={() => void finishEdit()}>
                  {t('filesEditDone')}
                </Button>
              </>
            ) : (
              <>
                {topicEntry}
                {isMobile && hasToc ? (
                  <IconButton
                    icon={<IconTocOutline20 />}
                    tooltip={t('filesTocOpen')}
                    tooltipPlacement="bottom"
                    onClick={() => setTocDrawerOpen(true)}
                  />
                ) : null}
                {editable ? (
                  <IconButton
                    icon={<IconEditOutline16 />}
                    tooltip={t('filesEdit')}
                    tooltipPlacement="bottom"
                    onClick={startEdit}
                  />
                ) : null}
                {actionUrl ? (
                  <IconButton
                    icon={<IconDownloadOutline16 />}
                    tooltip={t('filesDownload')}
                    tooltipPlacement="bottom"
                    onClick={() => downloadFile(actionUrl, selected.name)}
                  />
                ) : null}
                {onClose ? (
                  <IconButton
                    icon={<IconCloseOutline16 />}
                    tooltip={t('close')}
                    tooltipPlacement="bottom"
                    onClick={onClose}
                  />
                ) : null}
              </>
            )}
          </div>
        ) : null}
        <PageWindowControls />
      </div>
      <LocalMarkdownContext.Provider value={activeEdit ? editorResolver : localResolver}>
        <div
          ref={bodyRef}
          className={clsx(styles.previewBody, markdownBody && styles.previewBodyDocument)}
          data-preview-body="true"
        >
          {renderBody()}
        </div>
      </LocalMarkdownContext.Provider>
      {isMobile && tocDrawerOpen && hasToc ? (
        <DocumentTocDrawer
          headings={tocHeadings}
          activeIndex={tocActiveIndex}
          onSelect={scrollToHeading}
          onClose={() => setTocDrawerOpen(false)}
        />
      ) : null}
    </div>
  )
}

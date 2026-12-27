import clsx from 'clsx'
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent as ReactClipboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import {
  IconCheckOutline16,
  IconGlobeLanguageOutline14,
  IconModelOutline14,
  IconPaperclipOutline16,
  IconSendOutline16,
  IconStopFill16,
  IconThinkOutline14,
} from '../base/icons.js'
import {
  getModelApiUrl,
  setSearch,
  setTopicModel,
  setThinking,
  useSettings,
  type ModelBackend,
  type ModelConfig,
} from '../../services/settings.js'
import { useIsMobile } from '../../app/viewport.js'
import { sendMessage, stopReply, useTopicStore } from '../../services/topic/store.js'
import {
  addDraftContexts,
  addDraftFiles,
  EMPTY_DRAFT,
  getDraft,
  prepareDraftMessage,
  removeDraftAttachment,
  removeDraftContext,
  retryDraftAttachment,
  setDraftEditorText,
  useDrafts,
} from '../../services/topic/drafts.js'
import {
  contextMarker,
  extractContextIds,
  removeContextMarkers,
} from '../../services/topic/contextMarkers.js'
import { registerTopicInput } from '../../services/topic/activeInput.js'
import { locateContext } from '../../app/locateContext.js'
import {
  CONTEXT_CLIPBOARD_MIME,
  getCaretOffset,
  getSelectedMarkedText,
  getSelectionOffsets,
  insertEditorText,
  parseContextClipboard,
  renderEditor,
  serializeEditor,
  setCaretOffset,
  type ContextClipboardPayload,
} from './contextEditor.js'
import { stopReadAloud } from '../../services/speech/readAloud.js'
import { useAnchoredPosition, useDismiss } from '../base/anchored.js'
import { IconButton } from '../base/IconButton.js'
import { Tooltip } from '../base/Tooltip.js'
import { ensureTopicBackend, openSettings } from '../settings/settingsPageState.js'
import { DragMask, useFileDrop } from './DragMask.js'
import { showToast } from '../base/toastState.js'
import { ACCEPT, useUploads } from '../../services/attachments.js'
import { DraftAttachments } from './DraftAttachments.js'
import { useVoiceInput } from './useVoiceInput.js'
import { VoiceButton } from './VoiceButton.js'
import { Spectrum } from './Spectrum.js'
import { useTranslate } from '../../i18n/index.js'
import type { MessageContext, TopicFileLink } from '../../services/topic/types.js'
import styles from './TopicInput.module.css'

/** 输入框：自适应高度的文本框 + 文件 + 深度思考与智能搜索开关 + 语音输入 + 发送 / 停止 */
export const TopicInput = memo(function TopicInput({
  topicId,
  fileLink,
  onCreated,
  autoFocus = true,
}: {
  topicId: string | null
  /** 新建话题时记录的本地文件位置关联 */
  fileLink?: TopicFileLink | null
  /** 新建话题成功后的回调 */
  onCreated?: (topicId: string) => void
  /** 是否自动聚焦输入框（嵌入文件页侧边栏 / 抽屉时关闭） */
  autoFocus?: boolean
}) {
  // 切换目标时释放录音、转写和 DOM 状态；文字与附件由草稿服务保留。
  return (
    <Input
      key={topicId === null ? 'new' : `topic:${topicId}`}
      topicId={topicId}
      fileLink={fileLink ?? null}
      onCreated={onCreated}
      autoFocus={autoFocus}
    />
  )
})

const Input = ({
  topicId,
  fileLink,
  onCreated,
  autoFocus,
}: {
  topicId: string | null
  fileLink: TopicFileLink | null
  onCreated?: (topicId: string) => void
  autoFocus: boolean
}) => {
  const t = useTranslate()
  const draft = useDrafts((state) => state.drafts.get(topicId) ?? EMPTY_DRAFT)
  const { text, attachments, contexts } = draft
  const draftReady = useUploads((state) => prepareDraftMessage(draft, state.tasks) !== null)
  const streaming = useTopicStore(
    (state) => topicId !== null && Object.hasOwn(state.streaming, topicId)
  )
  const thinking = useSettings((state) => state.thinking)
  const importingHistory = useTopicStore((state) => state.importingHistory)
  const isMobile = useIsMobile()
  const search = useSettings((state) => state.search)
  const models = useSettings((state) => state.models)
  const providers = useSettings((state) => state.providers)
  const topicModelId = useSettings((state) => state.topicModelIds[topicId ?? ''])
  const defaultModel = models.find((model) => model.isDefault)
  const explicitModel = models.find((model) => model.id === topicModelId)
  // 当前话题没有选过模型时使用默认模型
  const activeModel = explicitModel ?? defaultModel
  const usingDefaultModel = explicitModel === undefined && defaultModel !== undefined
  const activeProvider = activeModel
    ? providers.find((provider) => provider.name === activeModel.provider)
    : undefined
  /** 请求用到的模型后端：服务商缺少 API Key 时视为不可用 */
  const backend: ModelBackend | null =
    activeModel && activeProvider?.apiKey.trim()
      ? {
          model: activeModel,
          provider: activeProvider,
          apiUrl: getModelApiUrl(activeModel, activeProvider),
        }
      : null
  const fileInputRef = useRef<HTMLInputElement>(null)
  const editorRef = useRef<HTMLDivElement>(null)
  const togglesRef = useRef<HTMLDivElement>(null)
  /** 编辑区当前展示的标记文本；与草稿文本一致时不再重建 DOM，避免输入时光标丢失 */
  const renderedTextRef = useRef<string | null>(null)
  const composingRef = useRef(false)
  const [composing, setComposing] = useState(false)
  /** 外部改动（移除标签、语音插入等）后需要恢复的光标偏移 */
  const pendingCaretRef = useRef<number | null>(null)
  const previousContextIdsRef = useRef(new Set(contexts.map((item) => item.id)))
  const autoFocusedRef = useRef(false)
  const activeInputRef = useRef<ReturnType<typeof registerTopicInput> | null>(null)
  // 录音结束时按最新选择解析后端，避免闭包拿到旧的模型
  const backendRef = useRef<ModelBackend | null>(backend)
  backendRef.current = backend

  // 注册为可接收右键上下文的输入框；交互时刷新为最近活动输入框
  useLayoutEffect(() => {
    const handle = registerTopicInput(topicId)
    activeInputRef.current = handle
    return () => {
      handle.unregister()
      if (activeInputRef.current === handle) {
        activeInputRef.current = null
      }
    }
  }, [topicId])

  // 草稿文本或上下文从外部变化（右键添加、移除标签、发送后清空）时重建编辑区
  useLayoutEffect(() => {
    const editor = editorRef.current
    if (!editor) {
      return
    }
    const previousIds = previousContextIdsRef.current
    previousContextIdsRef.current = new Set(contexts.map((item) => item.id))
    const added = contexts.some((item) => !previousIds.has(item.id))
    if (renderedTextRef.current === text) {
      return
    }
    renderEditor(editor, text, contexts, t('delete'))
    renderedTextRef.current = text
    const pending = pendingCaretRef.current
    pendingCaretRef.current = null
    if (pending !== null) {
      setCaretOffset(editor, pending)
    } else if (added) {
      if (!isMobile) {
        editor.focus({ preventScroll: true })
      }
      setCaretOffset(editor, text.length)
    } else if (document.activeElement === editor) {
      setCaretOffset(editor, text.length)
    }
  }, [text, contexts, t, isMobile])

  // 移动端不自动聚焦，避免一打开就弹出键盘
  useLayoutEffect(() => {
    if (autoFocusedRef.current || !autoFocus || isMobile) {
      return
    }
    autoFocusedRef.current = true
    editorRef.current?.focus({ preventScroll: true })
  }, [autoFocus, isMobile])

  /** 把编辑区 DOM 还原为标记文本并写回草稿，同时移除已不存在的上下文 */
  const syncFromEditor = () => {
    const editor = editorRef.current
    if (!editor) {
      return
    }
    const next = serializeEditor(editor)
    renderedTextRef.current = next
    setDraftEditorText(topicId, next)
  }

  useLayoutEffect(() => {
    const toggles = togglesRef.current
    if (!toggles) {
      return
    }

    const updateLabels = () => {
      toggles.classList.remove(styles.collapsedToggles)
      toggles.classList.toggle(styles.collapsedToggles, toggles.scrollWidth > toggles.clientWidth)
    }

    updateLabels()
    const observer = new ResizeObserver(updateLabels)
    observer.observe(toggles)
    return () => observer.disconnect()
  }, [t])

  const acceptFiles = (files: File[]) => {
    if (files.length === 0 || useTopicStore.getState().importingHistory) {
      return
    }
    const current = ensureTopicBackend(topicId)
    if (!current) {
      return
    }
    const error = addDraftFiles(topicId, files, current)
    if (error) {
      showToast(error)
    }
  }
  const retryFile = useCallback(
    (id: string) => {
      if (useTopicStore.getState().importingHistory) {
        return
      }
      const current = ensureTopicBackend(topicId)
      if (current) {
        retryDraftAttachment(topicId, id, current)
      }
    },
    [topicId]
  )
  const removeFile = useCallback(
    (id: string) => {
      if (!useTopicStore.getState().importingHistory) {
        removeDraftAttachment(topicId, id)
      }
    },
    [topicId]
  )
  const removeContext = useCallback(
    (id: string) => {
      if (useTopicStore.getState().importingHistory) {
        return
      }
      const current = getDraft(topicId).text
      const index = current.indexOf(contextMarker(id))
      if (index !== -1) {
        pendingCaretRef.current = index
      }
      removeDraftContext(topicId, id)
    },
    [topicId]
  )
  const dragging = useFileDrop(acceptFiles)

  /** 把粘贴内容按标记文本插入光标/选区处，并合并其中携带的上下文 */
  const insertClipboardContent = (payload: ContextClipboardPayload) => {
    const editor = editorRef.current
    if (!editor) {
      return
    }
    const current = getDraft(topicId)
    const offsets = getSelectionOffsets(editor)
    const start = offsets?.start ?? current.text.length
    const end = offsets?.end ?? current.text.length
    const existingIds = new Set(extractContextIds(current.text))
    const knownIds = new Set([
      ...current.contexts.map((item) => item.id),
      ...payload.contexts.map((item) => item.id),
    ])
    let pasted = payload.text
    const contextsToAdd: MessageContext[] = []
    for (const context of payload.contexts) {
      if (existingIds.has(context.id)) {
        // 同一输入框内不重复出现同一对象的标签
        pasted = removeContextMarkers(pasted, context.id)
      } else {
        contextsToAdd.push(context)
      }
    }
    // 缺少上下文数据的标记直接丢弃，避免输入框里出现原始占位文本
    for (const id of extractContextIds(pasted)) {
      if (!knownIds.has(id)) {
        pasted = removeContextMarkers(pasted, id)
      }
    }
    if (!pasted && contextsToAdd.length === 0) {
      return
    }
    if (contextsToAdd.length > 0) {
      addDraftContexts(topicId, contextsToAdd)
    }
    pendingCaretRef.current = start + pasted.length
    renderedTextRef.current = null
    setDraftEditorText(topicId, current.text.slice(0, start) + pasted + current.text.slice(end))
  }

  /** 复制/剪切选区：保留上下文标签的自定义剪贴板数据，纯文本可供外部应用粘贴 */
  const handleCopy = (event: ReactClipboardEvent<HTMLDivElement>, cut: boolean) => {
    const editor = editorRef.current
    if (!editor) {
      return
    }
    const marked = getSelectedMarkedText(editor)
    if (marked === null) {
      return
    }
    const referenced = new Set(extractContextIds(marked))
    event.preventDefault()
    event.clipboardData.setData(
      CONTEXT_CLIPBOARD_MIME,
      JSON.stringify({
        text: marked,
        contexts: contexts.filter((item) => referenced.has(item.id)),
      })
    )
    event.clipboardData.setData('text/plain', window.getSelection()?.toString() ?? '')
    if (cut) {
      const selection = window.getSelection()
      if (selection && selection.rangeCount > 0) {
        selection.getRangeAt(0).deleteContents()
        syncFromEditor()
      }
    }
  }

  /** 转写结果插入到光标处，并把光标移到插入内容之后 */
  const voice = useVoiceInput(
    (transcript) => {
      const editor = editorRef.current
      const current = getDraft(topicId).text
      const start = (editor ? getCaretOffset(editor) : null) ?? current.length
      pendingCaretRef.current = start + transcript.length
      renderedTextRef.current = null
      setDraftEditorText(topicId, current.slice(0, start) + transcript + current.slice(start))
      requestAnimationFrame(() => {
        const node = editorRef.current
        node?.focus({ preventScroll: true })
        if (node) {
          setCaretOffset(node, start + transcript.length)
        }
      })
    },
    () => backendRef.current
  )

  // 欢迎页导入后话题 ID 不变，不能依赖卸载取消语音；订阅开始事件也覆盖快速完成的导入。
  const cancelVoice = voice.cancel
  useEffect(
    () =>
      useTopicStore.subscribe((state, previous) => {
        if (state.importingHistory && !previous.importingHistory) {
          cancelVoice()
        }
      }),
    [cancelVoice]
  )

  // 移动端录音时用频谱替代输入框内容
  const recording = voice.status === 'recording'

  // 排队、上传中或上传失败的附件都留在输入框，全部上传成功后才能发送
  const canSend = !importingHistory && !streaming && voice.status === 'idle' && draftReady

  const send = () => {
    if (
      useTopicStore.getState().importingHistory ||
      voice.status !== 'idle' ||
      !prepareDraftMessage(getDraft(topicId), useUploads.getState().tasks)
    ) {
      return
    }
    // 文本与上传完成态由提交动作读取最新快照，不使用上一次渲染的草稿。
    if (
      !ensureTopicBackend(topicId) ||
      !sendMessage(topicId, topicId === null ? (fileLink ?? undefined) : undefined)
    ) {
      return
    }
    // 新话题选用的模型跟到刚创建的话题上，之后的新话题重新回到默认模型
    if (topicId === null) {
      const createdId = useTopicStore.getState().activeId
      if (createdId) {
        const chosenId = useSettings.getState().topicModelIds['']
        if (chosenId) {
          setTopicModel(createdId, chosenId)
          setTopicModel(null, null)
        }
        onCreated?.(createdId)
      }
    }
    stopReadAloud()
    if (isMobile) {
      editorRef.current?.blur()
    } else {
      editorRef.current?.focus()
    }
  }

  return (
    <div
      className={clsx(styles.wrapper, topicId === null ? styles.home : styles.topic)}
      onFocus={() => activeInputRef.current?.touch()}
      onMouseDown={() => activeInputRef.current?.touch()}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          editorRef.current?.focus({ preventScroll: true })
        }
      }}
    >
      <DraftAttachments items={attachments} onRetry={retryFile} onRemove={removeFile} />
      <div className={styles.textareaWrapper}>
        {text === '' && !composing && !(recording && isMobile) ? (
          <div className={styles.placeholder} aria-hidden>
            {t('topicInputPlaceholder')}
          </div>
        ) : null}
        <div
          ref={editorRef}
          className={clsx(styles.editor, recording && isMobile && styles.editorHidden)}
          role="textbox"
          aria-multiline="true"
          aria-label={t('topicInputPlaceholder')}
          contentEditable={!importingHistory}
          suppressContentEditableWarning
          onInput={() => {
            if (!composingRef.current) {
              syncFromEditor()
            }
          }}
          onCompositionStart={() => {
            composingRef.current = true
            setComposing(true)
          }}
          onCompositionEnd={() => {
            composingRef.current = false
            setComposing(false)
            syncFromEditor()
          }}
          onMouseDown={(event) => {
            const target = event.target as HTMLElement
            if (target.closest('[data-context-remove]')) {
              event.preventDefault()
              return
            }
            // 首次点击时手动聚焦，避免 Safari 把整个页面滚到输入框位置。
            if (isMobile && event.button === 0 && document.activeElement !== event.currentTarget) {
              event.preventDefault()
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
          onClick={(event) => {
            const target = event.target as HTMLElement
            const removeButton = target.closest<HTMLElement>('[data-context-remove]')
            if (removeButton) {
              event.preventDefault()
              event.stopPropagation()
              const chip = removeButton.closest<HTMLElement>('[data-context-id]')
              const contextId = chip?.dataset.contextId
              if (contextId) {
                removeContext(contextId)
              }
              return
            }
            const chip = target.closest<HTMLElement>('[data-context-id]')
            const contextId = chip?.dataset.contextId
            if (!contextId) {
              return
            }
            // 选中文字时不触发定位，保留普通选择行为
            const selection = window.getSelection()
            if (selection && !selection.isCollapsed) {
              return
            }
            const context = contexts.find((item) => item.id === contextId)
            if (context) {
              event.preventDefault()
              void locateContext(context)
            }
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || composingRef.current) {
              return
            }
            if (event.key === 'Enter') {
              event.preventDefault()
              if (event.shiftKey) {
                const editor = editorRef.current
                if (editor) {
                  insertEditorText(editor, '\n')
                  syncFromEditor()
                }
              } else {
                send()
              }
              return
            }
            if (event.key === 'Backspace' || event.key === 'Delete') {
              const editor = editorRef.current
              const selection = window.getSelection()
              const offset = editor && selection?.isCollapsed ? getCaretOffset(editor) : null
              if (offset === null) {
                return
              }
              const current = getDraft(topicId).text
              const matched = contexts.find((item) => {
                const marker = contextMarker(item.id)
                if (event.key === 'Backspace') {
                  return (
                    offset >= marker.length &&
                    current.slice(offset - marker.length, offset) === marker
                  )
                }
                return current.slice(offset, offset + marker.length) === marker
              })
              if (matched) {
                event.preventDefault()
                removeContext(matched.id)
              }
            }
          }}
          onCopy={(event) => handleCopy(event, false)}
          onCut={(event) => handleCopy(event, true)}
          onPaste={(event) => {
            const files = Array.from(event.clipboardData.files)
            if (files.length > 0) {
              event.preventDefault()
              acceptFiles(files)
              return
            }
            const payload = parseContextClipboard(
              event.clipboardData.getData(CONTEXT_CLIPBOARD_MIME)
            )
            if (payload) {
              event.preventDefault()
              insertClipboardContent(payload)
              return
            }
            const plain = event.clipboardData.getData('text/plain')
            const editor = editorRef.current
            if (plain && editor) {
              event.preventDefault()
              insertEditorText(editor, plain)
              syncFromEditor()
            }
          }}
        />
        {recording && isMobile ? <Spectrum getAnalyser={voice.getAnalyser} /> : null}
      </div>
      <div className={styles.functionRow}>
        {/* 深度思考 / 智能搜索开关，tooltip 在按钮上方 */}
        <div ref={togglesRef} className={styles.toggles}>
          <Tooltip content={t('deactivatedThinkTooltip')}>
            <button
              type="button"
              className={clsx(styles.toggle, thinking && styles.selected)}
              aria-label={t('thinkingSwitch')}
              aria-pressed={thinking}
              onClick={() => setThinking(!thinking)}
            >
              <IconThinkOutline14 />
              <span className={styles.toggleLabel}>{t('thinkingSwitch')}</span>
            </button>
          </Tooltip>
          <Tooltip content={t('deactivatedSearchTooltip')}>
            <button
              type="button"
              className={clsx(styles.toggle, search && styles.selected)}
              aria-label={t('search')}
              aria-pressed={search}
              onClick={() => setSearch(!search)}
            >
              <IconGlobeLanguageOutline14 />
              <span className={styles.toggleLabel}>{t('search')}</span>
            </button>
          </Tooltip>
          <ModelToggle
            models={models}
            activeModel={activeModel}
            usingDefault={usingDefaultModel}
            onSelect={(modelId) => setTopicModel(topicId, modelId)}
          />
        </div>
        <div className={styles.right}>
          <VoiceButton
            status={voice.status}
            disabled={!voice.available}
            seconds={voice.seconds}
            onClick={() => {
              if (
                voice.status !== 'idle' ||
                (!useTopicStore.getState().importingHistory && ensureTopicBackend(topicId))
              ) {
                void voice.toggle()
              }
            }}
          />
          <IconButton
            size="m"
            tone="primary"
            icon={<IconPaperclipOutline16 />}
            tooltip={t('uploadFile')}
            disabled={importingHistory}
            onClick={() => ensureTopicBackend(topicId) && fileInputRef.current?.click()}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            accept={ACCEPT}
            onChange={(event) => {
              acceptFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
          {streaming && topicId ? (
            <button
              type="button"
              className={styles.sendButton}
              aria-label={t('topicInputStopButtonTooltip')}
              onClick={() => {
                stopReadAloud()
                stopReply(topicId)
              }}
            >
              <IconStopFill16 />
            </button>
          ) : (
            <button
              type="button"
              className={clsx(styles.sendButton, !canSend && styles.disabled)}
              aria-label={t('send')}
              aria-disabled={!canSend}
              onClick={send}
            >
              <IconSendOutline16 />
            </button>
          )}
        </div>
      </div>
      {dragging ? <DragMask /> : null}
    </div>
  )
}

/** 输入区的模型选择：点按钮向上展开模型管理里维护的模型，选中项按话题记在本机设置 */
const ModelToggle = ({
  models,
  activeModel,
  usingDefault,
  onSelect,
}: {
  models: ModelConfig[]
  activeModel: ModelConfig | undefined
  /** 当前显示的是默认模型（该话题没有选过模型） */
  usingDefault: boolean
  onSelect: (modelId: string) => void
}) => {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const { anchorRef, floatingRef, position } = useAnchoredPosition<
    HTMLButtonElement,
    HTMLDivElement
  >(open, {
    side: 'top',
    align: 'start',
    offset: 8,
    measureKey: `${models.length}:${activeModel?.id ?? ''}`,
  })
  useDismiss(open, [anchorRef, floatingRef], () => setOpen(false))

  const detail = activeModel
    ? `${activeModel.provider} · ${activeModel.modelId}${usingDefault ? ` · ${t('modelDefaultBadge')}` : ''}`
    : t('topicModelSelect')

  return (
    <>
      <Tooltip content={detail}>
        <button
          ref={anchorRef}
          type="button"
          className={clsx(styles.toggle, activeModel && styles.selected)}
          aria-label={activeModel ? `${t('topicModelSelect')}: ${detail}` : t('topicModelSelect')}
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <IconModelOutline14 />
          <span className={clsx(styles.toggleLabel, styles.modelLabel)}>
            {activeModel ? activeModel.modelId : t('topicModelSelect')}
          </span>
        </button>
      </Tooltip>
      {open
        ? createPortal(
            <div
              ref={floatingRef}
              className={styles.modelMenu}
              style={position ?? undefined}
              role="listbox"
              aria-label={t('topicModelSelect')}
            >
              {models.length === 0 ? (
                <div className={styles.modelMenuEmpty}>
                  <span>{t('topicModelEmpty')}</span>
                  <button
                    type="button"
                    className={styles.modelMenuAction}
                    onClick={() => {
                      setOpen(false)
                      openSettings('models')
                    }}
                  >
                    {t('topicModelManage')}
                  </button>
                </div>
              ) : (
                models.map((model) => {
                  const selected = model.id === activeModel?.id
                  return (
                    <div
                      key={model.id}
                      role="option"
                      aria-selected={selected}
                      className={clsx(
                        styles.modelMenuOption,
                        selected && styles.modelMenuOptionSelected
                      )}
                      onClick={() => {
                        setOpen(false)
                        onSelect(model.id)
                      }}
                    >
                      <span className={styles.modelMenuText}>
                        <span className={styles.modelMenuName}>{model.modelId}</span>
                        <span className={styles.modelMenuProvider}>
                          {model.provider}
                          {model.isDefault ? ` · ${t('modelDefaultBadge')}` : ''}
                        </span>
                      </span>
                      {selected ? <IconCheckOutline16 /> : null}
                    </div>
                  )
                })
              )}
            </div>,
            document.body
          )
        : null}
    </>
  )
}

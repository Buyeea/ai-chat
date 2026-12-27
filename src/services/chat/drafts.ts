import { create } from 'zustand'
import type { TranslationMessage } from '../../i18n/index.js'
import { createId } from '../../utils/id.js'
import {
  cancelUpload,
  isImage,
  resolveMimeType,
  skipUpload,
  uploadAttachment,
  validateFiles,
  type UploadTask,
} from '../attachments.js'
import type { FileAttachment, MessageContext } from './types.js'
import { contextMarker, extractContextIds, stripContextMarkers } from './contextMarkers.js'
import type { ModelBackend } from '../settings.js'

export type DraftAttachment = {
  /** 本地标识，也是 IndexedDB 原件与上传任务的 key */
  id: string
  file: File
  isImage: boolean
}

type Draft = { text: string; attachments: DraftAttachment[]; contexts: MessageContext[] }

export const EMPTY_DRAFT: Draft = { text: '', attachments: [], contexts: [] }

/** 草稿只保存在本次页面的内存中，独立于会话详情缓存；null 是新对话的草稿。 */
export const useDrafts = create<{ drafts: Map<string | null, Draft> }>(() => ({
  drafts: new Map(),
}))

export const getDraft = (sessionId: string | null): Draft =>
  useDrafts.getState().drafts.get(sessionId) ?? EMPTY_DRAFT

const updateDraft = (sessionId: string | null, update: (draft: Draft) => Draft) =>
  useDrafts.setState((state) => {
    const draft = update(state.drafts.get(sessionId) ?? EMPTY_DRAFT)
    const drafts = new Map(state.drafts)
    if (draft.text || draft.attachments.length > 0 || draft.contexts.length > 0) {
      drafts.set(sessionId, draft)
    } else {
      drafts.delete(sessionId)
    }
    return { drafts }
  })

/** 编辑器输入后同步文本，并移除文本中已不存在的上下文标记对应的上下文 */
export const setDraftEditorText = (sessionId: string | null, text: string) => {
  const referenced = new Set(extractContextIds(text))
  updateDraft(sessionId, (draft) => {
    const contexts = draft.contexts.filter((item) => referenced.has(item.id))
    if (contexts.length === draft.contexts.length && text === draft.text) {
      return draft
    }
    return { ...draft, text, contexts }
  })
}

const upload = (attachment: DraftAttachment, backend: ModelBackend) => {
  // OpenAI 协议不引用服务端文件：附件不上传，图片在发送时转成内联 base64
  if (backend.model.protocol === 'openai') {
    skipUpload(attachment.id)
    return
  }
  // 上传任务负责记录错误，输入框的附件卡片展示失败及重试入口。
  void uploadAttachment(
    backend,
    attachment.id,
    attachment.file,
    attachment.file.name,
    attachment.isImage
  ).catch(() => {})
}

/** 整批校验通过后才加入草稿并开始上传。 */
export const addDraftFiles = (
  sessionId: string | null,
  files: File[],
  backend: ModelBackend
): TranslationMessage | null => {
  if (files.length === 0) {
    return null
  }
  const error = validateFiles(files, getDraft(sessionId).attachments.length)
  if (error) {
    return error
  }
  const added = files.map(
    (file): DraftAttachment => ({
      id: createId(),
      file,
      isImage: isImage(resolveMimeType(file)),
    })
  )
  updateDraft(sessionId, (draft) => ({ ...draft, attachments: [...draft.attachments, ...added] }))
  added.forEach((attachment) => upload(attachment, backend))
  return null
}

export const retryDraftAttachment = (
  sessionId: string | null,
  attachmentId: string,
  backend: ModelBackend
) => {
  const attachment = getDraft(sessionId).attachments.find((item) => item.id === attachmentId)
  if (attachment) {
    upload(attachment, backend)
  }
}

/** 添加上下文标签并插入到当前草稿文本末尾，同一对象已存在时不重复添加 */
export const addDraftContext = (sessionId: string | null, context: MessageContext): boolean => {
  const draft = getDraft(sessionId)
  if (draft.contexts.some((item) => item.id === context.id)) {
    return false
  }
  const marker = contextMarker(context.id)
  const before = draft.text && !/\s$/.test(draft.text) ? ' ' : ''
  updateDraft(sessionId, (current) => ({
    ...current,
    contexts: [...current.contexts, context],
    text: `${current.text}${before}${marker} `,
  }))
  return true
}

/** 合并上下文（如粘贴带标签的文本时），不向文本追加标记，已存在的 id 跳过 */
export const addDraftContexts = (sessionId: string | null, contexts: MessageContext[]) => {
  const existing = new Set(getDraft(sessionId).contexts.map((item) => item.id))
  const added = contexts.filter((item) => !existing.has(item.id))
  if (added.length === 0) {
    return
  }
  updateDraft(sessionId, (draft) => ({
    ...draft,
    contexts: [...draft.contexts, ...added],
  }))
}

/** 移除上下文标签，同时删除草稿文本中对应的标记 */
export const removeDraftContext = (sessionId: string | null, contextId: string) => {
  const marker = contextMarker(contextId)
  updateDraft(sessionId, (draft) => {
    let text = draft.text
    const index = text.indexOf(marker)
    if (index !== -1) {
      let end = index + marker.length
      if (text[end] === ' ') {
        end += 1
      }
      text = text.slice(0, index) + text.slice(end)
    }
    return {
      ...draft,
      text,
      contexts: draft.contexts.filter((item) => item.id !== contextId),
    }
  })
}

/**
 * 发送按钮和实际提交共用规则：有内容，且全部附件已就绪（已上传，或当前协议不需要服务端文件）。
 * 文本中的上下文标记在这里还原为可发送的引用列表，正文中去掉标记。
 */
export const prepareDraftMessage = (draft: Draft, tasks: Record<string, UploadTask>) => {
  const referenced = new Set(extractContextIds(draft.text))
  const contexts = draft.contexts.filter((item) => referenced.has(item.id))
  const text = stripContextMarkers(draft.text).trim()
  if (!text && draft.attachments.length === 0 && contexts.length === 0) {
    return null
  }
  const files: (FileAttachment & { blob: Blob })[] = []
  for (const attachment of draft.attachments) {
    const task = tasks[attachment.id]
    if (task?.status === 'skipped') {
      files.push({
        id: attachment.id,
        serverId: null,
        name: attachment.file.name,
        size: attachment.file.size,
        isImage: attachment.isImage,
        mimeType: resolveMimeType(attachment.file),
        blob: attachment.file,
      })
      continue
    }
    if (task?.status !== 'done' || !task.serverId) {
      return null
    }
    files.push({
      id: attachment.id,
      serverId: task.serverId,
      name: attachment.file.name,
      size: attachment.file.size,
      isImage: attachment.isImage,
      mimeType: resolveMimeType(attachment.file),
      blob: attachment.file,
    })
  }
  return { text, files, contexts }
}

export const removeDraftAttachment = (sessionId: string | null, attachmentId: string) => {
  const attachment = getDraft(sessionId).attachments.find((item) => item.id === attachmentId)
  if (!attachment) {
    return
  }
  cancelUpload(attachment.id)
  updateDraft(sessionId, (draft) => ({
    ...draft,
    attachments: draft.attachments.filter((item) => item.id !== attachmentId),
  }))
}

/** 发送成功后原件与 serverId 已交给会话，保留上传完成态。 */
export const clearSentDraft = (sessionId: string | null) => {
  updateDraft(sessionId, () => EMPTY_DRAFT)
}

/** 删除会话或替换历史成功后，释放尚未发送的草稿及上传任务。 */
export const clearDraft = (sessionId: string | null) => {
  getDraft(sessionId).attachments.forEach((attachment) => cancelUpload(attachment.id))
  updateDraft(sessionId, () => EMPTY_DRAFT)
}

export const clearAllDrafts = () => {
  for (const draft of useDrafts.getState().drafts.values()) {
    draft.attachments.forEach((attachment) => cancelUpload(attachment.id))
  }
  useDrafts.setState({ drafts: new Map() })
}

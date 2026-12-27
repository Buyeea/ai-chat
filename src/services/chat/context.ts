import { translate } from '../../i18n/index.js'
import { formatSize } from '../attachments.js'
import { getPreviewKind } from '../files/preview.js'
import type { DirectoryHandle, EntryHandle, FileEntry } from '../files/types.js'
import { getVisibleMessages } from './branches.js'
import { getReplyText } from './reply.js'
import type {
  AssistantMessage,
  MessageContext,
  Session,
  SessionSummary,
  UserMessage,
} from './types.js'

/** 单个上下文最大文本长度，超出截断并附说明 */
const MAX_CONTEXT_CHARS = 8000
/** 文本类文件读取上限 */
const MAX_CONTEXT_FILE_BYTES = 512 * 1024
/** 文件夹上下文最多列出的条目数与递归深度 */
const MAX_FOLDER_ENTRIES = 120
const MAX_FOLDER_DEPTH = 2

const firstLine = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) ?? ''

const clip = (text: string): string =>
  text.length > MAX_CONTEXT_CHARS
    ? `${text.slice(0, MAX_CONTEXT_CHARS)}\n${translate('contextTruncated')}`
    : text

/** 对话消息作为上下文：记录角色与文字内容 */
export const userMessageContext = (message: UserMessage): MessageContext => {
  const role = translate('contextRoleUser')
  const title = firstLine(message.content) || message.files[0]?.name || translate('messageTocEmpty')
  const names = message.files.map((file) => file.name).join(', ')
  const lines = [
    `${translate('contextMessageIntro', { role })}`,
    message.content || translate('contextEmpty'),
    ...(names ? [translate('contextAttachments', { names })] : []),
  ]
  return {
    id: `message:${message.id}`,
    kind: 'message',
    title,
    detail: role,
    content: clip(lines.join('\n')),
  }
}

export const assistantMessageContext = (message: AssistantMessage): MessageContext => {
  const role = translate('contextRoleAssistant')
  const text = getReplyText(message).trim()
  const title = firstLine(text) || translate('messageTocEmpty')
  return {
    id: `message:${message.id}`,
    kind: 'message',
    title,
    detail: role,
    content: clip(
      `${translate('contextMessageIntro', { role })}\n${text || translate('contextEmpty')}`
    ),
  }
}

/** 会话作为上下文：按当前分支整理对话文字记录 */
export const sessionContext = (
  summary: SessionSummary | Pick<SessionSummary, 'id' | 'title'>,
  session?: Session
): MessageContext => {
  const title = summary.title || translate('untitledChat')
  const transcript = session
    ? getVisibleMessages(session)
        .map((message) => {
          if (message.role === 'user') {
            const files = message.files.map((file) => file.name).join(', ')
            return `${translate('contextRoleUser')}：${message.content || files}`
          }
          const text = getReplyText(message).trim()
          return text ? `${translate('contextRoleAssistant')}：${text}` : ''
        })
        .filter(Boolean)
        .join('\n\n')
    : ''
  return {
    id: `session:${summary.id}`,
    kind: 'session',
    title,
    detail: translate('contextSessionDetail'),
    content: clip(
      `${translate('contextSessionIntro', { title })}\n${transcript || translate('contextEmpty')}`
    ),
  }
}

const joinPath = (path: string[], name: string) => [...path, name].join('/')

const listDirectory = async (
  directory: DirectoryHandle,
  base: string,
  depth: number,
  lines: string[],
  state: { count: number; truncated: boolean }
) => {
  if (depth > MAX_FOLDER_DEPTH || state.truncated) {
    return
  }
  const children: EntryHandle[] = []
  for await (const child of directory.values()) {
    children.push(child)
  }
  children.sort((a, b) =>
    a.kind === b.kind
      ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      : a.kind === 'directory'
        ? -1
        : 1
  )
  for (const child of children) {
    if (state.count >= MAX_FOLDER_ENTRIES) {
      state.truncated = true
      return
    }
    state.count += 1
    const relative = base ? `${base}/${child.name}` : child.name
    lines.push(child.kind === 'directory' ? `- ${relative}/` : `- ${relative}`)
    if (child.kind === 'directory') {
      await listDirectory(child, relative, depth + 1, lines, state)
    }
  }
}

/** 本地文件或文件夹作为上下文：文本文件读取内容，文件夹列出目录树，其余只保留文件信息 */
export const fileEntryContext = async (
  entry: FileEntry,
  path: string[]
): Promise<MessageContext> => {
  const fullPath = joinPath(path, entry.name)
  if (entry.kind === 'directory') {
    const lines: string[] = []
    const state = { count: 0, truncated: false }
    try {
      await listDirectory(entry.handle, '', 0, lines, state)
    } catch {
      lines.length = 0
    }
    if (state.truncated) {
      lines.push(translate('contextTruncated'))
    }
    return {
      id: `folder:${fullPath}`,
      kind: 'folder',
      title: entry.name,
      detail: fullPath,
      content: clip(
        `${translate('contextFolderIntro', { path: fullPath })}\n${lines.join('\n') || translate('contextEmpty')}`
      ),
    }
  }
  let body = translate('contextEmpty')
  try {
    const file = await entry.handle.getFile()
    const kind = getPreviewKind(entry.name)
    if ((kind === 'text' || kind === 'markdown') && file.size <= MAX_CONTEXT_FILE_BYTES) {
      const source =
        file.size > MAX_CONTEXT_FILE_BYTES ? file.slice(0, MAX_CONTEXT_FILE_BYTES) : file
      let text = await source.text()
      if (text.charCodeAt(0) === 0xfeff) {
        text = text.slice(1)
      }
      if (text.trim()) {
        body = text
      }
    }
    if (body === translate('contextEmpty')) {
      body = translate('contextBinaryNote', { size: formatSize(file.size) })
    }
  } catch {
    // 文件不可读取时仅保留路径信息
  }
  return {
    id: `file:${fullPath}`,
    kind: 'file',
    title: entry.name,
    detail: fullPath,
    content: clip(`${translate('contextFileIntro', { path: fullPath })}\n\n${body}`),
  }
}

/** 发现页对象作为上下文 */
export const discoverContext = (text: string): MessageContext => ({
  id: 'discover:object',
  kind: 'discover',
  title: translate('tabDiscover'),
  detail: translate('contextDiscoverDetail'),
  content: clip(text || translate('contextEmpty')),
})

/** 简单稳定的文本哈希，用于给选中内容生成短 id */
const hashText = (text: string): string => {
  let hash = 2166136261
  for (let index = 0; index < text.length; index++) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619)
  }
  return (hash >>> 0).toString(36)
}

/** 文件预览中选中的部分内容作为上下文：标题取选中文本首行，detail 标明来源文件 */
export const fileSelectionContext = (
  name: string,
  path: string[],
  selectedText: string
): MessageContext => {
  const fullPath = joinPath(path, name)
  const snippet = selectedText.trim()
  return {
    id: `file-selection:${fullPath}:${hashText(snippet)}`,
    kind: 'selection',
    title: firstLine(snippet).slice(0, 40) || name,
    detail: `${fullPath} · ${translate('contextFileSelectionDetail')}`,
    content: clip(`${translate('contextFileSelectionIntro', { path: fullPath })}\n\n${snippet}`),
    quote: snippet,
  }
}

/** 对话消息中选中的部分内容作为上下文：标题取选中文本首行，只携带选中片段 */
export const messageSelectionContext = (
  messageId: string,
  role: string,
  selectedText: string
): MessageContext => {
  const snippet = selectedText.trim()
  return {
    id: `message-selection:${messageId}:${hashText(snippet)}`,
    kind: 'message',
    title: firstLine(snippet).slice(0, 40) || translate('messageTocEmpty'),
    detail: `${role} · ${translate('contextFileSelectionDetail')}`,
    content: clip(`${translate('contextMessageSelectionIntro', { role })}\n\n${snippet}`),
    quote: snippet,
  }
}

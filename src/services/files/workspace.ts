import { create } from 'zustand'
import { translate } from '../../i18n/index.js'
import { throwIfAborted } from '../../utils/abort.js'
import { uploadFile } from '../api/client.js'
import {
  MAX_SIZE_MB,
  MAX_USER_DATA_SIZE_MB,
  getUploadPurpose,
  isAcceptedExt,
  isImage,
  resolveMimeType,
} from '../attachments.js'
import type { FileAttachment, TopicFileLink } from '../topic/types.js'
import type { ModelBackend } from '../settings.js'
import {
  MAX_AGENT_FILE_BYTES,
  MAX_AGENT_FILE_CHARS,
  MAX_AGENT_INCLUDE_BYTES,
  MAX_AGENT_INCLUDE_CHARS,
  MAX_AGENT_TOTAL_CHARS,
  parseAgentIncludes,
  pickAgentFileName,
} from './agentInstructions.js'
import { getDirectoryByPath } from './fileOps.js'
import { fileLinkKey, fileLinkScope } from './fileLink.js'
import { resolveLinkedFileSource } from './linkedSource.js'
import { getPreviewKind } from './preview.js'
import type { DirectoryHandle, EntryHandle } from './types.js'

/** 工作区最多纳入的文件数；超出后停止读取并标记截断 */
const MAX_WORKSPACE_FILES = 40
/** 目录递归最大深度，避免异常深的目录拖慢发送 */
const MAX_WORKSPACE_DEPTH = 8
/** 单个文本文件最多读取的字节数与字符数 */
const MAX_WORKSPACE_TEXT_FILE_BYTES = 128 * 1024
const MAX_WORKSPACE_TEXT_FILE_CHARS = 8000
/** 注入 system 的文本类工作区内容总字符上限 */
const MAX_WORKSPACE_TEXT_TOTAL_CHARS = 24000
/** 自动上传的文档/图片数量与总大小上限 */
const MAX_WORKSPACE_UPLOAD_FILES = 20
const MAX_WORKSPACE_UPLOAD_BYTES = 64 * 1024 * 1024
const WORKSPACE_UPLOAD_CONCURRENCY = 3

export type WorkspaceStatus = {
  state: 'ready' | 'partial' | 'empty' | 'unavailable'
  included: number
  skipped: number
  truncated: boolean
  updatedAt: number
}

/** 最近一次构建工作区/文件内容的结果，按关联目标记录，供文件页显示可用状态 */
export const useWorkspaceStatus = create<{
  status: Record<string, WorkspaceStatus>
}>(() => ({ status: {} }))

export type PreparedWorkspace = {
  /** 关联位置当前是否可读取 */
  available: boolean
  /** 注入 system 的工作区/文件内容文本 */
  text: string
  /** 上传成功、按顺序作为文档/图片块发送的附件 */
  files: FileAttachment[]
  includedCount: number
  skipped: number
  uploadFailures: number
  truncated: boolean
}

type TextItem = {
  kind: 'text'
  path: string
  name: string
  size: number
  content: string
  truncated: boolean
}

type BinaryItem = {
  kind: 'binary'
  path: string
  name: string
  size: number
  file: File
  isImage: boolean
}

type CollectedItem = TextItem | BinaryItem

type CollectBudget = {
  items: CollectedItem[]
  scanned: number
  textChars: number
  uploadCount: number
  uploadBytes: number
  skipped: number
  truncated: boolean
}

/** 已上传工作区/文件附件的服务端 id 缓存，键包含文件大小与修改时间 */
const uploadedCache = new Map<string, string>()

export const clearWorkspaceUploads = () => {
  uploadedCache.clear()
}

const setWorkspaceStatus = (key: string, status: WorkspaceStatus) => {
  useWorkspaceStatus.setState((state) => ({
    status: { ...state.status, [key]: status },
  }))
}

const stripBom = (text: string) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text)

const compareEntries = (a: EntryHandle, b: EntryHandle) => {
  if (a.kind !== b.kind) {
    return a.kind === 'directory' ? -1 : 1
  }
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
}

/** 按文件类型决定纳入方式：文本直接读取、受支持的文档/图片上传、其余跳过 */
const addWorkspaceFile = async (budget: CollectBudget, path: string, name: string, file: File) => {
  if (budget.scanned >= MAX_WORKSPACE_FILES) {
    budget.truncated = true
    return
  }
  budget.scanned += 1
  const previewKind = getPreviewKind(name)
  if (previewKind === 'text' || previewKind === 'markdown') {
    const remaining = MAX_WORKSPACE_TEXT_TOTAL_CHARS - budget.textChars
    if (remaining <= 0) {
      budget.skipped += 1
      budget.truncated = true
      return
    }
    try {
      const source =
        file.size > MAX_WORKSPACE_TEXT_FILE_BYTES
          ? file.slice(0, MAX_WORKSPACE_TEXT_FILE_BYTES)
          : file
      let content = stripBom(await source.text())
      let truncated = file.size > MAX_WORKSPACE_TEXT_FILE_BYTES
      const limit = Math.min(MAX_WORKSPACE_TEXT_FILE_CHARS, remaining)
      if (content.length > limit) {
        content = content.slice(0, limit)
        truncated = true
      }
      if (!content.trim()) {
        return
      }
      budget.textChars += content.length
      if (truncated) {
        budget.truncated = true
      }
      budget.items.push({
        kind: 'text',
        path,
        name,
        size: file.size,
        content,
        truncated,
      })
    } catch {
      budget.skipped += 1
    }
    return
  }
  if (!isAcceptedExt(name)) {
    budget.skipped += 1
    return
  }
  const image = isImage(resolveMimeType(file))
  const purpose = getUploadPurpose(name, image)
  const maxMB = purpose === 'user_data' ? MAX_USER_DATA_SIZE_MB : MAX_SIZE_MB
  if (file.size > maxMB * 1024 * 1024) {
    budget.skipped += 1
    return
  }
  if (
    budget.uploadCount >= MAX_WORKSPACE_UPLOAD_FILES ||
    budget.uploadBytes + file.size > MAX_WORKSPACE_UPLOAD_BYTES
  ) {
    budget.skipped += 1
    budget.truncated = true
    return
  }
  budget.uploadCount += 1
  budget.uploadBytes += file.size
  budget.items.push({ kind: 'binary', path, name, size: file.size, file, isImage: image })
}

const walkWorkspaceDirectory = async (
  directory: DirectoryHandle,
  basePath: string,
  depth: number,
  budget: CollectBudget,
  signal: AbortSignal
) => {
  if (depth > MAX_WORKSPACE_DEPTH) {
    budget.truncated = true
    return
  }
  const entries: EntryHandle[] = []
  for await (const child of directory.values()) {
    entries.push(child)
  }
  entries.sort(compareEntries)
  for (const entry of entries) {
    throwIfAborted(signal)
    if (budget.scanned >= MAX_WORKSPACE_FILES) {
      budget.truncated = true
      break
    }
    const relative = basePath ? `${basePath}/${entry.name}` : entry.name
    if (entry.kind === 'directory') {
      await walkWorkspaceDirectory(entry, relative, depth + 1, budget, signal)
      continue
    }
    try {
      const file = await entry.getFile()
      await addWorkspaceFile(budget, relative, entry.name, file)
    } catch {
      budget.skipped += 1
    }
  }
}

const uploadWorkspaceFile = async (
  link: TopicFileLink,
  item: BinaryItem,
  backend: ModelBackend,
  signal: AbortSignal
): Promise<string | null> => {
  const key = `${fileLinkKey(link)}|${item.path}|${item.size}|${item.file.lastModified}`
  const cached = uploadedCache.get(key)
  if (cached) {
    return cached
  }
  throwIfAborted(signal)
  try {
    const result = await uploadFile(
      backend.apiUrl,
      backend.provider.apiKey,
      item.file,
      getUploadPurpose(item.name, item.isImage),
      signal
    )
    uploadedCache.set(key, result.id)
    return result.id
  } catch (error) {
    if (signal.aborted) {
      throw error
    }
    return null
  }
}

const buildWorkspaceText = (
  sourceName: string,
  texts: TextItem[],
  attachments: FileAttachment[]
): string => {
  const sections = [
    translate('workspaceIntroFolder', {
      name: sourceName,
    }),
  ]
  for (const item of texts) {
    const header = translate('workspaceFileHeader', { path: item.path })
    const suffix = item.truncated ? `\n${translate('workspaceFileTruncated')}` : ''
    sections.push(`${header}\n${item.content}${suffix}`)
  }
  if (attachments.length > 0) {
    sections.push(
      translate('workspaceAttachmentsNote', {
        names: attachments.map((file) => file.name).join(', '),
      })
    )
  }
  return sections.join('\n\n')
}

type AgentTextItem = {
  path: string
  content: string
  truncated: boolean
}

/** 读取工作区根目录下的 AGENTS 指令文件（找不到返回 null），按字节与字符上限截断 */
const readAgentRootFile = async (
  root: DirectoryHandle,
  signal: AbortSignal
): Promise<AgentTextItem | null> => {
  const names: string[] = []
  for await (const entry of root.values()) {
    throwIfAborted(signal)
    if (entry.kind === 'file') {
      names.push(entry.name)
    }
  }
  const fileName = pickAgentFileName(names)
  if (!fileName) {
    return null
  }
  const file = await (await root.getFileHandle(fileName)).getFile()
  const source = file.size > MAX_AGENT_FILE_BYTES ? file.slice(0, MAX_AGENT_FILE_BYTES) : file
  let content = stripBom(await source.text())
  let truncated = file.size > MAX_AGENT_FILE_BYTES
  if (content.length > MAX_AGENT_FILE_CHARS) {
    content = content.slice(0, MAX_AGENT_FILE_CHARS)
    truncated = true
  }
  return { path: fileName, content, truncated }
}

/** 读取 @include 引用的工作区文本文件；不存在、类型不支持或越界时返回 null */
const readAgentIncludedFile = async (
  root: DirectoryHandle,
  relativePath: string,
  signal: AbortSignal
): Promise<AgentTextItem | null> => {
  throwIfAborted(signal)
  const segments = relativePath.split('/')
  const name = segments[segments.length - 1]
  const kind = getPreviewKind(name)
  if (kind !== 'text' && kind !== 'markdown') {
    return null
  }
  try {
    const directory = await getDirectoryByPath(root, segments.slice(0, -1))
    const file = await (await directory.getFileHandle(name)).getFile()
    const source =
      file.size > MAX_AGENT_INCLUDE_BYTES ? file.slice(0, MAX_AGENT_INCLUDE_BYTES) : file
    let content = stripBom(await source.text())
    let truncated = file.size > MAX_AGENT_INCLUDE_BYTES
    if (content.length > MAX_AGENT_INCLUDE_CHARS) {
      content = content.slice(0, MAX_AGENT_INCLUDE_CHARS)
      truncated = true
    }
    return { path: relativePath, content, truncated }
  } catch (error) {
    if (signal.aborted) {
      throw error
    }
    return null
  }
}

const buildAgentWorkspaceText = (items: AgentTextItem[]): string => {
  const sections = [translate('workspaceAgentIntro')]
  for (const item of items) {
    const header = translate('workspaceFileHeader', { path: item.path })
    const suffix = item.truncated ? `\n${translate('workspaceFileTruncated')}` : ''
    sections.push(`${header}\n${item.content}${suffix}`)
  }
  return sections.join('\n\n')
}

/**
 * 工作区话题：只读取根目录 AGENTS.md（兼容 AGENT.MD）及其 `@include` 显式引用的文本文件，
 * 作为工作区指令拼入 system；不扫描其他文件、不上传附件。
 */
const prepareAgentWorkspace = async (
  link: TopicFileLink,
  signal: AbortSignal
): Promise<PreparedWorkspace> => {
  const key = fileLinkKey(link)
  const unavailable = (): PreparedWorkspace => {
    setWorkspaceStatus(key, {
      state: 'unavailable',
      included: 0,
      skipped: 0,
      truncated: false,
      updatedAt: Date.now(),
    })
    return {
      available: false,
      text: '',
      files: [],
      includedCount: 0,
      skipped: 0,
      uploadFailures: 0,
      truncated: false,
    }
  }
  const source = await resolveLinkedFileSource(link)
  if (!source) {
    return unavailable()
  }
  let agent: AgentTextItem | null
  try {
    agent = await readAgentRootFile(source, signal)
  } catch (error) {
    if (signal.aborted) {
      throw error
    }
    return unavailable()
  }
  if (!agent) {
    setWorkspaceStatus(key, {
      state: 'empty',
      included: 0,
      skipped: 0,
      truncated: false,
      updatedAt: Date.now(),
    })
    return {
      available: true,
      text: '',
      files: [],
      includedCount: 0,
      skipped: 0,
      uploadFailures: 0,
      truncated: false,
    }
  }
  const items: AgentTextItem[] = [agent]
  let totalChars = agent.content.length
  let truncated = agent.truncated
  let skipped = 0
  const parsed = parseAgentIncludes(agent.content)
  skipped += parsed.skipped
  let includedFiles = 0
  for (const relativePath of parsed.paths) {
    throwIfAborted(signal)
    if (totalChars >= MAX_AGENT_TOTAL_CHARS) {
      skipped += 1
      truncated = true
      continue
    }
    const item = await readAgentIncludedFile(source, relativePath, signal)
    if (!item || !item.content.trim()) {
      skipped += 1
      continue
    }
    const remaining = MAX_AGENT_TOTAL_CHARS - totalChars
    if (item.content.length > remaining) {
      item.content = item.content.slice(0, remaining)
      item.truncated = true
    }
    if (item.truncated) {
      truncated = true
    }
    totalChars += item.content.length
    includedFiles += 1
    items.push(item)
  }
  const state: WorkspaceStatus['state'] = skipped > 0 || truncated ? 'partial' : 'ready'
  setWorkspaceStatus(key, {
    state,
    included: includedFiles,
    skipped,
    truncated,
    updatedAt: Date.now(),
  })
  return {
    available: true,
    text: buildAgentWorkspaceText(items),
    files: [],
    includedCount: includedFiles,
    skipped,
    uploadFailures: 0,
    truncated,
  }
}

/**
 * 按话题关联的存储位置准备本轮要携带的工作区内容：
 * - 知识库：存储位置根目录下的文本类文件内容拼入 system 上下文，
 *   受支持的 PDF/Word/PPT/图片等自动上传后作为文档/图片附件随本轮提问发送；
 * - 工作区：仅读取根目录 AGENTS 指令与 `@include` 引用文件拼入 system，不携带目录内容。
 * 读取或上传失败只跳过对应文件并记录状态，不打断话题；用户停止时抛出中止错误。
 */
export const prepareWorkspace = async (
  link: TopicFileLink,
  backend: ModelBackend,
  signal: AbortSignal
): Promise<PreparedWorkspace> => {
  if (fileLinkScope(link) === 'workspace') {
    return prepareAgentWorkspace(link, signal)
  }
  const key = fileLinkKey(link)
  const source = await resolveLinkedFileSource(link)
  if (!source) {
    setWorkspaceStatus(key, {
      state: 'unavailable',
      included: 0,
      skipped: 0,
      truncated: false,
      updatedAt: Date.now(),
    })
    return {
      available: false,
      text: '',
      files: [],
      includedCount: 0,
      skipped: 0,
      uploadFailures: 0,
      truncated: false,
    }
  }
  const sourceName = source.name || translate('filesBrowserStorageName')
  const budget: CollectBudget = {
    items: [],
    scanned: 0,
    textChars: 0,
    uploadCount: 0,
    uploadBytes: 0,
    skipped: 0,
    truncated: false,
  }
  await walkWorkspaceDirectory(source, '', 0, budget, signal)
  const texts = budget.items.filter((item): item is TextItem => item.kind === 'text')
  const binaries = budget.items.filter((item): item is BinaryItem => item.kind === 'binary')
  let skipped = budget.skipped
  let uploadFailures = 0
  const files: FileAttachment[] = []
  if (binaries.length > 0) {
    if (backend.model.protocol === 'openai') {
      // OpenAI 兼容协议没有可引用的文档块，文档与图片本轮跳过
      skipped += binaries.length
    } else {
      const results = new Array<string | null>(binaries.length).fill(null)
      let next = 0
      const worker = async () => {
        while (next < binaries.length) {
          const index = next
          next += 1
          const item = binaries[index]
          results[index] = await uploadWorkspaceFile(link, item, backend, signal)
        }
      }
      await Promise.all(
        Array.from({ length: Math.min(WORKSPACE_UPLOAD_CONCURRENCY, binaries.length) }, () =>
          worker()
        )
      )
      binaries.forEach((item, index) => {
        const serverId = results[index]
        if (!serverId) {
          uploadFailures += 1
          return
        }
        files.push({
          id: `workspace:${key}:${item.path}`,
          serverId,
          name: item.name,
          size: item.size,
          isImage: item.isImage,
          mimeType: resolveMimeType(item.file),
        })
      })
    }
  }
  const includedCount = texts.length + files.length
  const totalSkipped = skipped + uploadFailures
  const state: WorkspaceStatus['state'] =
    includedCount === 0 && totalSkipped === 0 && !budget.truncated
      ? 'empty'
      : totalSkipped > 0 || budget.truncated
        ? 'partial'
        : 'ready'
  setWorkspaceStatus(key, {
    state,
    included: includedCount,
    skipped: totalSkipped,
    truncated: budget.truncated,
    updatedAt: Date.now(),
  })
  return {
    available: true,
    text: buildWorkspaceText(sourceName, texts, files),
    files,
    includedCount,
    skipped: totalSkipped,
    uploadFailures,
    truncated: budget.truncated,
  }
}

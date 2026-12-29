import { translate, type TranslationMessage } from '../../i18n/index.js'
import { getNativeProxyBase } from '../../platform/runtime.js'
import { resizeUploadImage } from '../../utils/resizeUploadImage.js'
import { buildOpenAIRequest, createOpenAIEventReader } from './openai.js'
import { readMessageEvent } from './parseEvent.js'
import { readServerSentEvents } from './sse.js'
import type {
  ApiErrorBody,
  CreateMessageRequest,
  FileObject,
  FilePurpose,
  MessageStreamEvent,
  ModelProtocol,
} from './types.js'

/**
 * 接口地址由模型管理里的模型与服务商决定：
 * 话题用模型的完整 API Url，附件与语音按服务商 BaseUrl 推导，不再使用应用内置地址。
 */
const FILES_BETA = 'files-api-2025-04-14'

export type ApiErrorKind =
  /** 非 2xx 响应 */
  | 'http'
  /** 流中返回的错误帧（如等待生成超时），随后连接关闭 */
  | 'stream'
  /** 请求没有到达服务端（断网、跨域被拦截等） */
  | 'network'
  /** 流在 message_stop 之前结束 */
  | 'interrupted'
  /** 响应不符合协议（如非 SSE 响应） */
  | 'protocol'

export class ApiError extends Error {
  readonly localMessage?: TranslationMessage

  constructor(
    readonly kind: ApiErrorKind,
    message: string | TranslationMessage,
    readonly status?: number
  ) {
    super(typeof message === 'string' ? message : translate(message.key, message.params))
    this.name = 'ApiError'
    this.localMessage = typeof message === 'string' ? undefined : message
  }
}

const isErrorBody = (value: unknown): value is ApiErrorBody =>
  typeof value === 'object' &&
  value !== null &&
  'error' in value &&
  typeof (value as ApiErrorBody).error?.message === 'string'

/** 失败原因：优先给出状态码与服务端文案，可带上实际请求的地址，过长时截断 */
export const describeApiError = (error: unknown, url?: string): string => {
  const text =
    error instanceof ApiError
      ? error.status === undefined
        ? error.message
        : `HTTP ${error.status}${error.message ? ` ${error.message}` : ''}`
      : error instanceof Error
        ? error.message
        : String(error)
  const reason = text.length > 120 ? `${text.slice(0, 120)}…` : text
  return url ? `${reason} · ${url}` : reason
}

const readErrorResponse = async (
  response: Response,
  kind: 'http' | 'protocol' = 'http',
  fallback = response.statusText
): Promise<ApiError> => {
  const text = await response.text().catch(() => '')
  let message = text || fallback
  try {
    const body: unknown = JSON.parse(text)
    if (isErrorBody(body)) {
      message = body.error.message
    }
  } catch {
    // 非 JSON 响应体直接展示原文
  }
  return new ApiError(kind, message, response.status)
}

/**
 * 同源代理（见 server/proxy.js）：不支持 CORS 预检的服务商会让浏览器直连失败，因此页面把
 * 跨源请求改写到 `/__proxy/<scheme>/<host>/<path>`，由同源服务器转发。目标地址就在路径里，
 * 新增服务商无需任何配置或重启；代理不可用时（如纯静态托管）回退为直连。
 * 原生端（Tauri）页面本身没有同源服务器，由应用启动的本机回环代理承担同样职责，
 * 基地址通过 `proxy_base_url` 命令获取，Web 端基地址为空串。
 */
const PROXY_PREFIX = '/__proxy/'
const HEALTH_URL = `${PROXY_PREFIX}__health`

let proxyProbe: Promise<boolean> | undefined
let proxyBase: Promise<string> | undefined

const resolveProxyBase = (): Promise<string> => {
  proxyBase ??= getNativeProxyBase().then((base) => base ?? '')
  return proxyBase
}

/** 探测当前运行环境是否提供代理：返回 JSON `{ ok: true }` 才算可用，避免把 SPA 回退页当成代理 */
const hasProxy = (): Promise<boolean> => {
  proxyProbe ??= (async () => {
    try {
      const response = await fetch(`${await resolveProxyBase()}${HEALTH_URL}`, {
        cache: 'no-store',
      })
      if (!response.ok) {
        return false
      }
      const body: unknown = await response.json()
      return typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true
    } catch {
      return false
    }
  })()
  return proxyProbe
}

const proxyUrl = (target: URL, base: string): string =>
  `${base}${PROXY_PREFIX}${target.protocol.slice(0, -1)}/${target.host}${target.pathname}${target.search}`

const resolveRequestUrl = async (url: string): Promise<string> => {
  if (typeof window === 'undefined') {
    return url
  }
  const { protocol, origin } = window.location
  // file:// 等非 http(s) 页面没有同源服务器，无法代理
  if (protocol !== 'http:' && protocol !== 'https:') {
    return url
  }
  try {
    const target = new URL(url, window.location.href)
    if (
      (target.protocol !== 'http:' && target.protocol !== 'https:') ||
      target.origin === origin ||
      !(await hasProxy())
    ) {
      return url
    }
    return proxyUrl(target, await resolveProxyBase())
  } catch {
    return url
  }
}

/**
 * 判断网络异常是否由缺少同源代理导致：直接打开本地 index.html，或纯静态部署跨源请求失败时，
 * 浏览器跨域限制无法在页面内绕过，给出可操作的部署提示而不是笼统的网络异常。
 */
const isProxyMissingForRequest = async (requestUrl: string): Promise<boolean> => {
  if (typeof window === 'undefined') {
    return false
  }
  const { protocol, origin } = window.location
  if (protocol === 'file:') {
    return true
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    return false
  }
  try {
    const target = new URL(requestUrl, window.location.href)
    if ((target.protocol !== 'http:' && target.protocol !== 'https:') || target.origin === origin) {
      return false
    }
    return !(await hasProxy())
  } catch {
    return false
  }
}

export const request = async (url: string, init: RequestInit): Promise<Response> => {
  let response: Response
  let requestUrl = url
  try {
    requestUrl = await resolveRequestUrl(url)
    response = await fetch(requestUrl, init)
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    if (await isProxyMissingForRequest(requestUrl)) {
      throw new ApiError('network', { key: 'commonNetworkProxyRequired' })
    }
    throw new ApiError('network', error instanceof Error ? error.message : String(error))
  }
  if (!response.ok) {
    throw await readErrorResponse(response)
  }
  return response
}

/** Files API 与 Messages 同基地址：把结尾的 /messages 换成 /files */
const filesBaseUrl = (apiUrl: string) => apiUrl.replace(/\/+$/, '').replace(/\/messages$/, '')

const anthropicHeaders = (apiKey: string, beta: boolean): Record<string, string> => ({
  // DeepSeek 兼容接口的鉴权方式，也可使用 Authorization: Bearer。
  'x-api-key': apiKey,
  // Files API 和通过 file_id 引用图片时必传；纯文本话题无需携带。
  ...(beta ? { 'anthropic-beta': FILES_BETA } : {}),
})

const readProviderModelId = (value: unknown): string | null => {
  if (typeof value === 'string') {
    return value.trim() || null
  }
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const { id } = value as Record<string, unknown>
    return typeof id === 'string' && id.trim() ? id.trim() : null
  }
  return null
}

/** 兼容 OpenAI 风格 { data: [{ id }] }、{ models: [...] } 与纯字符串数组 */
const readProviderModelIds = (body: unknown): string[] => {
  const ids: string[] = []
  const collect = (list: unknown) => {
    if (!Array.isArray(list)) {
      return
    }
    for (const item of list) {
      const id = readProviderModelId(item)
      if (id) {
        ids.push(id)
      }
    }
  }
  if (Array.isArray(body)) {
    collect(body)
  } else if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>
    collect(record.data)
    collect(record.models)
  }
  return [...new Set(ids)]
}

const VERSION_SUFFIX = /\/v\d+(?:beta\d*)?$/i

/**
 * 服务商根地址：末尾的 /v1 只是版本前缀；BaseUrl 直接填了 Anthropic 挂载点（如 DeepSeek 的
 * {根}/anthropic）时也按根地址处理。模型列表与语音工具接口都挂在根地址下。
 */
export const providerRootUrl = (baseUrl: string): string =>
  baseUrl
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/v1$/i, '')
    .replace(/\/anthropic$/i, '')

/**
 * 模型列表的候选地址：先试 {baseUrl}/models，
 * 再试 OpenAI 风格的 {baseUrl}/v1/models（BaseUrl 已带版本号时不再追加）；
 * BaseUrl 指向 Anthropic 挂载点时，再试根地址下的同一组。
 */
export const providerModelUrls = (baseUrl: string): string[] => {
  const base = baseUrl.replace(/\/+$/, '')
  const urls = VERSION_SUFFIX.test(base)
    ? [`${base}/models`]
    : [`${base}/models`, `${base}/v1/models`]
  const root = providerRootUrl(baseUrl)
  if (root && root !== base) {
    urls.push(`${root}/models`, `${root}/v1/models`)
  }
  return [...new Set(urls)]
}

/**
 * GET {baseUrl}/models：按服务商的地址与 API Key 读取可用模型，只返回模型 ID。
 * 前一候选地址返回 404 时换下一个；鉴权、跨域、断网等错误直接抛出。
 */
export const fetchProviderModels = async (
  baseUrl: string,
  apiKey: string,
  signal?: AbortSignal
): Promise<string[]> => {
  const urls = providerModelUrls(baseUrl)
  for (const [index, url] of urls.entries()) {
    let response: Response
    try {
      response = await request(url, {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
        signal,
      })
    } catch (error) {
      if (index < urls.length - 1 && error instanceof ApiError && error.status === 404) {
        continue
      }
      throw error
    }
    const body: unknown = await response.json().catch(() => null)
    return readProviderModelIds(body)
  }
  // 候选地址都返回 404 时，最后一个错误已在上面抛出，不会走到这里。
  return []
}

/**
 * POST {files}/files 上传附件（不设过期时间，话题里的历史附件一直可用）。
 * purpose 为 null 时不传该字段（图片）；purpose 必须排在 file 之前。
 */
export const uploadFile = async (
  apiUrl: string,
  apiKey: string,
  file: File,
  purpose: FilePurpose | null,
  signal?: AbortSignal
): Promise<FileObject> => {
  const form = new FormData()
  if (purpose) {
    form.append('purpose', purpose)
  }
  form.append('file', purpose === null ? await resizeUploadImage(file, signal) : file)
  const response = await request(`${filesBaseUrl(apiUrl)}/files`, {
    method: 'POST',
    headers: anthropicHeaders(apiKey, true),
    body: form,
    signal,
  })
  return (await response.json()) as FileObject
}

/** DELETE {files}/files/{file_id} */
export const deleteFile = async (apiUrl: string, apiKey: string, fileId: string): Promise<void> => {
  await request(`${filesBaseUrl(apiUrl)}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: anthropicHeaders(apiKey, true),
  })
}

const hasFile = (body: CreateMessageRequest) =>
  body.messages.some(
    (message) =>
      typeof message.content !== 'string' &&
      message.content.some((block) => block.type === 'image' || block.type === 'document')
  )

/**
 * POST {模型的 API Url}（stream: true），逐个产出流式事件，收到结束标记时结束。
 * Anthropic Messages 以 message_stop 结束，OpenAI 兼容接口以 data: [DONE] 结束，两者都还原成内部事件。
 * ping、保活注释与无法解析的内容不产出；中止请求时抛出 signal 的 AbortError。
 */
export async function* streamMessage(
  protocol: ModelProtocol,
  apiUrl: string,
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  if (protocol === 'openai') {
    yield* streamOpenAIMessage(apiUrl, apiKey, body, signal)
    return
  }
  const response = await request(apiUrl, {
    method: 'POST',
    headers: {
      ...anthropicHeaders(apiKey, hasFile(body)),
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ ...body, stream: true }),
    signal,
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }
  for await (const { event: eventName, data } of readServerSentEvents(response.body, signal)) {
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      if (eventName !== 'error') {
        continue
      }
    }
    if (isErrorBody(payload)) {
      throw new ApiError('stream', payload.error.message)
    }
    if (eventName === 'error') {
      throw new ApiError('stream', data)
    }
    const event = readMessageEvent(payload)
    if (!event) {
      continue
    }
    yield event
    if (event.type === 'message_stop') {
      return
    }
  }
  // 服务端没有提供错误内容时保持为空，不推测断流原因。
  throw new ApiError('interrupted', '')
}

/** OpenAI 兼容接口只认 Authorization: Bearer，不需要 Anthropic 的 beta 头 */
const openaiHeaders = (apiKey: string): Record<string, string> => ({
  Authorization: `Bearer ${apiKey}`,
  'Content-Type': 'application/json',
  Accept: 'text/event-stream',
})

/**
 * OpenAI Chat Completions 的流：分块由 openai.ts 还原成内部事件，
 * data: [DONE] 或流自然结束都补上结束原因与停止事件；一个分块都没收到时按中断处理。
 */
async function* streamOpenAIMessage(
  apiUrl: string,
  apiKey: string,
  body: CreateMessageRequest,
  signal: AbortSignal
): AsyncGenerator<MessageStreamEvent> {
  const response = await request(apiUrl, {
    method: 'POST',
    headers: openaiHeaders(apiKey),
    body: JSON.stringify(buildOpenAIRequest(body)),
    signal,
  })
  const contentType = response.headers.get('Content-Type') ?? ''
  if (!response.body || !contentType.includes('text/event-stream')) {
    throw await readErrorResponse(response, 'protocol', '')
  }
  const reader = createOpenAIEventReader()
  for await (const { event: eventName, data } of readServerSentEvents(response.body, signal)) {
    if (data.trim() === '[DONE]') {
      if (!reader.started) {
        throw new ApiError('interrupted', '')
      }
      for (const event of reader.end()) {
        yield event
      }
      return
    }
    let payload: unknown
    try {
      payload = JSON.parse(data)
    } catch {
      if (eventName !== 'error') {
        continue
      }
    }
    if (isErrorBody(payload)) {
      throw new ApiError('stream', payload.error.message)
    }
    if (eventName === 'error') {
      throw new ApiError('stream', data)
    }
    for (const event of reader.read(payload)) {
      yield event
    }
  }
  // 没有 [DONE] 就断开：已收到分块时按正常结束收尾，否则视为中断。
  if (!reader.started) {
    throw new ApiError('interrupted', '')
  }
  for (const event of reader.end()) {
    yield event
  }
}

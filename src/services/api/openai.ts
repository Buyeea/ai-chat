import type { CreateMessageRequest, MessageStreamEvent, MessageUsage, StopReason } from './types.js'

/**
 * OpenAI Chat Completions 兼容协议：请求体与流式分块都与 Anthropic Messages 不同，
 * 这里把本应用的请求转成它的格式，再把它的分块还原成应用内部使用的流式事件，
 * 使回复归并、续写与用量展示无需区分协议。
 */

type OpenAIContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

type OpenAIChatMessage =
  | { role: 'system' | 'assistant'; content: string }
  | { role: 'user'; content: string | OpenAIContentPart[] }

export type OpenAIChatRequest = {
  model: string
  messages: OpenAIChatMessage[]
  stream: true
  max_tokens?: number
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const isString = (value: unknown): value is string => typeof value === 'string'

const readNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

/**
 * 用户消息的内容块转成 OpenAI 内容：文本原样，内联图片转成 data URL。
 * file 引用与其他附件在 OpenAI 协议下没有对应写法，直接跳过。
 */
const toUserContent = (
  content: Extract<CreateMessageRequest['messages'][number], { role: 'user' }>['content']
): string | OpenAIContentPart[] => {
  if (typeof content === 'string') {
    return content
  }
  const parts: OpenAIContentPart[] = []
  for (const block of content) {
    if (block.type === 'text') {
      if (block.text) {
        parts.push({ type: 'text', text: block.text })
      }
      continue
    }
    if (block.source.type === 'base64') {
      parts.push({
        type: 'image_url',
        image_url: { url: `data:${block.source.media_type};base64,${block.source.data}` },
      })
    }
  }
  if (parts.length === 0) {
    return ''
  }
  return parts.length === 1 && parts[0].type === 'text' ? parts[0].text : parts
}

/** 历史回答只回传正文：思考与服务端工具块在 OpenAI 协议下没有对应字段 */
const toAssistantContent = (
  content: Extract<CreateMessageRequest['messages'][number], { role: 'assistant' }>['content']
): string =>
  content
    .map((block) => (block.type === 'text' ? block.text : ''))
    .filter(Boolean)
    .join('\n\n')

/**
 * 请求体只带两种协议通用的字段：扩展字段、thinking、latest_reminder 都不发送。
 * 系统提示并入首条 system 消息；没有正文的历史回答整条省略，避免发送空内容。
 */
export const buildOpenAIRequest = (body: CreateMessageRequest): OpenAIChatRequest => {
  const messages: OpenAIChatMessage[] = []
  if (body.system?.trim()) {
    messages.push({ role: 'system', content: body.system })
  }
  for (const message of body.messages) {
    if (message.role === 'latest_reminder') {
      continue
    }
    if (message.role === 'user') {
      messages.push({ role: 'user', content: toUserContent(message.content) })
      continue
    }
    const content = toAssistantContent(message.content)
    if (content.trim()) {
      messages.push({ role: 'assistant', content })
    }
  }
  return {
    model: body.model,
    messages,
    stream: true,
    ...(body.max_tokens === undefined ? {} : { max_tokens: body.max_tokens }),
  }
}

const STOP_REASONS: Record<string, StopReason> = {
  stop: 'end_turn',
  length: 'max_tokens',
  tool_calls: 'tool_use',
  function_call: 'tool_use',
  content_filter: 'refusal',
}

/** 用量字段名与 Anthropic 不同；缓存命中数包含在 prompt_tokens 里，需要减出来 */
const readUsage = (value: unknown): MessageUsage | undefined => {
  if (!isRecord(value)) {
    return undefined
  }
  const prompt = readNumber(value.prompt_tokens)
  const completion = readNumber(value.completion_tokens)
  if (prompt === undefined && completion === undefined) {
    return undefined
  }
  const details = isRecord(value.prompt_tokens_details) ? value.prompt_tokens_details : null
  const cached = (details ? readNumber(details.cached_tokens) : undefined) ?? 0
  return {
    input_tokens: Math.max(0, (prompt ?? 0) - cached),
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: cached,
    output_tokens: completion ?? 0,
  }
}

/** 分块里的思考内容：DeepSeek 用 reasoning_content，部分兼容接口用 reasoning */
const readReasoning = (delta: Record<string, unknown>): string => {
  const value = isString(delta.reasoning_content) ? delta.reasoning_content : delta.reasoning
  return isString(value) ? value : ''
}

/**
 * 把 OpenAI 的流式分块还原成内部事件：
 * 思考与正文各自是一个内容块，思考先到时先开思考块，正文开始时关闭它再开文本块；
 * finish_reason 转成结束原因，[DONE] 或流结束时补上 message_delta 与 message_stop。
 */
export const createOpenAIEventReader = () => {
  let started = false
  let blockIndex = -1
  let blockType: 'thinking' | 'text' | null = null
  let stopReason: StopReason | null = null
  let usage: MessageUsage | undefined

  const closeBlock = (events: MessageStreamEvent[]) => {
    if (blockType === null) {
      return
    }
    events.push({ type: 'content_block_stop', index: blockIndex })
    blockType = null
  }

  const openBlock = (type: 'thinking' | 'text', events: MessageStreamEvent[]) => {
    if (blockType === type) {
      return
    }
    closeBlock(events)
    blockIndex += 1
    blockType = type
    events.push({
      type: 'content_block_start',
      index: blockIndex,
      content_block:
        type === 'thinking'
          ? { type: 'thinking', thinking: '', signature: '' }
          : { type: 'text', text: '' },
    })
  }

  const read = (payload: unknown): MessageStreamEvent[] => {
    if (!isRecord(payload)) {
      return []
    }
    const events: MessageStreamEvent[] = []
    if (!started) {
      started = true
      events.push({
        type: 'message_start',
        message: {
          id: isString(payload.id) ? payload.id : '',
          model: isString(payload.model) ? payload.model : '',
          usage: readUsage(payload.usage),
        },
      })
    }
    usage = readUsage(payload.usage) ?? usage
    const choice = Array.isArray(payload.choices) ? payload.choices[0] : undefined
    if (!isRecord(choice)) {
      return events
    }
    const delta = isRecord(choice.delta) ? choice.delta : null
    const reasoning = delta ? readReasoning(delta) : ''
    if (reasoning) {
      openBlock('thinking', events)
      events.push({
        type: 'content_block_delta',
        index: blockIndex,
        delta: { type: 'thinking_delta', thinking: reasoning },
      })
    }
    const text = delta && isString(delta.content) ? delta.content : ''
    if (text) {
      openBlock('text', events)
      events.push({
        type: 'content_block_delta',
        index: blockIndex,
        delta: { type: 'text_delta', text },
      })
    }
    const finish = isString(choice.finish_reason) ? choice.finish_reason : ''
    if (finish) {
      stopReason = STOP_REASONS[finish] ?? 'end_turn'
    }
    return events
  }

  /** 流结束时收尾：关闭未结束的块，补上结束原因与停止事件 */
  const end = (): MessageStreamEvent[] => {
    const events: MessageStreamEvent[] = []
    closeBlock(events)
    if (started) {
      events.push({
        type: 'message_delta',
        delta: { stop_reason: stopReason ?? 'end_turn', stop_sequence: null },
        usage,
      })
    }
    events.push({ type: 'message_stop' })
    return events
  }

  return {
    read,
    end,
    get started() {
      return started
    },
  }
}

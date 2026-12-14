import { translate } from '../../i18n/index.js'
import { streamMessage } from '../api/client.js'
import type { CreateMessageRequest } from '../api/types.js'
import type { ModelBackend } from '../settings.js'
import { cleanTitle, titleExcerpt } from './title.js'

/** 标题请求的超时：回复很短，超时就保持「新对话」，不重试 */
const TITLE_TIMEOUT = 20_000

const createTitlePrompt = (question: string, answer: string) =>
  translate('titlePrompt', {
    question: titleExcerpt(question),
    answer: titleExcerpt(answer),
  })

/**
 * 用指定模型生成会话标题：一次普通请求，不带任何扩展字段，因此任何服务商都能用。
 * 失败或没有可用文本时返回 null，由调用方保持原状。
 */
export const requestTitle = async (
  backend: ModelBackend,
  question: string,
  answer: string
): Promise<string | null> => {
  const body: CreateMessageRequest = {
    model: backend.model.modelId,
    // 标题很短，限制输出上限，避免模型不听话时一直生成
    max_tokens: 64,
    messages: [{ role: 'user', content: createTitlePrompt(question, answer) }],
    thinking: { type: 'disabled' },
  }
  let text = ''
  try {
    for await (const event of streamMessage(
      backend.model.protocol,
      backend.apiUrl,
      backend.provider.apiKey,
      body,
      AbortSignal.timeout(TITLE_TIMEOUT)
    )) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        text += event.delta.text
      }
    }
  } catch {
    return null
  }
  return cleanTitle(text) || null
}

/** 标题最多保留的字符数；按码点截断，避免把代理对切坏 */
export const TITLE_MAX_CHARS = 30

/** 送进标题提示的对话摘录上限，避免把整段长回复都发过去 */
const EXCERPT_MAX_CHARS = 1200

const clip = (text: string, max: number) => Array.from(text).slice(0, max).join('')

/**
 * 整理模型返回的标题：压成一行，去掉引号、书名号与「标题：」前缀，
 * 再去掉句末标点并截断到上限；空结果由调用方当作没有标题。
 */
export const cleanTitle = (raw: string) => {
  const text = raw.replace(/\s+/g, ' ').trim()
  const unquoted = text.replace(/^["'“”「」『』《》]+|["'“”「」『』《》]+$/g, '')
  const bare = unquoted.replace(/^(?:标题|title)\s*[:：]\s*/i, '')
  return clip(bare.replace(/[。．.!！?？]+$/g, ''), TITLE_MAX_CHARS).trim()
}

/** 对话摘录：标题只需要开头部分，过长时截断并加省略号 */
export const titleExcerpt = (text: string) => {
  const trimmed = text.trim()
  return Array.from(trimmed).length > EXCERPT_MAX_CHARS
    ? `${clip(trimmed, EXCERPT_MAX_CHARS)}…`
    : trimmed
}

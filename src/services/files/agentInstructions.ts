/**
 * 工作区 AGENTS 指令文件的约定与纯解析逻辑：
 * 根目录优先读取 AGENTS.md，兼容 AGENT.MD；文件中的 `@include 相对路径` 行会在发送前
 * 由客户端静态展开为工作区内文本文件内容，随工作区指令一起注入 system。
 */

/** 根目录指令文件候选名称，按优先级从高到低；大小写不敏感兜底 */
export const AGENT_FILE_CANDIDATES = ['AGENTS.md', 'AGENT.MD'] as const
/** AGENTS 文件最多读取的字节数与字符数 */
export const MAX_AGENT_FILE_BYTES = 128 * 1024
export const MAX_AGENT_FILE_CHARS = 16000
/** 单个被引用文件最多读取的字节数与字符数 */
export const MAX_AGENT_INCLUDE_BYTES = 128 * 1024
export const MAX_AGENT_INCLUDE_CHARS = 8000
/** 注入 system 的指令与引用内容总字符上限 */
export const MAX_AGENT_TOTAL_CHARS = 24000

/** 候选文件名优先级：精确 AGENTS.md > 大小写变体 > 精确 AGENT.MD > 大小写变体 */
export const agentFilePriority = (name: string): number => {
  if (name === 'AGENTS.md') {
    return 0
  }
  const lower = name.toLowerCase()
  if (lower === 'agents.md') {
    return 1
  }
  if (name === 'AGENT.MD') {
    return 2
  }
  if (lower === 'agent.md') {
    return 3
  }
  return -1
}

/** 从目录直接子项文件名中选出优先级最高的根目录指令文件；没有时返回 null */
export const pickAgentFileName = (names: string[]): string | null => {
  let best: { name: string; priority: number } | null = null
  for (const name of names) {
    const priority = agentFilePriority(name)
    if (priority < 0) {
      continue
    }
    if (!best || priority < best.priority) {
      best = { name, priority }
    }
  }
  return best?.name ?? null
}

/**
 * 规范化 @include 后的路径：只允许工作区内的相对路径，
 * 禁止绝对路径、盘符与 `.`/`..`/空路径段；不合法时返回 null。
 */
export const normalizeAgentIncludePath = (raw: string): string | null => {
  let value = raw.trim()
  const quote = value[0]
  if (quote === '"' || quote === "'" || quote === '`') {
    if (value.length < 2 || value[value.length - 1] !== quote) {
      return null
    }
    value = value.slice(1, -1).trim()
  }
  if (!value) {
    return null
  }
  value = value.replace(/\\/g, '/')
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value)) {
    return null
  }
  const segments = value.split('/')
  if (segments.some((segment) => !segment || segment === '.' || segment === '..')) {
    return null
  }
  return segments.join('/')
}

/** 解析 AGENTS 内容中的 `@include 相对路径` 行，去重并统计无效/重复条目 */
export const parseAgentIncludes = (content: string): { paths: string[]; skipped: number } => {
  const paths: string[] = []
  const seen = new Set<string>()
  let skipped = 0
  for (const line of content.split(/\r?\n/)) {
    const match = /^\s*@include\s+(.+?)\s*$/.exec(line)
    if (!match) {
      continue
    }
    const normalized = normalizeAgentIncludePath(match[1])
    if (!normalized) {
      skipped += 1
      continue
    }
    if (seen.has(normalized)) {
      continue
    }
    seen.add(normalized)
    paths.push(normalized)
  }
  return { paths, skipped }
}

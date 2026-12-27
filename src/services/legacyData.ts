/**
 * 旧版本地数据兼容：集中保存改名前的数据库名、表名、字段值与设置键，
 * 仅用于首次启动时把本机已有数据迁移到新命名，迁移完成后旧数据会被清理。
 */

/** 旧话题数据库名与存储名 */
export const LEGACY_TOPIC_DB = 'chat-demo'
export const LEGACY_TOPIC_STORES = {
  topics: 'sessions',
  summaries: 'sessionSummaries',
  staging: 'sessionsStaging',
} as const

/** 旧话题上下文类型与 id 前缀 */
export const LEGACY_CONTEXT_KIND = 'session'
export const LEGACY_TOPIC_ID_PREFIX = 'session:'

/** 旧文件页配置数据库名 */
export const LEGACY_FILE_DB = 'chat-demo-files'

/** 迁移完成标记，避免旧库未删除时重复覆盖新数据 */
const LEGACY_TOPIC_MIGRATED_KEY = 'topic-demo:legacy-topics-migrated'
const LEGACY_FILES_MIGRATED_KEY = 'topic-demo:legacy-files-migrated'

const readFlag = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === '1'
  } catch {
    return false
  }
}

const writeFlag = (key: string) => {
  try {
    localStorage.setItem(key, '1')
  } catch {
    // 存储不可用时下次继续尝试迁移
  }
}

export const isLegacyTopicsMigrated = () => readFlag(LEGACY_TOPIC_MIGRATED_KEY)
export const markLegacyTopicsMigrated = () => writeFlag(LEGACY_TOPIC_MIGRATED_KEY)
export const isLegacyFilesMigrated = () => readFlag(LEGACY_FILES_MIGRATED_KEY)
export const markLegacyFilesMigrated = () => writeFlag(LEGACY_FILES_MIGRATED_KEY)

/** 旧设置键到新设置键的映射；last-session 与 session-models 的后缀也一起改名 */
const LEGACY_SETTING_KEYS: ReadonlyArray<readonly [string, string]> = [
  ['chat-demo:locale', 'topic-demo:locale'],
  ['chat-demo:location', 'topic-demo:location'],
  ['chat-demo:theme-preference', 'topic-demo:theme-preference'],
  ['chat-demo:tts-voice', 'topic-demo:tts-voice'],
  ['chat-demo:system-prompt', 'topic-demo:system-prompt'],
  ['chat-demo:last-session', 'topic-demo:last-topic'],
  ['chat-demo:assistant-name', 'topic-demo:assistant-name'],
  ['chat-demo:assistant-avatar', 'topic-demo:assistant-avatar'],
  ['chat-demo:thinking', 'topic-demo:thinking'],
  ['chat-demo:search', 'topic-demo:search'],
  ['chat-demo:sider-collapsed', 'topic-demo:sider-collapsed'],
  ['chat-demo:files-panel-width', 'topic-demo:files-panel-width'],
  ['chat-demo:providers', 'topic-demo:providers'],
  ['chat-demo:models', 'topic-demo:models'],
  ['chat-demo:session-models', 'topic-demo:topic-models'],
]

/** 设置初始化前调用：新键不存在时从旧键复制，随后删除旧键。 */
export const migrateLegacySettings = () => {
  try {
    for (const [legacyKey, currentKey] of LEGACY_SETTING_KEYS) {
      const legacyValue = localStorage.getItem(legacyKey)
      if (legacyValue === null) {
        continue
      }
      if (localStorage.getItem(currentKey) === null) {
        localStorage.setItem(currentKey, legacyValue)
      }
      localStorage.removeItem(legacyKey)
    }
  } catch {
    // 存储不可用时跳过迁移
  }
}

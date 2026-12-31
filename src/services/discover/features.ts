import type { TranslationKey } from '../../i18n/index.js'

/** 发现模块的功能分类 */
export type DiscoverCategory = 'app' | 'capability' | 'skill' | 'plugin'

/** 功能目录中的一项：首版仅内置知识库应用，其余分类保留入口 */
export type DiscoverFeature = {
  id: string
  nameKey: TranslationKey
  descriptionKey: TranslationKey
  category: DiscoverCategory
  icon: 'database'
  recommended?: boolean
  /** 是否带 MCP 标记 */
  mcp?: boolean
}

export const DISCOVER_CATEGORIES: DiscoverCategory[] = ['app', 'capability', 'skill', 'plugin']

export const DISCOVER_CATEGORY_LABEL_KEYS: Record<DiscoverCategory, TranslationKey> = {
  app: 'discoverCategoryApp',
  capability: 'discoverCategoryCapability',
  skill: 'discoverCategorySkill',
  plugin: 'discoverCategoryPlugin',
}

export const DISCOVER_FEATURES: DiscoverFeature[] = [
  {
    id: 'knowledge-base',
    nameKey: 'discoverKnowledgeBase',
    descriptionKey: 'discoverKnowledgeBaseDescription',
    category: 'app',
    icon: 'database',
    recommended: true,
  },
]

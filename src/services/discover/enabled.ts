import { create } from 'zustand'
import { kvGet, kvSet } from '../../platform/kv.js'
import { DISCOVER_FEATURES } from './features.js'

const STORAGE_KEY = 'topic-demo:discover-enabled-features'

/** 默认启用内置推荐应用（知识库），用户停用后按保存结果展示 */
const DEFAULT_ENABLED = DISCOVER_FEATURES.filter((feature) => feature.recommended).map(
  (feature) => feature.id
)

const knownIds = new Set(DISCOVER_FEATURES.map((feature) => feature.id))

const readEnabled = (): string[] => {
  let raw: string | null
  try {
    raw = kvGet(STORAGE_KEY)
  } catch {
    return DEFAULT_ENABLED
  }
  if (raw === null) {
    return DEFAULT_ENABLED
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return DEFAULT_ENABLED
    }
    const ids = parsed.filter(
      (item): item is string => typeof item === 'string' && knownIds.has(item)
    )
    return Array.from(new Set(ids))
  } catch {
    return DEFAULT_ENABLED
  }
}

type EnabledFeaturesState = {
  enabled: string[]
}

export const useEnabledFeatures = create<EnabledFeaturesState>(() => ({ enabled: readEnabled() }))

/** 原生端启动完成设置加载后回填启用状态 */
export const hydrateEnabledFeatures = () => {
  useEnabledFeatures.setState({ enabled: readEnabled() })
}

export const setFeatureEnabled = (id: string, enabled: boolean) => {
  if (!knownIds.has(id)) {
    return
  }
  const current = useEnabledFeatures.getState().enabled
  const has = current.includes(id)
  if (has === enabled) {
    return
  }
  const next = enabled ? [...current, id] : current.filter((item) => item !== id)
  kvSet(STORAGE_KEY, JSON.stringify(next))
  useEnabledFeatures.setState({ enabled: next })
}

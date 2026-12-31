import { initKv, kvGet } from './kv.js'
import { initSecrets } from './secrets.js'
import { isTauriRuntime } from './runtime.js'
import { installNativeSystemIntegration } from './system.js'
import { installAndroidBackButton } from './backButton.js'
import {
  hydrateFileLocations,
  readFileLocationSecretIds,
} from '../services/files/remoteLocations.js'
import { hydrateEnabledFeatures } from '../services/discover/enabled.js'
import { hydrateSettings } from '../services/settings.js'

/** 从设置里已存的服务商记录读取 id，用于启动时加载系统凭据库中的 API Key */
const readProviderIds = (): string[] => {
  try {
    const raw = kvGet('topic-demo:providers')
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }
    return parsed.flatMap((item) =>
      typeof item === 'object' && item !== null && typeof (item as { id?: unknown }).id === 'string'
        ? [(item as { id: string }).id]
        : []
    )
  } catch {
    return []
  }
}

/** 原生端启动前加载 SQLite 设置与系统凭据，并回填设置状态；Web 端直接返回 */
export const bootstrapPlatform = async (): Promise<void> => {
  if (!isTauriRuntime()) {
    return
  }
  try {
    await initKv()
    await initSecrets([...readProviderIds(), ...readFileLocationSecretIds()])
    hydrateSettings()
    hydrateFileLocations()
    hydrateEnabledFeatures()
    installNativeSystemIntegration()
    installAndroidBackButton()
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[platform] 原生平台初始化失败', error)
  }
}

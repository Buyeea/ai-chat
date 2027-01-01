import { create } from 'zustand'
import { createId } from '../utils/id.js'
import { kvGet, kvSet } from '../platform/kv.js'
import { isTauriRuntime } from '../platform/runtime.js'
import {
  deleteSecret,
  FILE_LOCATION_SECRET_PREFIX,
  getSecret,
  secretIds,
  setSecret,
} from '../platform/secrets.js'
import type { ModelProtocol } from './api/types.js'
import type { TtsVoice } from './api/speech.js'
import { normalizeLocation, type UserLocation } from './location.js'
import { migrateLegacySettings } from './legacyData.js'

export type { ModelProtocol }

export type Locale = 'zh-CN' | 'en-US'

/** 主题偏好；默认跟随系统 */
export type ThemePreference = 'light' | 'dark' | 'system'

/** 服务商能力：语音接口挂在 BaseUrl 下，保存服务商时实际请求得出 */
export type ProviderCapabilities = {
  /** 提供 /v1/tools/tts 与 /v1/tools/asr 语音接口 */
  speech: boolean
}

/** 模型服务商配置；提供话题与语音请求所需的 BaseUrl 与 API Key */
export type Provider = {
  id: string
  name: string
  baseUrl: string
  apiKey: string
  /** 保存服务商时的探测结果，用于卡片展示语音能力 */
  speech: boolean
}

/** 模型能力标签；与界面的思考、搜索、图片与文件等功能对应 */
export type ModelCapability = 'text' | 'thinking' | 'search' | 'readLink' | 'vision' | 'files'

/** 模型配置；话题请求使用它的 modelId 与 apiUrl，鉴权使用所属服务商的 API Key */
export type ModelConfig = {
  id: string
  /** 服务商名称；保存快照，服务商被删除后仍可展示；服务商改名时同步更新 */
  provider: string
  modelId: string
  /** 完整的请求地址，协议由它自己体现；留空时按所属服务商的 BaseUrl 与协议拼接 */
  apiUrl: string
  /** 请求与流使用的协议；旧数据按 Anthropic Messages 处理 */
  protocol: ModelProtocol
  capabilities: ModelCapability[]
  /** 该服务商认 latest_reminder、safety_check、deepseek_* 工具与 title；默认按支持发送，被拒后自动记为不支持 */
  extensions: boolean
  /** 该 API Url 不接受 file 形式的图片引用，图片改为内联 base64 发送 */
  inlineImages: boolean
  constraints: string
  /** 朗读使用的服务商名称；空字符串表示跟随本模型所属服务商 */
  ttsProvider: string
  /** 生成话题标题的模型卡片 id；空字符串表示跟随本模型 */
  titleModel: string
  /** 默认模型：话题里没有选择模型时使用；整个清单内互斥，最多一个 */
  isDefault: boolean
}

/** 文件页上次退出时的位置：存储位置 id、相对根目录的目录路径、打开的文件名与移动端视图 */
export type FilesLastView = {
  locationId: string
  path: string[]
  file: string
  mobileView: 'list' | 'preview'
}

/** 本机设置，存 localStorage：语言、主题、位置、朗读音色、系统提示词、深度思考与智能搜索开关、侧边栏收起状态、模型服务商与模型配置、各话题选用的模型、文件页上次位置与左右侧边栏宽度/收起状态 */
type Settings = {
  locale: Locale
  themePreference: ThemePreference
  location: UserLocation | null
  ttsVoice: TtsVoice
  /** 作为 system 字段发送给所有模型的说明；空字符串表示不发送，由模型按自身身份回答 */
  systemPrompt: string
  /** 最近打开的话题 id；移动端冷启动时直接进入该话题，空字符串表示没有 */
  lastTopicId: string
  /** 智能助理昵称；空字符串表示使用默认名称 */
  assistantName: string
  /** 智能助理头像的 data URL；空字符串表示使用内置默认头像 */
  assistantAvatar: string
  thinking: boolean
  search: boolean
  siderCollapsed: boolean
  /** 文件页左侧存储位置与目录侧边栏是否收起 */
  filesSiderCollapsed: boolean
  /** 文件页右侧话题侧边栏宽度；0 表示使用默认自适应宽度 */
  filesPanelWidth: number
  /** 文件页右侧话题侧边栏是否收起 */
  filesTopicCollapsed: boolean
  providers: Provider[]
  models: ModelConfig[]
  /** 各话题选用的模型卡片 id；键为话题 id，'' 是尚未发送的新话题。未选择时回落到默认模型 */
  topicModelIds: Record<string, string>
  /** 文件页上次退出时的目录与打开的文件；null 表示未记录 */
  filesLastView: FilesLastView | null
}

const KEYS = {
  locale: 'topic-demo:locale',
  location: 'topic-demo:location',
  themePreference: 'topic-demo:theme-preference',
  ttsVoice: 'topic-demo:tts-voice',
  systemPrompt: 'topic-demo:system-prompt',
  lastTopicId: 'topic-demo:last-topic',
  assistantName: 'topic-demo:assistant-name',
  assistantAvatar: 'topic-demo:assistant-avatar',
  thinking: 'topic-demo:thinking',
  search: 'topic-demo:search',
  siderCollapsed: 'topic-demo:sider-collapsed',
  filesSiderCollapsed: 'topic-demo:files-sider-collapsed',
  filesPanelWidth: 'topic-demo:files-panel-width',
  filesTopicCollapsed: 'topic-demo:files-topic-collapsed',
  filesLastView: 'topic-demo:files-last-view',
  providers: 'topic-demo:providers',
  models: 'topic-demo:models',
  topicModels: 'topic-demo:topic-models',
} as const

/** 设置读写走平台适配：Web 端 localStorage，原生端 SQLite settings 表（启动时预加载到内存） */
const read = (key: string) => kvGet(key)

const write = (key: string, value: string | null) => kvSet(key, value)

/** 位置选择模式跟随浏览器语言，与应用内选择的界面语言无关。 */
export const isChineseBrowser = (): boolean =>
  (typeof navigator === 'undefined' ? 'zh' : navigator.language).toLowerCase().startsWith('zh')

const initialLocale = (): Locale => {
  const saved = read(KEYS.locale)
  if (saved === 'zh-CN' || saved === 'en-US') {
    return saved
  }
  return isChineseBrowser() ? 'zh-CN' : 'en-US'
}

const initialLocation = (): UserLocation | null => {
  try {
    const location = normalizeLocation(JSON.parse(read(KEYS.location) ?? 'null'))
    if (!location) {
      return null
    }
    return isChineseBrowser()
      ? location.region === 'CN' && location.province
        ? location
        : null
      : { region: location.region }
  } catch {
    return null
  }
}

/** 未保存过时跟随系统 */
const initialThemePreference = (): ThemePreference => {
  const saved = read(KEYS.themePreference)
  return saved === 'light' || saved === 'dark' ? saved : 'system'
}

/** 未保存过时使用服务端默认音色 stella（海星） */
const initialTtsVoice = (): TtsVoice => (read(KEYS.ttsVoice) === 'tide' ? 'tide' : 'stella')

const initialFilesPanelWidth = (): number => {
  const saved = Number(read(KEYS.filesPanelWidth))
  return Number.isFinite(saved) && saved > 0 ? saved : 0
}

/** 读取文件页上次位置；字段不合法时按未记录处理 */
const readFilesLastView = (): FilesLastView | null => {
  const raw = read(KEYS.filesLastView)
  if (!raw) {
    return null
  }
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) {
      return null
    }
    const record = value as Record<string, unknown>
    if (typeof record.locationId !== 'string' || !record.locationId) {
      return null
    }
    if (!Array.isArray(record.path) || record.path.some((item) => typeof item !== 'string')) {
      return null
    }
    if (typeof record.file !== 'string') {
      return null
    }
    return {
      locationId: record.locationId,
      path: record.path as string[],
      file: record.file,
      mobileView: record.mobileView === 'preview' ? 'preview' : 'list',
    }
  } catch {
    return null
  }
}

const MODEL_CAPABILITIES: readonly ModelCapability[] = [
  'text',
  'thinking',
  'search',
  'readLink',
  'vision',
  'files',
]

const isModelCapability = (value: unknown): value is ModelCapability =>
  typeof value === 'string' && (MODEL_CAPABILITIES as readonly string[]).includes(value)

/** DeepSeek 平台域名：Anthropic 兼容接口挂在 /anthropic 下，语音工具在 /v1/tools 下 */
const isDeepSeekHost = (baseUrl: string): boolean => {
  try {
    return /(^|\.)deepseek\.com$/i.test(new URL(baseUrl).hostname)
  } catch {
    // 地址还不合法时按不支持处理
    return false
  }
}

/**
 * 未探测时的估计值：DeepSeek 平台的接口提供语音工具，其他服务商（如腾讯云 TokenHub）没有。
 * 只用于旧数据与没填 Key 时，保存服务商后以实测结果为准。
 */
export const guessProviderCapabilities = (baseUrl: string): ProviderCapabilities => ({
  speech: isDeepSeekHost(baseUrl),
})

/**
 * 旧数据把扩展能力记在服务商上；模型卡片没有自己的探测结果时用它兜底，
 * 避免升级后已有模型不再发送扩展字段。
 */
const readLegacyExtensions = (): Record<string, boolean> => {
  let stored: unknown
  try {
    stored = JSON.parse(read(KEYS.providers) ?? '[]')
  } catch {
    return {}
  }
  if (!Array.isArray(stored)) {
    return {}
  }
  const entries = stored.flatMap((item): [string, boolean][] => {
    if (typeof item !== 'object' || item === null) {
      return []
    }
    const { name, extensions } = item as Record<string, unknown>
    return typeof name === 'string' && name && typeof extensions === 'boolean'
      ? [[name, extensions]]
      : []
  })
  return Object.fromEntries(entries)
}

/** 读取服务商列表；损坏或字段不完整的记录直接丢弃，不阻断设置初始化。 */
const readProviders = (): Provider[] => {
  let stored: unknown
  try {
    stored = JSON.parse(read(KEYS.providers) ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(stored)) {
    return []
  }
  const ids = new Set<string>()
  return stored.flatMap((item): Provider[] => {
    if (typeof item !== 'object' || item === null) {
      return []
    }
    const { id, name, baseUrl, apiKey, speech: savedSpeech } = item as Record<string, unknown>
    if (
      typeof id !== 'string' ||
      typeof name !== 'string' ||
      typeof baseUrl !== 'string' ||
      typeof apiKey !== 'string' ||
      !id ||
      ids.has(id)
    ) {
      return []
    }
    ids.add(id)
    // 旧数据没有探测结果：先按地址估计，重新保存服务商后以实测结果为准
    return [
      {
        id,
        name,
        baseUrl,
        apiKey: isTauriRuntime() ? (getSecret(id) ?? '') : apiKey,
        speech:
          typeof savedSpeech === 'boolean'
            ? savedSpeech
            : guessProviderCapabilities(baseUrl).speech,
      },
    ]
  })
}

/**
 * 读取模型列表；能力只保留已知标签，字段不完整或 id 重复的记录丢弃，默认模型只保留第一个。
 * 旧数据没有扩展记录时沿用服务商的旧记录，都没有则按支持处理，首次请求被拒后自动记为不支持。
 * 旧版本的系统提示存在模型卡片上，这里一并取出，供首次启动迁移到通用设置。
 */
const readModels = (
  legacy: Record<string, boolean>
): { models: ModelConfig[]; systemPrompt: string } => {
  let stored: unknown
  try {
    stored = JSON.parse(read(KEYS.models) ?? '[]')
  } catch {
    return { models: [], systemPrompt: '' }
  }
  if (!Array.isArray(stored)) {
    return { models: [], systemPrompt: '' }
  }
  const ids = new Set<string>()
  let hasDefault = false
  // 迁移用的旧值：优先默认模型，其次第一个填了提示的模型
  let defaultPrompt = ''
  let firstPrompt = ''
  const models = stored.flatMap((item): ModelConfig[] => {
    if (typeof item !== 'object' || item === null) {
      return []
    }
    const {
      id,
      provider,
      modelId,
      apiUrl,
      capabilities,
      extensions: savedExtensions,
      inlineImages: savedInlineImages,
      constraints,
      isDefault: savedDefault,
      systemPrompt: savedSystemPrompt,
      ttsProvider: savedTtsProvider,
      titleModel: savedTitleModel,
      protocol: savedProtocol,
    } = item as Record<string, unknown>
    if (
      typeof id !== 'string' ||
      typeof provider !== 'string' ||
      typeof modelId !== 'string' ||
      typeof apiUrl !== 'string' ||
      !Array.isArray(capabilities) ||
      typeof constraints !== 'string' ||
      !id ||
      ids.has(id)
    ) {
      return []
    }
    ids.add(id)
    // 旧数据没有该字段；存储被改坏出现多个默认时只保留第一个
    const isDefault = savedDefault === true && !hasDefault
    if (isDefault) {
      hasDefault = true
    }
    const prompt = typeof savedSystemPrompt === 'string' ? savedSystemPrompt : ''
    if (prompt.trim()) {
      if (isDefault && !defaultPrompt) {
        defaultPrompt = prompt
      }
      if (!firstPrompt) {
        firstPrompt = prompt
      }
    }
    return [
      {
        id,
        provider,
        modelId,
        apiUrl,
        // 旧数据没有该字段：按 Anthropic Messages 发送
        protocol: savedProtocol === 'openai' ? 'openai' : 'anthropic',
        capabilities: [...new Set(capabilities.filter(isModelCapability))],
        // 旧数据没有记录：先按支持发送，被服务商拒绝后自动记为不支持
        extensions:
          typeof savedExtensions === 'boolean' ? savedExtensions : (legacy[provider] ?? true),
        // 旧数据没有该字段：图片仍按 file 引用发送，服务商拒绝时再自动切换
        inlineImages: savedInlineImages === true,
        constraints,
        // 旧数据没有该字段：朗读跟随本模型所属服务商
        ttsProvider: typeof savedTtsProvider === 'string' ? savedTtsProvider : '',
        // 旧数据没有该字段：标题跟随本模型
        titleModel: typeof savedTitleModel === 'string' ? savedTitleModel : '',
        isDefault,
      },
    ]
  })
  return { models, systemPrompt: defaultPrompt || firstPrompt }
}

/**
 * 全局系统提示：已保存过就按保存值（含主动清空）；旧版本没有这一项时，
 * 用模型卡片上的旧值迁移一次并写回，避免已配置的提示丢失。
 */
const readSystemPrompt = (legacy: string): string => {
  const saved = read(KEYS.systemPrompt)
  if (saved !== null) {
    return saved
  }
  write(KEYS.systemPrompt, legacy)
  return legacy
}

/** 读取各话题的模型选择；非字符串或空值直接丢弃，不阻断设置初始化。 */
const readTopicModels = (): Record<string, string> => {
  let stored: unknown
  try {
    stored = JSON.parse(read(KEYS.topicModels) ?? '{}')
  } catch {
    return {}
  }
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) {
    return {}
  }
  return Object.fromEntries(
    Object.entries(stored).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''
    )
  )
}

/** 读取各话题的模型选择前先把旧设置键迁移到新键，避免丢失已保存的服务商与 API Key。 */
migrateLegacySettings()

/** 读取全部设置生成状态；原生端在预加载 SQLite 设置与凭据库后再次调用以回填界面 */
const readSettingsState = (): Settings => {
  const providers = readProviders()
  const stored = readModels(readLegacyExtensions())
  return {
    locale: initialLocale(),
    location: initialLocation(),
    themePreference: initialThemePreference(),
    ttsVoice: initialTtsVoice(),
    systemPrompt: readSystemPrompt(stored.systemPrompt),
    lastTopicId: read(KEYS.lastTopicId) ?? '',
    assistantName: read(KEYS.assistantName) ?? '',
    assistantAvatar: read(KEYS.assistantAvatar) ?? '',
    thinking: read(KEYS.thinking) === 'true',
    search: read(KEYS.search) === 'true',
    siderCollapsed: read(KEYS.siderCollapsed) === 'true',
    filesSiderCollapsed: read(KEYS.filesSiderCollapsed) === 'true',
    filesPanelWidth: initialFilesPanelWidth(),
    filesTopicCollapsed: read(KEYS.filesTopicCollapsed) === 'true',
    providers,
    models: stored.models,
    topicModelIds: readTopicModels(),
    filesLastView: readFilesLastView(),
  }
}

export const useSettings = create<Settings>(() => readSettingsState())

/** 原生端启动完成 SQLite 设置与凭据加载后回填设置状态；首屏渲染前调用 */
export const hydrateSettings = () => {
  useSettings.setState(readSettingsState())
}

export const setLocale = (locale: Locale) => {
  write(KEYS.locale, locale)
  useSettings.setState({ locale })
}

export const setLocation = (value: UserLocation | null) => {
  const location = normalizeLocation(value)
  write(KEYS.location, location ? JSON.stringify(location) : null)
  useSettings.setState({ location })
}

export const setThemePreference = (themePreference: ThemePreference) => {
  write(KEYS.themePreference, themePreference)
  useSettings.setState({ themePreference })
}

export const setTtsVoice = (ttsVoice: TtsVoice) => {
  write(KEYS.ttsVoice, ttsVoice)
  useSettings.setState({ ttsVoice })
}

export const setSystemPrompt = (systemPrompt: string) => {
  write(KEYS.systemPrompt, systemPrompt)
  useSettings.setState({ systemPrompt })
}

/** 记住最近打开的话题；null 表示当前没有话题（新话题或已删除） */
export const setLastTopicId = (id: string | null) => {
  const lastTopicId = id ?? ''
  write(KEYS.lastTopicId, lastTopicId || null)
  useSettings.setState({ lastTopicId })
}

/** 智能助理昵称；空字符串表示使用默认名称 */
export const setAssistantName = (assistantName: string) => {
  write(KEYS.assistantName, assistantName || null)
  useSettings.setState({ assistantName })
}

/** 智能助理头像；null 表示恢复内置默认头像 */
export const setAssistantAvatar = (avatar: string | null) => {
  write(KEYS.assistantAvatar, avatar || null)
  useSettings.setState({ assistantAvatar: avatar ?? '' })
}

export const setThinking = (thinking: boolean) => {
  write(KEYS.thinking, String(thinking))
  useSettings.setState({ thinking })
}

export const setSearch = (search: boolean) => {
  write(KEYS.search, String(search))
  useSettings.setState({ search })
}

export const setSiderCollapsed = (siderCollapsed: boolean) => {
  write(KEYS.siderCollapsed, String(siderCollapsed))
  useSettings.setState({ siderCollapsed })
}

/** 收起或展开文件页左侧存储位置与目录侧边栏 */
export const setFilesSiderCollapsed = (filesSiderCollapsed: boolean) => {
  write(KEYS.filesSiderCollapsed, String(filesSiderCollapsed))
  useSettings.setState({ filesSiderCollapsed })
}

export const setFilesPanelWidth = (filesPanelWidth: number) => {
  const width =
    Number.isFinite(filesPanelWidth) && filesPanelWidth > 0 ? Math.round(filesPanelWidth) : 0
  write(KEYS.filesPanelWidth, width > 0 ? String(width) : null)
  useSettings.setState({ filesPanelWidth: width })
}

/** 收起或展开文件页右侧话题侧边栏 */
export const setFilesTopicCollapsed = (filesTopicCollapsed: boolean) => {
  write(KEYS.filesTopicCollapsed, String(filesTopicCollapsed))
  useSettings.setState({ filesTopicCollapsed })
}

/** 记录或清空文件页上次退出时的位置 */
export const setFilesLastView = (filesLastView: FilesLastView | null) => {
  write(KEYS.filesLastView, filesLastView ? JSON.stringify(filesLastView) : null)
  useSettings.setState({ filesLastView })
}

/** 记录某个话题选用的模型；modelId 为 null 时清除该话题的选择，回到默认模型 */
export const setTopicModel = (topicId: string | null, modelId: string | null) => {
  const key = topicId ?? ''
  const entries = Object.entries(useSettings.getState().topicModelIds).filter(
    ([savedKey]) => savedKey !== key
  )
  if (modelId) {
    entries.push([key, modelId])
  }
  const topicModelIds = Object.fromEntries(entries)
  write(KEYS.topicModels, entries.length > 0 ? JSON.stringify(topicModelIds) : null)
  useSettings.setState({ topicModelIds })
}

/** 可用于请求的模型后端：模型配置 + 所属服务商（接口地址与 API Key 都在服务商上） */
export type ModelBackend = { model: ModelConfig; provider: Provider; apiUrl: string }

/**
 * 卡片没填 API Url 时按服务商 BaseUrl 与协议推导请求地址：
 * - Anthropic Messages：DeepSeek 的兼容接口挂在 /anthropic 下（{BaseUrl}/anthropic/v1/messages），
 *   其他服务商直接在 BaseUrl 下提供 {BaseUrl}/v1/messages；
 * - OpenAI Chat Completions：统一为 {BaseUrl}/v1/chat/completions。
 * BaseUrl 末尾的 /v1 只是版本前缀，拼接前先去掉。
 */
export const deriveModelApiUrl = (
  baseUrl: string,
  protocol: ModelProtocol = 'anthropic'
): string => {
  const base = baseUrl.trim().replace(/\/+$/, '').replace(/\/v1$/i, '')
  if (protocol === 'openai') {
    return `${base}/v1/chat/completions`
  }
  if (!isDeepSeekHost(base)) {
    return `${base}/v1/messages`
  }
  return `${base}${/\/anthropic$/i.test(base) ? '' : '/anthropic'}/v1/messages`
}

/** 模型实际使用的请求地址：卡片填了就用它，否则按所属服务商的 BaseUrl 与协议推导 */
export const getModelApiUrl = (
  model: Pick<ModelConfig, 'apiUrl' | 'protocol'>,
  provider: Provider | undefined
) => model.apiUrl.trim() || (provider ? deriveModelApiUrl(provider.baseUrl, model.protocol) : '')

/** 按模型卡片 id 取后端；模型或服务商不存在、服务商没有 API Key 时返回 null */
export const getModelBackend = (modelId: string | null | undefined): ModelBackend | null => {
  if (!modelId) {
    return null
  }
  const { models, providers } = useSettings.getState()
  const model = models.find((item) => item.id === modelId)
  const provider = model ? providers.find((item) => item.name === model.provider) : undefined
  return model && provider && provider.apiKey.trim()
    ? { model, provider, apiUrl: getModelApiUrl(model, provider) }
    : null
}

/** 某个话题当前使用的模型：优先该话题的选择，其次默认模型 */
export const getTopicModel = (topicId: string | null): ModelConfig | null => {
  const { models, topicModelIds } = useSettings.getState()
  return (
    models.find((item) => item.id === topicModelIds[topicId ?? '']) ??
    models.find((item) => item.isDefault) ??
    null
  )
}

/** 话题当前可用的模型后端；未选择模型、没有默认模型或服务商缺 API Key 时为 null */
export const getTopicBackend = (topicId: string | null): ModelBackend | null => {
  const model = getTopicModel(topicId)
  return model ? getModelBackend(model.id) : null
}

/**
 * 朗读用的后端：模型卡片指定了朗读服务商时用它，否则跟随模型所属服务商。
 * 指定的服务商已删除或没有 API Key 时回落到模型所属服务商，避免朗读整体不可用。
 */
export const getTtsBackend = (modelId: string | null | undefined): ModelBackend | null => {
  const backend = getModelBackend(modelId)
  if (!backend) {
    return null
  }
  const name = backend.model.ttsProvider.trim()
  if (!name) {
    return backend
  }
  const { providers } = useSettings.getState()
  const provider = providers.find((item) => item.name === name && item.apiKey.trim() !== '')
  return provider ? { ...backend, provider } : backend
}

/** 话题当前模型的朗读后端；旧回复没有记录模型卡片时使用 */
export const getTopicTtsBackend = (topicId: string | null): ModelBackend | null => {
  const model = getTopicModel(topicId)
  return model ? getTtsBackend(model.id) : null
}

/**
 * 生成标题用的后端：模型卡片指定了标题模型时用它，否则跟随本模型。
 * 指定的卡片已删除或它的服务商没有 API Key 时回落到本模型，避免标题整体不可用。
 */
export const getTitleBackend = (modelId: string | null | undefined): ModelBackend | null => {
  const backend = getModelBackend(modelId)
  if (!backend) {
    return null
  }
  const titleId = backend.model.titleModel.trim()
  if (!titleId || titleId === backend.model.id) {
    return backend
  }
  return getModelBackend(titleId) ?? backend
}

/** 原生端把 API Key 同步到系统凭据库，设置 JSON 中不落明文 Key */
const syncProviderSecrets = (providers: Provider[]) => {
  const nextIds = new Set(providers.map((provider) => provider.id))
  for (const id of secretIds()) {
    // 文件页远程存储的凭据与 API Key 共用凭据库，只清理服务商自己的 Key
    if (!id.startsWith(FILE_LOCATION_SECRET_PREFIX) && !nextIds.has(id)) {
      deleteSecret(id)
    }
  }
  for (const provider of providers) {
    setSecret(provider.id, provider.apiKey.trim() ? provider.apiKey : '')
  }
}

const saveProviders = (providers: Provider[]) => {
  if (isTauriRuntime()) {
    syncProviderSecrets(providers)
    write(
      KEYS.providers,
      providers.length > 0
        ? JSON.stringify(providers.map((provider) => ({ ...provider, apiKey: '' })))
        : null
    )
  } else {
    write(KEYS.providers, providers.length > 0 ? JSON.stringify(providers) : null)
  }
  useSettings.setState({ providers })
}

/** 服务商的可编辑字段；能力由保存时的探测结果单独传入 */
type ProviderInput = Omit<Provider, 'id' | keyof ProviderCapabilities>

export const addProvider = (provider: ProviderInput, capabilities: ProviderCapabilities) => {
  saveProviders([
    ...useSettings.getState().providers,
    { ...provider, ...capabilities, id: createId() },
  ])
}

export const updateProvider = (
  id: string,
  update: ProviderInput,
  capabilities: ProviderCapabilities
) => {
  const { providers, models } = useSettings.getState()
  const previous = providers.find((provider) => provider.id === id)
  saveProviders(
    providers.map((provider) =>
      provider.id === id ? { ...provider, ...update, ...capabilities } : provider
    )
  )
  // 模型按服务商名称引用，改名时同步更新引用，避免模型失去所属服务商
  if (previous && previous.name !== update.name) {
    const renamed = models.map((model) => {
      const provider = model.provider === previous.name ? update.name : model.provider
      const ttsProvider = model.ttsProvider === previous.name ? update.name : model.ttsProvider
      return provider === model.provider && ttsProvider === model.ttsProvider
        ? model
        : { ...model, provider, ttsProvider }
    })
    if (renamed.some((model, index) => model !== models[index])) {
      saveModels(renamed)
    }
  }
}

export const removeProvider = (id: string) => {
  saveProviders(useSettings.getState().providers.filter((provider) => provider.id !== id))
}

const saveModels = (models: ModelConfig[]) => {
  write(KEYS.models, models.length > 0 ? JSON.stringify(models) : null)
  useSettings.setState({ models })
}

/** 默认模型互斥：写入新的默认模型前，清掉其它卡片上的标记 */
const clearDefault = (model: ModelConfig): ModelConfig =>
  model.isDefault ? { ...model, isDefault: false } : model

export const addModel = (model: Omit<ModelConfig, 'id'>) => {
  const models = useSettings.getState().models
  const others = model.isDefault ? models.map(clearDefault) : models
  saveModels([...others, { ...model, id: createId() }])
}

export const updateModel = (id: string, update: Omit<ModelConfig, 'id'>) => {
  const models = useSettings.getState().models
  saveModels(
    models.map((model) => {
      if (model.id === id) {
        return { ...model, ...update }
      }
      return update.isDefault ? clearDefault(model) : model
    })
  )
}

export const removeModel = (id: string) => {
  saveModels(useSettings.getState().models.filter((model) => model.id !== id))
}

/** 服务商拒绝 file 图片引用后记住改用内联 base64，避免每次发送都先失败一次 */
export const setModelInlineImages = (id: string) => {
  const models = useSettings.getState().models
  if (!models.some((model) => model.id === id && !model.inlineImages)) {
    return
  }
  saveModels(models.map((model) => (model.id === id ? { ...model, inlineImages: true } : model)))
}

/** 记住该模型的扩展能力：请求被服务商拒绝后记为不支持，避免每次发送都先失败一次 */
export const setModelExtensions = (id: string, extensions: boolean) => {
  const models = useSettings.getState().models
  if (!models.some((model) => model.id === id && model.extensions !== extensions)) {
    return
  }
  saveModels(models.map((model) => (model.id === id ? { ...model, extensions } : model)))
}

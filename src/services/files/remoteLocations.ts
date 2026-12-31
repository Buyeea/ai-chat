import { create } from 'zustand'
import { translate, type TranslationKey, type TranslationMessage } from '../../i18n/index.js'
import { kvGet, kvSet } from '../../platform/kv.js'
import { isTauriRuntime } from '../../platform/runtime.js'
import {
  deleteSecret,
  FILE_LOCATION_SECRET_PREFIX,
  getSecret,
  secretIds,
  setSecret,
} from '../../platform/secrets.js'
import { createId } from '../../utils/id.js'
import { isWebUrl } from '../../utils/url.js'
import { getFilesScope, scopeStorageKey, type FilesScope } from './scope.js'

/** 远程存储类型：S3 对象存储、SSH 服务器、WebDAV */
export type RemoteLocationKind = 's3' | 'ssh' | 'webdav'

/** SSH 认证方式：密码或私钥 */
export type SshAuthType = 'password' | 'privateKey'

/** S3 对象存储配置 */
export type S3LocationConfig = {
  id: string
  kind: 's3'
  name: string
  endpoint: string
  region: string
  bucket: string
  prefix: string
  accessKeyId: string
  /** 敏感凭据：原生端存系统凭据库，Web 端随设置 JSON 保存 */
  secretAccessKey: string
  sessionToken: string
  pathStyle: boolean
}

/** SSH 服务器配置 */
export type SshLocationConfig = {
  id: string
  kind: 'ssh'
  name: string
  host: string
  port: string
  username: string
  authType: SshAuthType
  password: string
  privateKey: string
  passphrase: string
  rootPath: string
}

/** WebDAV 服务器配置 */
export type WebDavLocationConfig = {
  id: string
  kind: 'webdav'
  name: string
  url: string
  username: string
  password: string
  rootPath: string
}

export type FileLocationConfig = S3LocationConfig | SshLocationConfig | WebDavLocationConfig

/** 新增/编辑时提交的配置：不含 id */
export type FileLocationInput =
  | Omit<S3LocationConfig, 'id'>
  | Omit<SshLocationConfig, 'id'>
  | Omit<WebDavLocationConfig, 'id'>

/** 配置表单的统一草稿：包含各类存储的字段，按 kind 取用 */
export type FileLocationDraft = {
  kind: RemoteLocationKind
  name: string
  endpoint: string
  region: string
  bucket: string
  prefix: string
  accessKeyId: string
  secretAccessKey: string
  sessionToken: string
  pathStyle: boolean
  host: string
  port: string
  username: string
  authType: SshAuthType
  password: string
  privateKey: string
  passphrase: string
  rootPath: string
  url: string
}

/** 配置指纹（不含名称）：用于判断已选中远程存储的配置是否变更，需重建驱动 */
export const remoteConfigFingerprint = (config: FileLocationConfig): string => {
  const rest = { ...config, name: '' }
  if (rest.kind === 's3') {
    return JSON.stringify([
      rest.kind,
      rest.endpoint,
      rest.region,
      rest.bucket,
      rest.prefix,
      rest.accessKeyId,
      rest.secretAccessKey,
      rest.sessionToken,
      rest.pathStyle,
    ])
  }
  if (rest.kind === 'ssh') {
    return JSON.stringify([
      rest.kind,
      rest.host,
      rest.port,
      rest.username,
      rest.authType,
      rest.password,
      rest.privateKey,
      rest.passphrase,
      rest.rootPath,
    ])
  }
  return JSON.stringify([rest.kind, rest.url, rest.username, rest.password, rest.rootPath])
}

/** 存储类型对应的文案 key */
export const FILE_LOCATION_KIND_LABEL_KEYS: Record<RemoteLocationKind, TranslationKey> = {
  s3: 'filesStorageKindS3',
  ssh: 'filesStorageKindSsh',
  webdav: 'filesStorageKindWebdav',
}

const STORAGE_KEY = 'topic-demo:file-locations'

const fileLocationSecretId = (id: string, scope: FilesScope = getFilesScope()) =>
  `${scope === 'knowledge' ? FILE_LOCATION_SECRET_PREFIX : `${FILE_LOCATION_SECRET_PREFIX}workspace:`}${id}`

const secretPrefix = (scope: FilesScope) =>
  scope === 'knowledge' ? FILE_LOCATION_SECRET_PREFIX : `${FILE_LOCATION_SECRET_PREFIX}workspace:`

const isKind = (value: unknown): value is RemoteLocationKind =>
  value === 's3' || value === 'ssh' || value === 'webdav'

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** 解析设置中保存的原始记录数组；损坏的条目直接丢弃 */
const parseStored = (scope: FilesScope = getFilesScope()): unknown[] => {
  let stored: unknown
  try {
    stored = JSON.parse(kvGet(scopeStorageKey(STORAGE_KEY, scope)) ?? '[]')
  } catch {
    return []
  }
  return Array.isArray(stored) ? stored : []
}

/** 校验并规范化单条配置；字段缺失时按空字符串或默认值处理 */
const normalizeConfig = (value: unknown): FileLocationConfig | null => {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const record = value as Record<string, unknown>
  const { id, kind, name } = record
  if (typeof id !== 'string' || !id || !isKind(kind) || typeof name !== 'string') {
    return null
  }
  if (kind === 's3') {
    return {
      id,
      kind,
      name,
      endpoint: str(record.endpoint),
      region: str(record.region) || 'us-east-1',
      bucket: str(record.bucket),
      prefix: str(record.prefix),
      accessKeyId: str(record.accessKeyId),
      secretAccessKey: str(record.secretAccessKey),
      sessionToken: str(record.sessionToken),
      pathStyle: record.pathStyle !== false,
    }
  }
  if (kind === 'ssh') {
    return {
      id,
      kind,
      name,
      host: str(record.host),
      port: str(record.port) || '22',
      username: str(record.username),
      authType: record.authType === 'privateKey' ? 'privateKey' : 'password',
      password: str(record.password),
      privateKey: str(record.privateKey),
      passphrase: str(record.passphrase),
      rootPath: str(record.rootPath),
    }
  }
  return {
    id,
    kind,
    name,
    url: str(record.url),
    username: str(record.username),
    password: str(record.password),
    rootPath: str(record.rootPath),
  }
}

/** 取出一条配置中的敏感字段，用于写入系统凭据库 */
const extractSecrets = (config: FileLocationConfig): Record<string, string> => {
  if (config.kind === 's3') {
    return { secretAccessKey: config.secretAccessKey, sessionToken: config.sessionToken }
  }
  if (config.kind === 'ssh') {
    return {
      password: config.password,
      privateKey: config.privateKey,
      passphrase: config.passphrase,
    }
  }
  return { password: config.password }
}

/** 把系统凭据库中的敏感字段回填到配置 */
const applySecrets = (
  config: FileLocationConfig,
  secrets: Record<string, unknown>
): FileLocationConfig => {
  const pick = (key: string, fallback: string) =>
    typeof secrets[key] === 'string' ? (secrets[key] as string) : fallback
  if (config.kind === 's3') {
    return {
      ...config,
      secretAccessKey: pick('secretAccessKey', config.secretAccessKey),
      sessionToken: pick('sessionToken', config.sessionToken),
    }
  }
  if (config.kind === 'ssh') {
    return {
      ...config,
      password: pick('password', config.password),
      privateKey: pick('privateKey', config.privateKey),
      passphrase: pick('passphrase', config.passphrase),
    }
  }
  return { ...config, password: pick('password', config.password) }
}

const withStoredSecrets = (
  config: FileLocationConfig,
  scope: FilesScope = getFilesScope()
): FileLocationConfig => {
  const raw = getSecret(fileLocationSecretId(config.id, scope))
  if (!raw) {
    return config
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) {
      return config
    }
    return applySecrets(config, parsed as Record<string, unknown>)
  } catch {
    return config
  }
}

/** 启动时读取已保存存储的凭据 id，供原生端初始化系统凭据缓存 */
export const readFileLocationSecretIds = (): string[] => {
  const scopes: FilesScope[] = ['knowledge', 'workspace']
  return scopes.flatMap((scope) =>
    parseStored(scope)
      .filter((item) => typeof item === 'object' && item !== null)
      .flatMap((item) => {
        const { id } = item as { id?: unknown }
        return typeof id === 'string' && id ? [fileLocationSecretId(id, scope)] : []
      })
  )
}

const readLocations = (scope: FilesScope = getFilesScope()): FileLocationConfig[] => {
  const ids = new Set<string>()
  const locations: FileLocationConfig[] = []
  for (const item of parseStored(scope)) {
    const config = normalizeConfig(item)
    if (!config || ids.has(config.id)) {
      continue
    }
    ids.add(config.id)
    locations.push(isTauriRuntime() ? withStoredSecrets(config, scope) : config)
  }
  return locations
}

/** 读取指定范围已保存的远程存储配置（纯读取，不修改界面状态），供话题解析关联位置 */
export const readFileLocations = (scope: FilesScope = getFilesScope()): FileLocationConfig[] =>
  readLocations(scope)

type FileLocationsState = { locations: FileLocationConfig[] }

/** 文件页已添加的远程存储配置；原生端敏感字段从系统凭据库读取 */
export const useFileLocations = create<FileLocationsState>(() => ({ locations: readLocations() }))

/** 原生端启动完成 SQLite 设置与凭据加载后回填远程存储配置；切换使用范围时也用它重新加载 */
export const hydrateFileLocations = () => {
  useFileLocations.setState({ locations: readLocations() })
}

const persistLocations = (locations: FileLocationConfig[]) => {
  const scope = getFilesScope()
  const prefix = secretPrefix(scope)
  if (isTauriRuntime()) {
    const nextIds = new Set(locations.map((item) => fileLocationSecretId(item.id, scope)))
    const workspacePrefix = secretPrefix('workspace')
    for (const id of secretIds()) {
      const belongs =
        scope === 'knowledge'
          ? id.startsWith(prefix) && !id.startsWith(workspacePrefix)
          : id.startsWith(prefix)
      if (belongs && !nextIds.has(id)) {
        deleteSecret(id)
      }
    }
    for (const location of locations) {
      const secrets = extractSecrets(location)
      const hasValue = Object.values(secrets).some((value) => value !== '')
      setSecret(fileLocationSecretId(location.id, scope), hasValue ? JSON.stringify(secrets) : '')
    }
    // 设置 JSON 中不落敏感凭据，只保存普通配置
    const stripped = locations.map((location) => {
      if (location.kind === 's3') {
        return { ...location, secretAccessKey: '', sessionToken: '' }
      }
      if (location.kind === 'ssh') {
        return { ...location, password: '', privateKey: '', passphrase: '' }
      }
      return { ...location, password: '' }
    })
    kvSet(
      scopeStorageKey(STORAGE_KEY, scope),
      stripped.length > 0 ? JSON.stringify(stripped) : null
    )
  } else {
    kvSet(
      scopeStorageKey(STORAGE_KEY, scope),
      locations.length > 0 ? JSON.stringify(locations) : null
    )
  }
  useFileLocations.setState({ locations })
}

export const addFileLocation = (input: FileLocationInput): FileLocationConfig => {
  const location = { ...input, id: createId() } as FileLocationConfig
  persistLocations([...useFileLocations.getState().locations, location])
  return location
}

export const updateFileLocation = (id: string, input: FileLocationInput) => {
  persistLocations(
    useFileLocations
      .getState()
      .locations.map((item) => (item.id === id ? ({ ...input, id } as FileLocationConfig) : item))
  )
}

export const removeFileLocation = (id: string) => {
  persistLocations(useFileLocations.getState().locations.filter((item) => item.id !== id))
}

/** 生成表单初始草稿：编辑时回填已有配置，新增时给出各类型的默认值 */
export const createFileLocationDraft = (
  kind: RemoteLocationKind,
  config?: FileLocationConfig
): FileLocationDraft => {
  const draft: FileLocationDraft = {
    kind,
    name: '',
    endpoint: '',
    region: 'us-east-1',
    bucket: '',
    prefix: '',
    accessKeyId: '',
    secretAccessKey: '',
    sessionToken: '',
    pathStyle: true,
    host: '',
    port: '22',
    username: '',
    authType: 'password',
    password: '',
    privateKey: '',
    passphrase: '',
    rootPath: '',
    url: '',
  }
  if (!config) {
    return draft
  }
  draft.name = config.name
  if (config.kind === 's3') {
    draft.endpoint = config.endpoint
    draft.region = config.region
    draft.bucket = config.bucket
    draft.prefix = config.prefix
    draft.accessKeyId = config.accessKeyId
    draft.secretAccessKey = config.secretAccessKey
    draft.sessionToken = config.sessionToken
    draft.pathStyle = config.pathStyle
  } else if (config.kind === 'ssh') {
    draft.host = config.host
    draft.port = config.port
    draft.username = config.username
    draft.authType = config.authType
    draft.password = config.password
    draft.privateKey = config.privateKey
    draft.passphrase = config.passphrase
    draft.rootPath = config.rootPath
  } else {
    draft.url = config.url
    draft.username = config.username
    draft.password = config.password
    draft.rootPath = config.rootPath
  }
  return draft
}

/** 表单草稿转成提交模型：普通字段去首尾空白，密码类字段原样保留 */
export const draftToFileLocationInput = (draft: FileLocationDraft): FileLocationInput => {
  const name = draft.name.trim()
  if (draft.kind === 's3') {
    return {
      kind: 's3',
      name,
      endpoint: draft.endpoint.trim(),
      region: draft.region.trim(),
      bucket: draft.bucket.trim(),
      prefix: draft.prefix.trim(),
      accessKeyId: draft.accessKeyId.trim(),
      secretAccessKey: draft.secretAccessKey,
      sessionToken: draft.sessionToken.trim(),
      pathStyle: draft.pathStyle,
    }
  }
  if (draft.kind === 'ssh') {
    return {
      kind: 'ssh',
      name,
      host: draft.host.trim(),
      port: draft.port.trim(),
      username: draft.username.trim(),
      authType: draft.authType,
      password: draft.password,
      privateKey: draft.privateKey.trim(),
      passphrase: draft.passphrase,
      rootPath: draft.rootPath.trim(),
    }
  }
  return {
    kind: 'webdav',
    name,
    url: draft.url.trim(),
    username: draft.username.trim(),
    password: draft.password,
    rootPath: draft.rootPath.trim(),
  }
}

const requiredField = (field: TranslationKey): TranslationMessage => ({
  key: 'filesStorageRequired',
  params: { field: translate(field) },
})

/** 校验存储配置：名称唯一且必填，按类型检查连接参数 */
export const validateFileLocationInput = (
  input: FileLocationInput,
  existing: FileLocationConfig[],
  editingId?: string
): TranslationMessage | null => {
  const name = input.name.trim()
  if (!name) {
    return requiredField('filesStorageName')
  }
  if (existing.some((item) => item.id !== editingId && item.name.trim() === name)) {
    return { key: 'filesStorageNameExists' }
  }
  if (input.kind === 's3') {
    if (!input.endpoint.trim()) {
      return requiredField('filesStorageEndpoint')
    }
    if (!isWebUrl(input.endpoint.trim())) {
      return { key: 'filesStorageInvalidUrl' }
    }
    if (!input.region.trim()) {
      return requiredField('filesStorageRegion')
    }
    if (!input.bucket.trim()) {
      return requiredField('filesStorageBucket')
    }
    if (!input.accessKeyId.trim()) {
      return requiredField('filesStorageAccessKeyId')
    }
    if (!input.secretAccessKey) {
      return requiredField('filesStorageSecretAccessKey')
    }
    return null
  }
  if (input.kind === 'ssh') {
    if (!input.host.trim()) {
      return requiredField('filesStorageHost')
    }
    const port = Number(input.port.trim())
    if (!input.port.trim() || !Number.isInteger(port) || port < 1 || port > 65535) {
      return { key: 'filesStorageInvalidPort' }
    }
    if (!input.username.trim()) {
      return requiredField('filesStorageUsername')
    }
    if (input.authType === 'password' && !input.password) {
      return requiredField('filesStoragePassword')
    }
    if (input.authType === 'privateKey' && !input.privateKey.trim()) {
      return requiredField('filesStoragePrivateKey')
    }
    return null
  }
  if (!input.url.trim()) {
    return requiredField('filesStorageUrl')
  }
  if (!isWebUrl(input.url.trim())) {
    return { key: 'filesStorageInvalidUrl' }
  }
  return null
}

import { create } from 'zustand'
import { translate, type TranslationMessage } from '../../i18n/index.js'
import { pickNativeDirectory } from '../../platform/nativeFs.js'
import { isTauriRuntime } from '../../platform/runtime.js'
import { getFileExt } from '../attachments.js'
import type { TopicFileLink } from '../topic/types.js'
import {
  clearRootHandle,
  createLocationId,
  deleteDirMeta,
  dirMetaKey,
  loadDirMeta,
  loadRootLocation,
  loadRootLocationMeta,
  saveDirMeta,
  saveRootLocation,
  saveRootLocationMeta,
  type LocationMode,
} from './fileDb.js'
import { createReadOnlyDirectoryHandle } from './legacyFs.js'
import {
  useFileLocations,
  type FileLocationConfig,
  type RemoteLocationKind,
} from './remoteLocations.js'
import { setFilesLastView, useSettings } from '../settings.js'
import {
  copyHandleToDirectory,
  countDirectoryEntries,
  createDirectory,
  createEmptyFile,
  downloadFileEntry,
  getDirectoryByPath,
  hasNameConflict,
  isValidFileName,
  listChildDirectories,
  listChildNames,
  removeEntry,
  uniqueName,
  writeFileHandle,
  writeFileToDirectory,
} from './fileOps.js'
import {
  getBrowserStorageDirectory,
  getShowDirectoryPicker,
  type DirectoryHandle,
  type FileEntry,
  type FileHandle,
  type FilePermissionMode,
  type LegacyFsEntry,
} from './types.js'

/** 目录访问权限：none 表示尚未选择位置 */
export type LocationPermission = 'none' | 'granted' | 'prompt' | 'denied'

/** 当前选中的待预览文件 */
export type SelectedLocalFile = {
  name: string
  handle: FileHandle
}

/** 移动端文件页：清单页或全屏预览页 */
export type FilesMobileView = 'list' | 'preview'

/** 文件列表排序方式 */
export type FileSortKey = 'time' | 'name' | 'size' | 'type'

/** 文件页当前打开的操作对话框 */
export type FileDialog =
  | { type: 'createFile' }
  | { type: 'createFolder' }
  | { type: 'rename'; entry: FileEntry }
  | { type: 'delete'; entries: FileEntry[] }
  | { type: 'move' | 'copy'; entries: FileEntry[] }
  | { type: 'details'; entry: FileEntry }
  | { type: 'location' }

type LocalFilesState = {
  /** 浏览器是否支持 File System Access API */
  supported: boolean
  /** 是否已完成上次存储位置的恢复检查 */
  initialized: boolean
  rootName: string
  /** 当前存储位置的唯一标识，随位置切换重建；用于关联位置相关的记录 */
  locationId: string
  /** 当前选中的远程存储 id；空字符串表示设备本地 */
  remoteLocationId: string
  /** 当前选中的远程存储类型；未选中远程存储时为 null */
  remoteLocationKind: RemoteLocationKind | null
  permission: LocationPermission
  /** 是否拥有当前存储位置的读写权限；拖拽的本地文件夹可能只能读取 */
  writable: boolean
  /** 当前目录相对根目录的路径（不含根目录本身） */
  path: string[]
  entries: FileEntry[]
  loading: boolean
  error: TranslationMessage | null
  selected: SelectedLocalFile | null
  mobileView: FilesMobileView
  sortKey: FileSortKey
  /** 是否处于多选模式 */
  selectionMode: boolean
  /** 多选模式下已选中的项，值为 entryKey */
  selectedKeys: string[]
  dialog: FileDialog | null
  /** 正在执行文件读写操作 */
  busy: boolean
}

/** 原生端始终支持文件夹读写；Web 端依赖 File System Access API */
const isSupported = () => isTauriRuntime() || typeof getShowDirectoryPicker() === 'function'

/** 列表项唯一键：同一目录下 kind + name 唯一 */
export const entryKey = (entry: Pick<FileEntry, 'kind' | 'name'>) => `${entry.kind}:${entry.name}`

export const useLocalFiles = create<LocalFilesState>(() => ({
  supported: isSupported(),
  initialized: false,
  rootName: '',
  locationId: '',
  remoteLocationId: '',
  remoteLocationKind: null,
  permission: 'none',
  writable: true,
  path: [],
  entries: [],
  loading: false,
  error: null,
  selected: null,
  mobileView: 'list',
  sortKey: 'time',
  selectionMode: false,
  selectedKeys: [],
  dialog: null,
  busy: false,
}))

const { getState: get, setState: set } = useLocalFiles

let rootHandle: DirectoryHandle | null = null
/** 当前目录栈：第一项是根目录，后面的项依次是进入的子目录 */
let directoryStack: DirectoryHandle[] = []
let initPromise: Promise<void> | undefined
/** 目录读取请求序号；切目录或换位置后丢弃旧请求的结果 */
let listRequest = 0
/** 元信息读取请求序号；刷新列表后丢弃旧元信息结果 */
let metaRequest = 0
/** 当前存储位置唯一标识，用于关联本产品记录的目录元信息 */
let locationId = ''
/** 本产品记录的目录修改时间：dirMetaKey → 时间戳 */
let dirMeta = new Map<string, number>()

/** 切换到远程存储前的本机位置状态：模块里的句柄与目录栈保持不变，切回设备本地时恢复 */
type LocalLocationSnapshot = {
  rootName: string
  locationId: string
  permission: LocationPermission
  writable: boolean
  path: string[]
  selected: SelectedLocalFile | null
  mobileView: FilesMobileView
}
let localSnapshot: LocalLocationSnapshot | null = null

/** 当前设备本地的位置名称：选中远程存储时取切换前保存的本机名称 */
export const getLocalFileLocationName = () =>
  localSnapshot ? localSnapshot.rootName : get().rootName

const errorName = (error: unknown) =>
  typeof error === 'object' && error !== null && 'name' in error
    ? String((error as { name?: unknown }).name)
    : ''

const currentPath = () => directoryStack.slice(1).map((handle) => handle.name)
const currentDirectory = (): DirectoryHandle | null =>
  directoryStack[directoryStack.length - 1] ?? null

/** 记录当前文件页位置；未授权读取目录时不覆盖上次位置 */
const persistLastView = () => {
  const state = get()
  if (!state.locationId || state.remoteLocationId || state.permission !== 'granted') {
    return
  }
  setFilesLastView({
    locationId: state.locationId,
    path: state.path,
    file: state.selected?.name ?? '',
    mobileView: state.selected ? state.mobileView : 'list',
  })
}

const queryPermissionMode = async (
  handle: DirectoryHandle,
  mode: FilePermissionMode
): Promise<LocationPermission> =>
  handle.queryPermission ? await handle.queryPermission({ mode }) : 'granted'

const queryPermission = (handle: DirectoryHandle): Promise<LocationPermission> =>
  queryPermissionMode(handle, 'readwrite')

const describeOperationError = (error: unknown): TranslationMessage => {
  const name = errorName(error)
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return { key: 'filesPermissionDenied' }
  }
  return { key: 'filesOperationFailed' }
}

const compareByName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

/** 按当前排序方式排列列表项：文件夹始终在前，其余按选择字段排序 */
export const sortEntries = (entries: FileEntry[], sortKey: FileSortKey): FileEntry[] => {
  const sorted = entries.slice()
  sorted.sort((a, b) => {
    if (a.kind !== b.kind) {
      return a.kind === 'directory' ? -1 : 1
    }
    if (sortKey === 'name') {
      return compareByName(a.name, b.name)
    }
    if (sortKey === 'time') {
      return (b.modifiedAt ?? 0) - (a.modifiedAt ?? 0) || compareByName(a.name, b.name)
    }
    if (sortKey === 'size') {
      const aValue = a.kind === 'directory' ? (a.childCount ?? 0) : (a.size ?? 0)
      const bValue = b.kind === 'directory' ? (b.childCount ?? 0) : (b.size ?? 0)
      return bValue - aValue || compareByName(a.name, b.name)
    }
    const aType = a.kind === 'directory' ? '' : getFileExt(a.name)
    const bType = b.kind === 'directory' ? '' : getFileExt(b.name)
    return compareByName(aType, bType) || compareByName(a.name, b.name)
  })
  return sorted
}

/** 首次记录当前目录的修改时间：本产品只记录看到的目录，不伪造历史时间 */
const ensureDirMeta = (path: string[]) => {
  if (!locationId) {
    return
  }
  const key = dirMetaKey(locationId, path)
  if (dirMeta.has(key)) {
    return
  }
  const now = Date.now()
  dirMeta.set(key, now)
  void saveDirMeta([{ key, modifiedAt: now }])
}

/** 本产品对目录内容做了增删改后，更新该目录记录的修改时间 */
const touchDirMeta = (path: string[]) => {
  if (!locationId) {
    return
  }
  const key = dirMetaKey(locationId, path)
  const now = Date.now()
  dirMeta.set(key, now)
  void saveDirMeta([{ key, modifiedAt: now }])
}

/** 目录整体移动或重命名后，把该目录及其子目录的元信息键迁移到新路径 */
const migrateDirMeta = (oldPath: string[], newPath: string[]) => {
  if (!locationId) {
    return
  }
  const oldPrefix = dirMetaKey(locationId, oldPath)
  const newPrefix = dirMetaKey(locationId, newPath)
  const writes: { key: string; modifiedAt: number }[] = []
  const deletes: string[] = []
  for (const [key, value] of [...dirMeta]) {
    if (key === oldPrefix || key.startsWith(`${oldPrefix}/`)) {
      const nextKey = `${newPrefix}${key.slice(oldPrefix.length)}`
      dirMeta.delete(key)
      dirMeta.set(nextKey, value)
      deletes.push(key)
      writes.push({ key: nextKey, modifiedAt: value })
    }
  }
  void saveDirMeta(writes)
  void deleteDirMeta(deletes)
}

/** 删除目录后清理该目录及其子目录的元信息记录 */
const removeDirMeta = (path: string[]) => {
  if (!locationId) {
    return
  }
  const prefix = dirMetaKey(locationId, path)
  const deletes: string[] = []
  for (const key of [...dirMeta.keys()]) {
    if (key === prefix || key.startsWith(`${prefix}/`)) {
      dirMeta.delete(key)
      deletes.push(key)
    }
  }
  void deleteDirMeta(deletes)
}

/** 列出目录的直接子项（未读取元信息、未排序） */
const listDirectory = async (directory: DirectoryHandle): Promise<FileEntry[]> => {
  const entries: FileEntry[] = []
  for await (const handle of directory.values()) {
    if (handle.kind === 'directory') {
      entries.push({ name: handle.name, kind: 'directory', handle })
    } else {
      entries.push({ name: handle.name, kind: 'file', handle })
    }
  }
  return entries
}

/** 读取单个列表项的元信息：文件取真实大小/修改时间，文件夹统计子项数并读取记录时间 */
const readEntryMeta = async (entry: FileEntry, entryPath: string[]): Promise<FileEntry> => {
  try {
    if (entry.kind === 'file') {
      const meta = entry.handle.getMeta
        ? await entry.handle.getMeta()
        : await entry.handle.getFile().then((file) => ({
            size: file.size,
            lastModified: file.lastModified,
          }))
      return { ...entry, size: meta.size, modifiedAt: meta.lastModified }
    }
    const childCount = await countDirectoryEntries(entry.handle)
    if (!locationId) {
      return { ...entry, childCount }
    }
    const key = dirMetaKey(locationId, entryPath)
    let modifiedAt = dirMeta.get(key)
    if (modifiedAt === undefined) {
      modifiedAt = Date.now()
      dirMeta.set(key, modifiedAt)
      void saveDirMeta([{ key, modifiedAt }])
    }
    return { ...entry, childCount, modifiedAt }
  } catch {
    return entry
  }
}

const ENTRY_META_CONCURRENCY = 4

/** 并发读取列表项元信息，完成后按当前排序方式更新列表；切目录后丢弃旧结果 */
const loadEntriesMeta = async (base: FileEntry[], parentPath: string[], request: number) => {
  const metaId = ++metaRequest
  const results = base.slice()
  let next = 0
  const worker = async () => {
    while (next < base.length) {
      const index = next
      next += 1
      const entry = base[index]
      results[index] = await readEntryMeta(entry, [...parentPath, entry.name])
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(ENTRY_META_CONCURRENCY, base.length) }, () => worker())
  )
  if (request !== listRequest || metaId !== metaRequest) {
    return
  }
  set({ entries: sortEntries(results, get().sortKey) })
}

/** 读取指定目录并写入列表；silent 用于操作完成后静默刷新，避免整页闪成加载态 */
const loadDirectory = async (directory: DirectoryHandle, silent = false) => {
  const request = ++listRequest
  const pathSnapshot = currentPath()
  if (silent) {
    set({ error: null, path: pathSnapshot })
  } else {
    set({ loading: true, error: null, path: pathSnapshot })
  }
  ensureDirMeta(pathSnapshot)
  try {
    const base = await listDirectory(directory)
    if (request !== listRequest) {
      return
    }
    const sorted = sortEntries(base, get().sortKey)
    set((state) => ({
      entries: sorted,
      loading: false,
      selectedKeys: state.selectedKeys.filter((key) =>
        sorted.some((entry) => entryKey(entry) === key)
      ),
    }))
    persistLastView()
    if (base.length > 0) {
      void loadEntriesMeta(base, pathSnapshot, request)
    }
  } catch {
    if (request !== listRequest) {
      return
    }
    set({ entries: [], loading: false, error: { key: 'filesLoadFailed' } })
  }
}

/** 当前运行环境是否为 Electron（IDE 内置浏览器等），其无法显示文件夹授权确认框 */
const isElectronBrowser = () =>
  typeof navigator !== 'undefined' && /Electron\//i.test(navigator.userAgent)

/** 存储位置显示名称：浏览器内置存储使用本地化名称，本地文件夹使用句柄名 */
const displayRootName = (handle: DirectoryHandle, mode: LocationMode) =>
  mode === 'opfs' ? translate('filesBrowserStorageName') : handle.name

/** 采用新的存储位置：重置目录栈、列表与元信息，保存句柄并读取根目录 */
const adoptLocation = async (
  handle: DirectoryHandle,
  mode: LocationMode,
  writable: boolean,
  persist = true
) => {
  rootHandle = handle
  directoryStack = [handle]
  locationId = createLocationId()
  dirMeta = new Map()
  localSnapshot = null
  ++listRequest
  ++metaRequest
  set({
    initialized: true,
    rootName: displayRootName(handle, mode),
    locationId,
    remoteLocationId: '',
    remoteLocationKind: null,
    permission: 'granted',
    writable,
    path: [],
    entries: [],
    loading: false,
    error: null,
    selected: null,
    mobileView: 'list',
    selectionMode: false,
    selectedKeys: [],
    dialog: null,
    busy: false,
  })
  setFilesLastView(null)
  // 位置信息与目录句柄分开保存：句柄写入失败时仍保留已选位置，浏览器内置存储可在下次打开时重新获取
  await Promise.allSettled([
    saveRootLocationMeta({
      locationId,
      mode,
      name: mode === 'opfs' ? '' : handle.name,
    }),
    persist
      ? // 句柄保存失败只影响下次恢复授权，本次仍可正常浏览
        saveRootLocation(handle, locationId, mode)
      : // 临时目录（传统拖放包装的只读句柄）无法序列化到 IndexedDB，清除旧句柄避免下次恢复到其他位置
        clearRootHandle(),
  ])
  await loadDirectory(handle)
}

/** 读取句柄的指定模式权限，未授予时在用户操作中请求一次 */
const ensurePermission = async (
  handle: DirectoryHandle,
  mode: FilePermissionMode
): Promise<boolean> => {
  try {
    const query = handle.queryPermission ? await handle.queryPermission({ mode }) : 'granted'
    if (query === 'granted') {
      return true
    }
    if (!handle.requestPermission) {
      return false
    }
    return (await handle.requestPermission({ mode })) === 'granted'
  } catch {
    return false
  }
}

/**
 * 恢复上次退出时的文件页位置：重建目录栈并重新打开上次的文件；
 * 位置不属于当前存储位置、目录或文件已不存在时回退根目录。
 */
const restoreLastView = async (root: DirectoryHandle) => {
  const saved = useSettings.getState().filesLastView
  if (!saved || saved.locationId !== get().locationId) {
    directoryStack = [root]
    set({
      selected: null,
      mobileView: 'list',
      error: null,
      selectionMode: false,
      selectedKeys: [],
      dialog: null,
    })
    await loadDirectory(root)
    return
  }
  const stack: DirectoryHandle[] = [root]
  try {
    for (let depth = 1; depth <= saved.path.length; depth++) {
      stack.push(await getDirectoryByPath(root, saved.path.slice(0, depth)))
    }
  } catch {
    directoryStack = [root]
    set({
      selected: null,
      mobileView: 'list',
      error: null,
      selectionMode: false,
      selectedKeys: [],
      dialog: null,
    })
    await loadDirectory(root)
    return
  }
  directoryStack = stack
  const directory = stack[stack.length - 1]
  let selected: SelectedLocalFile | null = null
  if (saved.file) {
    try {
      const handle = await directory.getFileHandle(saved.file)
      selected = { name: saved.file, handle }
    } catch {
      selected = null
    }
  }
  set({
    selected,
    mobileView: selected && saved.mobileView === 'preview' ? 'preview' : 'list',
    error: null,
    selectionMode: false,
    selectedKeys: [],
    dialog: null,
  })
  await loadDirectory(directory)
}

/**
 * 恢复上次保存的存储位置：已授权时直接读取根目录；未授权时只显示位置，
 * 等用户点击授权后再读取。只执行一次，切换页面不会重复请求权限。
 */
export const initLocalFiles = (): Promise<void> => {
  if (get().initialized) {
    return Promise.resolve()
  }
  if (initPromise) {
    return initPromise
  }
  if (!get().supported) {
    set({ initialized: true })
    return Promise.resolve()
  }
  initPromise = (async () => {
    try {
      const [location, meta] = await Promise.all([loadRootLocation(), loadRootLocationMeta()])
      const mode = meta?.mode ?? location?.mode
      const savedLocationId = meta?.locationId ?? location?.locationId ?? ''
      if (!mode || !savedLocationId) {
        set({ initialized: true })
        return
      }
      // 旧版本只保存了句柄记录，首次加载时补写位置信息
      if (!meta && location) {
        void saveRootLocationMeta({
          locationId: location.locationId,
          mode: location.mode,
          name: location.mode === 'opfs' ? '' : location.handle.name,
        }).catch(() => {})
      }
      locationId = savedLocationId
      dirMeta = await loadDirMeta(locationId)
      // 位置信息与句柄记录位置不一致时丢弃旧句柄，避免恢复到之前的位置
      const savedHandle =
        location && (!meta || location.locationId === meta.locationId) ? location.handle : null
      if (mode === 'opfs') {
        // 浏览器内置存储每次重新获取根目录，不依赖 IndexedDB 中的句柄副本
        const handle = (await getBrowserStorageDirectory()) ?? savedHandle
        if (!handle) {
          rootHandle = null
          directoryStack = []
          locationId = ''
          dirMeta = new Map()
          set({
            initialized: true,
            rootName: '',
            locationId: '',
            permission: 'none',
            writable: true,
          })
          return
        }
        rootHandle = handle
        directoryStack = [handle]
        set({
          initialized: true,
          rootName: displayRootName(handle, 'opfs'),
          locationId,
          permission: 'granted',
          writable: true,
        })
        await restoreLastView(handle)
        return
      }
      if (!savedHandle) {
        // 没有可用句柄时保留已保存的位置展示，等待用户重新授权或选择位置
        rootHandle = null
        directoryStack = []
        set({
          initialized: true,
          rootName: meta?.name ?? '',
          locationId,
          permission: 'prompt',
          writable: false,
        })
        return
      }
      rootHandle = savedHandle
      directoryStack = [savedHandle]
      const rootName = savedHandle.name || meta?.name || ''
      let permission: LocationPermission = 'prompt'
      try {
        permission = await queryPermission(savedHandle)
      } catch {
        permission = 'prompt'
      }
      if (permission === 'granted') {
        set({
          initialized: true,
          rootName,
          locationId,
          permission,
          writable: true,
        })
        await restoreLastView(savedHandle)
        return
      }
      // 只读拖拽文件夹：写权限为 prompt 但读权限仍有效时保留只读浏览
      let readPermission: LocationPermission = 'prompt'
      try {
        readPermission = await queryPermissionMode(savedHandle, 'read')
      } catch {
        readPermission = 'prompt'
      }
      if (readPermission === 'granted') {
        set({
          initialized: true,
          rootName,
          locationId,
          permission: 'granted',
          writable: false,
        })
        await restoreLastView(savedHandle)
        return
      }
      set({
        initialized: true,
        rootName,
        locationId,
        permission,
        writable: false,
      })
    } catch {
      rootHandle = null
      directoryStack = []
      locationId = ''
      dirMeta = new Map()
      set({ initialized: true, rootName: '', locationId: '', permission: 'none', writable: true })
    } finally {
      initPromise = undefined
    }
  })()
  return initPromise
}

/** 选择（或切换）设备存储位置：原生端走系统文件夹选择框；Web 端在 Electron 等无法显示授权框的环境打开兼容弹窗 */
export const chooseFileLocation = async () => {
  if (isTauriRuntime()) {
    try {
      const handle = await pickNativeDirectory()
      if (!handle) {
        return
      }
      await adoptLocation(handle, 'disk', true)
    } catch {
      set({ error: { key: 'filesOperationFailed' } })
    }
    return
  }
  if (isElectronBrowser()) {
    set({ dialog: { type: 'location' } })
    return
  }
  const showPicker = getShowDirectoryPicker()
  if (!showPicker) {
    set({ supported: false })
    return
  }
  try {
    const handle = await showPicker({ id: 'topic-demo-files', mode: 'readwrite' })
    await adoptLocation(handle, 'disk', true)
  } catch (error) {
    if (errorName(error) === 'AbortError') {
      return
    }
    set({ error: null, dialog: { type: 'location' } })
  }
}

/** 恢复已保存位置的读写访问授权；通过后读取根目录。没有可用句柄时重新选择位置 */
export const authorizeFileLocation = async () => {
  if (!rootHandle) {
    await chooseFileLocation()
    return
  }
  const handle = rootHandle
  try {
    const permission = handle.requestPermission
      ? await handle.requestPermission({ mode: 'readwrite' })
      : 'granted'
    if (permission !== 'granted') {
      set({
        permission,
        writable: false,
        error: { key: 'filesPermissionDenied' },
        ...(isElectronBrowser() ? { dialog: { type: 'location' as const } } : {}),
      })
      return
    }
    directoryStack = [handle]
    ++listRequest
    ++metaRequest
    set({
      permission: 'granted',
      writable: true,
      error: null,
      dialog: null,
    })
    await restoreLastView(handle)
  } catch {
    set({
      permission: 'prompt',
      writable: false,
      error: { key: 'filesPermissionDenied' },
      ...(isElectronBrowser() ? { dialog: { type: 'location' as const } } : {}),
    })
  }
}

/**
 * 选中远程存储位置：保留本机位置的句柄与会话，界面显示存储名；
 * 当前仅占位提示尚未接入文件操作，真实远程读写后续接入。
 */
export const selectRemoteFileLocation = (config: FileLocationConfig) => {
  const state = get()
  if (!state.remoteLocationId) {
    localSnapshot = {
      rootName: state.rootName,
      locationId: state.locationId,
      permission: state.permission,
      writable: state.writable,
      path: state.path,
      selected: state.selected,
      mobileView: state.mobileView,
    }
  }
  ++listRequest
  ++metaRequest
  set({
    remoteLocationId: config.id,
    remoteLocationKind: config.kind,
    rootName: config.name,
    locationId: '',
    permission: 'none',
    writable: false,
    path: [],
    entries: [],
    loading: false,
    error: null,
    selected: null,
    mobileView: 'list',
    selectionMode: false,
    selectedKeys: [],
    dialog: null,
    busy: false,
  })
}

/** 从远程存储切回设备本地，恢复切换前的本机位置状态并按需重新读取当前目录 */
export const returnToLocalFileLocation = async () => {
  if (!get().remoteLocationId) {
    return
  }
  const snapshot = localSnapshot
  localSnapshot = null
  ++listRequest
  ++metaRequest
  if (!snapshot) {
    set({
      remoteLocationId: '',
      remoteLocationKind: null,
      rootName: '',
      locationId: '',
      permission: 'none',
      writable: true,
      path: [],
      entries: [],
      loading: false,
      error: null,
      selected: null,
      mobileView: 'list',
      selectionMode: false,
      selectedKeys: [],
      dialog: null,
      busy: false,
    })
    return
  }
  set({
    remoteLocationId: '',
    remoteLocationKind: null,
    rootName: snapshot.rootName,
    locationId: snapshot.locationId,
    permission: snapshot.permission,
    writable: snapshot.writable,
    path: snapshot.path,
    entries: [],
    loading: false,
    error: null,
    selected: snapshot.selected,
    mobileView: snapshot.selected ? snapshot.mobileView : 'list',
    selectionMode: false,
    selectedKeys: [],
    dialog: null,
    busy: false,
  })
  const directory = currentDirectory()
  if (snapshot.permission === 'granted' && directory) {
    await loadDirectory(directory, true)
  }
}

/** 点击「设备本地」：从远程切回本机并进入现有流程，已在本机时按现有状态选择位置或授权 */
export const chooseLocalFileLocation = async () => {
  if (get().remoteLocationId) {
    await returnToLocalFileLocation()
    const state = get()
    if (!state.rootName) {
      await chooseFileLocation()
    } else if (state.permission !== 'granted') {
      await authorizeFileLocation()
    }
    return
  }
  const state = get()
  if (!state.rootName) {
    await chooseFileLocation()
    return
  }
  if (state.permission !== 'granted') {
    await authorizeFileLocation()
    return
  }
  await chooseFileLocation()
}

/** 远程存储被编辑或删除时同步当前选中项：改名更新显示名，删除后切回设备本地 */
useFileLocations.subscribe((state) => {
  const currentId = get().remoteLocationId
  if (!currentId) {
    return
  }
  const config = state.locations.find((item) => item.id === currentId)
  if (!config) {
    void returnToLocalFileLocation()
    return
  }
  if (config.name !== get().rootName || config.kind !== get().remoteLocationKind) {
    set({ rootName: config.name, remoteLocationKind: config.kind })
  }
})

/** 使用浏览器内置存储（OPFS）作为存储位置：无需授权且完全读写，用于兼容无法弹出授权框的环境 */
export const chooseBrowserStorageLocation = async (): Promise<TranslationMessage | null> => {
  const handle = await getBrowserStorageDirectory()
  if (!handle) {
    return { key: 'filesBrowserStorageUnsupported' }
  }
  try {
    await adoptLocation(handle, 'opfs', true)
    return null
  } catch {
    return { key: 'filesOperationFailed' }
  }
}

/**
 * 采用拖拽进来的本地文件夹：优先使用 FSA 句柄（有读权限即可浏览，有写权限则完全读写）；
 * Electron 等环境拿不到读权限时退回传统拖放目录项，以只读方式浏览
 */
export const adoptDroppedDirectory = async (
  handle: DirectoryHandle | null,
  legacyEntry: LegacyFsEntry | null
): Promise<TranslationMessage | null> => {
  try {
    if (handle && (await queryPermissionMode(handle, 'read')) === 'granted') {
      const writable = await ensurePermission(handle, 'readwrite')
      await adoptLocation(handle, 'disk', writable)
      return null
    }
    if (legacyEntry?.isDirectory) {
      await adoptLocation(createReadOnlyDirectoryHandle(legacyEntry), 'disk', false, false)
      return null
    }
    return { key: 'filesPermissionDenied' }
  } catch {
    return { key: 'filesOperationFailed' }
  }
}

/** 进入子文件夹 */
export const openFileDirectory = (entry: FileEntry) => {
  if (entry.kind !== 'directory') {
    return
  }
  directoryStack = [...directoryStack, entry.handle]
  set({
    selected: null,
    mobileView: 'list',
    error: null,
    selectionMode: false,
    selectedKeys: [],
    dialog: null,
  })
  void loadDirectory(entry.handle)
}

/** 跳到路径中的某一级：0 为根目录，n 为第 n 级子目录 */
export const goToFileDirectoryLevel = (level: number) => {
  if (level < 0 || level >= directoryStack.length || level === directoryStack.length - 1) {
    return
  }
  directoryStack = directoryStack.slice(0, level + 1)
  const directory = directoryStack[level]
  if (!directory) {
    return
  }
  set({
    selected: null,
    mobileView: 'list',
    error: null,
    selectionMode: false,
    selectedKeys: [],
    dialog: null,
  })
  void loadDirectory(directory)
}

/** 返回上一级目录 */
export const goUpFileDirectory = () => {
  if (directoryStack.length <= 1) {
    return
  }
  goToFileDirectoryLevel(directoryStack.length - 2)
}

/** 重新读取当前目录 */
export const refreshFileDirectory = () => {
  const directory = currentDirectory()
  if (!directory || get().permission !== 'granted') {
    return
  }
  void loadDirectory(directory)
}

/** 选中文件：桌面端在右侧预览，移动端切到全屏预览页 */
export const selectLocalFile = (entry: FileEntry) => {
  if (entry.kind !== 'file') {
    return
  }
  set({
    selected: { name: entry.name, handle: entry.handle },
    mobileView: 'preview',
    error: null,
  })
  persistLastView()
}

/** 关闭文件预览：桌面端清空预览区，移动端返回文件清单 */
export const closeLocalFilePreview = () => {
  set({ selected: null, mobileView: 'list' })
  persistLastView()
}

/** 打开当前存储位置下指定路径的目录（供上下文定位使用）；路径不可访问时返回 false */
export const openFileDirectoryPath = async (path: string[]): Promise<boolean> => {
  if (!get().initialized) {
    await initLocalFiles()
  }
  const root = rootHandle
  if (!root || get().permission !== 'granted') {
    return false
  }
  try {
    const stack: DirectoryHandle[] = [root]
    for (let depth = 1; depth <= path.length; depth++) {
      stack.push(await getDirectoryByPath(root, path.slice(0, depth)))
    }
    directoryStack = stack
    set({
      selected: null,
      mobileView: 'list',
      error: null,
      selectionMode: false,
      selectedKeys: [],
      dialog: null,
    })
    await loadDirectory(stack[stack.length - 1])
    return true
  } catch {
    return false
  }
}

/** 切换排序方式并立即重排当前列表 */
export const setFileSort = (sortKey: FileSortKey) => {
  set((state) => ({ sortKey, entries: sortEntries(state.entries, sortKey) }))
}

/** 进入多选模式 */
export const enterFileSelectionMode = () => {
  if (get().selectionMode) {
    return
  }
  set({ selectionMode: true, selectedKeys: [] })
}

/** 退出多选模式并清空已选项 */
export const exitFileSelectionMode = () => set({ selectionMode: false, selectedKeys: [] })

/** 多选模式下切换某一项的选中状态 */
export const toggleFileSelection = (entry: FileEntry) => {
  const key = entryKey(entry)
  const { selectedKeys } = get()
  set({
    selectedKeys: selectedKeys.includes(key)
      ? selectedKeys.filter((item) => item !== key)
      : [...selectedKeys, key],
  })
}

/** 读取当前多选选中的列表项 */
export const getSelectedFileEntries = (): FileEntry[] => {
  const { entries, selectedKeys } = get()
  const keys = new Set(selectedKeys)
  return entries.filter((entry) => keys.has(entryKey(entry)))
}

/** 打开操作对话框 */
export const openFileDialog = (dialog: FileDialog) => set({ dialog })

/** 关闭操作对话框 */
export const closeFileDialog = () => set({ dialog: null })

/** 当前目录与目标路径是否一致（忽略大小写） */
const samePath = (a: string[], b: string[]) =>
  a.length === b.length &&
  a.every((segment, index) => segment.toLowerCase() === b[index].toLowerCase())

/** 目标路径是否位于某个路径之内（含相同路径） */
const isPathWithin = (path: string[], parent: string[]) =>
  path.length >= parent.length &&
  parent.every((segment, index) => segment.toLowerCase() === path[index].toLowerCase())

/** 校验移动/复制目标：同一目录移动无意义，且不能把文件夹放进自身或其子目录 */
export const isInvalidFileDestination = (
  entries: FileEntry[],
  sourcePath: string[],
  destPath: string[],
  type: 'move' | 'copy'
) => {
  if (type === 'move' && samePath(sourcePath, destPath)) {
    return true
  }
  return entries.some(
    (entry) => entry.kind === 'directory' && isPathWithin(destPath, [...sourcePath, entry.name])
  )
}

/** 解析移动/复制的目标目录句柄 */
const resolveDestinationDirectory = async (
  entries: FileEntry[],
  destPath: string[],
  type: 'move' | 'copy'
): Promise<DirectoryHandle | null> => {
  if (!rootHandle) {
    return null
  }
  const sourcePath = get().path
  if (isInvalidFileDestination(entries, sourcePath, destPath, type)) {
    return null
  }
  return await getDirectoryByPath(rootHandle, destPath)
}

/** 当前目录是否包含被删除/移动的预览文件 */
const selectedEntryAffected = (entries: FileEntry[]) => {
  const current = get().selected
  return (
    current !== null &&
    entries.some((entry) => entry.kind === 'file' && entry.name === current.name)
  )
}

/** 新建空文件 */
export const createLocalFile = async (name: string): Promise<TranslationMessage | null> => {
  const directory = currentDirectory()
  const trimmed = name.trim()
  if (!directory) {
    return { key: 'filesOperationFailed' }
  }
  if (!isValidFileName(trimmed)) {
    return { key: 'filesInvalidName' }
  }
  set({ busy: true })
  try {
    const names = await listChildNames(directory)
    if (hasNameConflict(names, trimmed)) {
      return { key: 'filesNameExists' }
    }
    await createEmptyFile(directory, trimmed)
    touchDirMeta(currentPath())
    await loadDirectory(directory, true)
    return null
  } catch (error) {
    return describeOperationError(error)
  } finally {
    set({ busy: false })
  }
}

/** 新建文件夹 */
export const createLocalDirectory = async (name: string): Promise<TranslationMessage | null> => {
  const directory = currentDirectory()
  const trimmed = name.trim()
  if (!directory) {
    return { key: 'filesOperationFailed' }
  }
  if (!isValidFileName(trimmed)) {
    return { key: 'filesInvalidName' }
  }
  set({ busy: true })
  try {
    const names = await listChildNames(directory)
    if (hasNameConflict(names, trimmed)) {
      return { key: 'filesNameExists' }
    }
    await createDirectory(directory, trimmed)
    touchDirMeta(currentPath())
    await loadDirectory(directory, true)
    return null
  } catch (error) {
    return describeOperationError(error)
  } finally {
    set({ busy: false })
  }
}

/** 重命名当前目录下的某一项：复制为新名称后删除旧项，保持句柄兼容性 */
export const renameLocalEntry = async (
  entry: FileEntry,
  name: string
): Promise<TranslationMessage | null> => {
  const directory = currentDirectory()
  const trimmed = name.trim()
  if (!directory) {
    return { key: 'filesOperationFailed' }
  }
  if (!isValidFileName(trimmed)) {
    return { key: 'filesInvalidName' }
  }
  if (trimmed === entry.name) {
    return null
  }
  set({ busy: true })
  try {
    const names = await listChildNames(directory)
    const others = names.filter((item) => item !== entry.name)
    if (hasNameConflict(others, trimmed)) {
      return { key: 'filesNameExists' }
    }
    await copyHandleToDirectory(entry.handle, directory, trimmed)
    await removeEntry(directory, entry)
    const parentPath = currentPath()
    if (entry.kind === 'directory') {
      migrateDirMeta([...parentPath, entry.name], [...parentPath, trimmed])
    }
    touchDirMeta(parentPath)
    if (entry.kind === 'file' && get().selected?.name === entry.name) {
      const newHandle = await directory.getFileHandle(trimmed)
      set({ selected: { name: trimmed, handle: newHandle } })
    }
    await loadDirectory(directory, true)
    return null
  } catch (error) {
    return describeOperationError(error)
  } finally {
    set({ busy: false })
  }
}

/** 删除当前目录下的一项或多项 */
export const deleteLocalEntries = async (
  entries: FileEntry[]
): Promise<TranslationMessage | null> => {
  const directory = currentDirectory()
  if (!directory || entries.length === 0) {
    return { key: 'filesOperationFailed' }
  }
  set({ busy: true })
  try {
    const parentPath = currentPath()
    for (const entry of entries) {
      await removeEntry(directory, entry)
      if (entry.kind === 'directory') {
        removeDirMeta([...parentPath, entry.name])
      }
    }
    touchDirMeta(parentPath)
    const affected = selectedEntryAffected(entries)
    set({
      selectionMode: false,
      selectedKeys: [],
      ...(affected ? { selected: null, mobileView: 'list' as const } : {}),
    })
    await loadDirectory(directory, true)
    return null
  } catch (error) {
    return describeOperationError(error)
  } finally {
    set({ busy: false })
  }
}

/** 移动当前目录下的若干项到指定目标目录 */
export const moveLocalEntries = async (
  entries: FileEntry[],
  destPath: string[]
): Promise<TranslationMessage | null> => {
  const sourceDirectory = currentDirectory()
  if (!sourceDirectory || entries.length === 0) {
    return { key: 'filesOperationFailed' }
  }
  set({ busy: true })
  try {
    const destDirectory = await resolveDestinationDirectory(entries, destPath, 'move')
    if (!destDirectory) {
      return { key: 'filesDestinationInvalid' }
    }
    const sourcePath = currentPath()
    const destNames = await listChildNames(destDirectory)
    for (const entry of entries) {
      const targetName = uniqueName(destNames, entry.name, entry.kind)
      await copyHandleToDirectory(entry.handle, destDirectory, targetName)
      await removeEntry(sourceDirectory, entry)
      destNames.push(targetName)
      if (entry.kind === 'directory') {
        migrateDirMeta([...sourcePath, entry.name], [...destPath, targetName])
      }
    }
    touchDirMeta(sourcePath)
    touchDirMeta(destPath)
    const affected = selectedEntryAffected(entries)
    set({
      selectionMode: false,
      selectedKeys: [],
      ...(affected ? { selected: null, mobileView: 'list' as const } : {}),
    })
    await loadDirectory(sourceDirectory, true)
    return null
  } catch (error) {
    return describeOperationError(error)
  } finally {
    set({ busy: false })
  }
}

/** 复制当前目录下的若干项到指定目标目录，同名时自动追加序号 */
export const copyLocalEntries = async (
  entries: FileEntry[],
  destPath: string[]
): Promise<TranslationMessage | null> => {
  const sourceDirectory = currentDirectory()
  if (!sourceDirectory || entries.length === 0) {
    return { key: 'filesOperationFailed' }
  }
  set({ busy: true })
  try {
    const destDirectory = await resolveDestinationDirectory(entries, destPath, 'copy')
    if (!destDirectory) {
      return { key: 'filesDestinationInvalid' }
    }
    const sourcePath = currentPath()
    const destNames = await listChildNames(destDirectory)
    for (const entry of entries) {
      const targetName = uniqueName(destNames, entry.name, entry.kind)
      await copyHandleToDirectory(entry.handle, destDirectory, targetName)
      destNames.push(targetName)
    }
    touchDirMeta(destPath)
    set({ selectionMode: false, selectedKeys: [] })
    if (samePath(sourcePath, destPath)) {
      await loadDirectory(sourceDirectory, true)
    }
    return null
  } catch (error) {
    return describeOperationError(error)
  } finally {
    set({ busy: false })
  }
}

/** 上传本地文件到当前目录，同名时自动追加序号 */
export const uploadLocalFiles = async (files: File[]): Promise<TranslationMessage | null> => {
  const directory = currentDirectory()
  if (!directory || files.length === 0) {
    return null
  }
  set({ busy: true })
  try {
    const names = await listChildNames(directory)
    for (const file of files) {
      const targetName = uniqueName(names, file.name, 'file')
      await writeFileToDirectory(directory, targetName, file)
      names.push(targetName)
    }
    touchDirMeta(currentPath())
    await loadDirectory(directory, true)
    return null
  } catch (error) {
    return describeOperationError(error)
  } finally {
    set({ busy: false })
  }
}

/** 保存编辑后的文本：写回文件并静默刷新当前目录列表中的大小与修改时间 */
export const saveLocalFile = async (
  file: SelectedLocalFile,
  content: string
): Promise<TranslationMessage | null> => {
  set({ busy: true })
  try {
    await writeFileHandle(file.handle, content)
    const directory = currentDirectory()
    if (directory) {
      await loadDirectory(directory, true)
    }
    return null
  } catch (error) {
    return describeOperationError(error)
  } finally {
    set({ busy: false })
  }
}

/** 下载单个文件，仅文件项有效 */
export const downloadLocalEntry = async (entry: FileEntry): Promise<TranslationMessage | null> => {
  if (entry.kind !== 'file') {
    return null
  }
  try {
    await downloadFileEntry(entry)
    return null
  } catch (error) {
    return describeOperationError(error)
  }
}

/** 列出目标目录下的子文件夹名称，供移动/复制目标选择器使用 */
export const listFileSubdirectories = async (path: string[]): Promise<string[]> => {
  const root = rootHandle
  if (!root || get().permission !== 'granted') {
    return []
  }
  try {
    const directory = await getDirectoryByPath(root, path)
    const directories = await listChildDirectories(directory)
    return directories.map((child) => child.name)
  } catch {
    return []
  }
}

/** 列出当前存储位置根目录下指定路径的直接子项，供插入图片/文件选择器浏览；失败返回 null */
export const listLocalDirectory = async (path: string[]): Promise<FileEntry[] | null> => {
  if (!get().initialized) {
    await initLocalFiles()
  }
  const root = rootHandle
  if (!root || get().permission !== 'granted') {
    return null
  }
  try {
    const directory = await getDirectoryByPath(root, path)
    const entries = await listDirectory(directory)
    const directories: FileEntry[] = []
    const files: FileEntry[] = []
    entries.forEach((entry) => {
      if (entry.kind === 'directory') {
        directories.push(entry)
      } else {
        files.push(entry)
      }
    })
    directories.sort((a, b) => compareByName(a.name, b.name))
    files.sort((a, b) => compareByName(a.name, b.name))
    return [...directories, ...files]
  } catch {
    return null
  }
}

/** 按当前存储位置根目录下的相对路径读取文件信息；不存在、越界或未授权返回 null */
export const readLocalFileAtPath = async (
  path: string[]
): Promise<{ name: string; handle: FileHandle } | null> => {
  if (path.length === 0) {
    return null
  }
  if (!get().initialized) {
    await initLocalFiles()
  }
  const root = rootHandle
  if (!root || get().permission !== 'granted') {
    return null
  }
  try {
    const directory = await getDirectoryByPath(root, path.slice(0, -1))
    const name = path[path.length - 1]
    return { name, handle: await directory.getFileHandle(name) }
  } catch {
    return null
  }
}

/** 在文件页定位到指定路径所在目录并打开该文件的预览；失败返回 false */
export const openLocalFileAtPath = async (path: string[]): Promise<boolean> => {
  if (path.length === 0) {
    return false
  }
  const opened = await openFileDirectoryPath(path.slice(0, -1))
  if (!opened) {
    return false
  }
  const name = path[path.length - 1]
  const entry = get().entries.find((item) => item.kind === 'file' && item.name === name)
  if (!entry) {
    return false
  }
  selectLocalFile(entry)
  return true
}

/**
 * 解析话题关联位置对应的目录或文件句柄，供话题时自动携带工作区或文件内容。
 * 当前存储位置与关联不一致、或未授权访问时返回 null。
 */
export const resolveLinkedFileSource = async (
  link: TopicFileLink
): Promise<
  { kind: 'directory'; handle: DirectoryHandle } | { kind: 'file'; handle: FileHandle } | null
> => {
  if (!get().initialized) {
    await initLocalFiles()
  }
  const root = rootHandle
  if (!root || get().permission !== 'granted' || locationId !== link.locationId) {
    return null
  }
  try {
    const directory = await getDirectoryByPath(root, link.path)
    if (!link.file) {
      return { kind: 'directory', handle: directory }
    }
    return { kind: 'file', handle: await directory.getFileHandle(link.file) }
  } catch {
    return null
  }
}

import { create } from 'zustand'
import type { TranslationMessage } from '../../i18n/index.js'
import { loadRootDirectory, saveRootDirectory } from './fileDb.js'
import {
  getShowDirectoryPicker,
  type DirectoryHandle,
  type FileEntry,
  type FileHandle,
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

type LocalFilesState = {
  /** 浏览器是否支持 File System Access API */
  supported: boolean
  /** 是否已完成上次存储位置的恢复检查 */
  initialized: boolean
  rootName: string
  permission: LocationPermission
  /** 当前目录相对根目录的路径（不含根目录本身） */
  path: string[]
  entries: FileEntry[]
  loading: boolean
  error: TranslationMessage | null
  selected: SelectedLocalFile | null
  mobileView: FilesMobileView
}

const isSupported = () => typeof getShowDirectoryPicker() === 'function'

export const useLocalFiles = create<LocalFilesState>(() => ({
  supported: isSupported(),
  initialized: false,
  rootName: '',
  permission: 'none',
  path: [],
  entries: [],
  loading: false,
  error: null,
  selected: null,
  mobileView: 'list',
}))

const { getState: get, setState: set } = useLocalFiles

let rootHandle: DirectoryHandle | null = null
/** 当前目录栈：第一项是根目录，后面的项依次是进入的子目录 */
let directoryStack: DirectoryHandle[] = []
let initPromise: Promise<void> | undefined
/** 目录读取请求序号；切目录或换位置后丢弃旧请求的结果 */
let listRequest = 0

const errorName = (error: unknown) =>
  typeof error === 'object' && error !== null && 'name' in error
    ? String((error as { name?: unknown }).name)
    : ''

const currentPath = () => directoryStack.slice(1).map((handle) => handle.name)

const queryPermission = async (handle: DirectoryHandle): Promise<LocationPermission> =>
  handle.queryPermission ? await handle.queryPermission({ mode: 'read' }) : 'granted'

/** 列出目录的直接子项：文件夹在前、文件在后，按名称自然排序 */
const listDirectory = async (directory: DirectoryHandle): Promise<FileEntry[]> => {
  const entries: FileEntry[] = []
  for await (const handle of directory.values()) {
    if (handle.kind === 'directory') {
      entries.push({ name: handle.name, kind: 'directory', handle })
    } else {
      entries.push({ name: handle.name, kind: 'file', handle })
    }
  }
  return entries.sort((a, b) =>
    a.kind === b.kind
      ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      : a.kind === 'directory'
        ? -1
        : 1
  )
}

/** 读取指定目录并写入列表；并发的后一次读取会让前一次结果失效 */
const loadDirectory = async (directory: DirectoryHandle) => {
  const request = ++listRequest
  set({ loading: true, error: null, path: currentPath() })
  try {
    const entries = await listDirectory(directory)
    if (request !== listRequest) {
      return
    }
    set({ entries, loading: false })
  } catch {
    if (request !== listRequest) {
      return
    }
    set({ entries: [], loading: false, error: { key: 'filesLoadFailed' } })
  }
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
      const handle = await loadRootDirectory()
      if (!handle) {
        set({ initialized: true })
        return
      }
      rootHandle = handle
      directoryStack = [handle]
      const permission = await queryPermission(handle)
      set({ initialized: true, rootName: handle.name, permission })
      if (permission === 'granted') {
        await loadDirectory(handle)
      }
    } catch {
      rootHandle = null
      directoryStack = []
      set({ initialized: true, rootName: '', permission: 'none' })
    } finally {
      initPromise = undefined
    }
  })()
  return initPromise
}

/** 选择（或切换）设备存储位置：打开系统目录选择器并记住句柄 */
export const chooseFileLocation = async () => {
  const showPicker = getShowDirectoryPicker()
  if (!showPicker) {
    set({ supported: false })
    return
  }
  try {
    const handle = await showPicker({ id: 'chat-demo-files', mode: 'read' })
    rootHandle = handle
    directoryStack = [handle]
    ++listRequest
    set({
      initialized: true,
      rootName: handle.name,
      permission: 'granted',
      path: [],
      entries: [],
      loading: false,
      error: null,
      selected: null,
      mobileView: 'list',
    })
    // 句柄保存失败只影响下次恢复，本次仍可正常浏览
    void saveRootDirectory(handle).catch(() => {})
    await loadDirectory(handle)
  } catch (error) {
    if (errorName(error) === 'AbortError') {
      return
    }
    set({ error: { key: 'filesPickFailed' } })
  }
}

/** 恢复已保存位置的访问授权；通过后读取根目录 */
export const authorizeFileLocation = async () => {
  if (!rootHandle) {
    return
  }
  const handle = rootHandle
  try {
    const permission = handle.requestPermission
      ? await handle.requestPermission({ mode: 'read' })
      : 'granted'
    if (permission !== 'granted') {
      set({ permission, error: { key: 'filesPermissionDenied' } })
      return
    }
    directoryStack = [handle]
    ++listRequest
    set({
      permission: 'granted',
      path: [],
      entries: [],
      selected: null,
      mobileView: 'list',
      error: null,
    })
    await loadDirectory(handle)
  } catch {
    set({ permission: 'prompt', error: { key: 'filesPermissionDenied' } })
  }
}

/** 进入子文件夹 */
export const openFileDirectory = (entry: FileEntry) => {
  if (entry.kind !== 'directory') {
    return
  }
  directoryStack = [...directoryStack, entry.handle]
  set({ selected: null, error: null })
  void loadDirectory(entry.handle)
}

/** 返回上一级目录 */
export const goUpFileDirectory = () => {
  if (directoryStack.length <= 1) {
    return
  }
  directoryStack = directoryStack.slice(0, -1)
  const directory = directoryStack[directoryStack.length - 1]
  if (!directory) {
    return
  }
  set({ selected: null, error: null })
  void loadDirectory(directory)
}

/** 重新读取当前目录 */
export const refreshFileDirectory = () => {
  const directory = directoryStack[directoryStack.length - 1]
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
}

/** 移动端预览页返回文件清单 */
export const showMobileFileList = () => set({ mobileView: 'list' })

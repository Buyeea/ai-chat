import { create } from 'zustand'
import { translate } from '../../i18n/index.js'
import { kvGet, kvSet } from '../../platform/kv.js'
import {
  deleteLocalLocation,
  loadLocalLocations,
  saveLocalLocation,
  type LocalLocationRecord,
  type LocationMode,
} from './fileDb.js'
import type { DirectoryHandle } from './types.js'
import { getFilesScope, scopeStorageKey } from './scope.js'

/** 已保存的设备本地位置条目 */
export type LocalLocationEntry = LocalLocationRecord

type LocalLocationsState = {
  /** 已添加的设备本地位置列表 */
  locations: LocalLocationEntry[]
  /** 是否已完成列表读取 */
  loaded: boolean
}

/** 设备本地位置列表：支持添加多个本地文件夹并在存储位置菜单中切换 */
export const useLocalLocations = create<LocalLocationsState>(() => ({
  locations: [],
  loaded: false,
}))

const ACTIVE_KEY = scopeStorageKey('topic-demo:files-active-local', 'knowledge')

const activeKey = () => scopeStorageKey(ACTIVE_KEY, getFilesScope())

/** 当前选中的设备本地位置记录键；空字符串表示没有记录 */
export const readActiveLocalLocationKey = (): string => kvGet(activeKey()) ?? ''

/** 记住当前选中的设备本地位置记录键 */
export const saveActiveLocalLocationKey = (key: string) => {
  kvSet(activeKey(), key || null)
}

/** 设备本地位置的显示名称：浏览器内置存储使用本地化名称，本地文件夹优先使用已保存名称或句柄名 */
export const localLocationDisplayName = (
  entry: Pick<LocalLocationEntry, 'mode' | 'name' | 'handle'>
) =>
  entry.mode === 'opfs'
    ? translate('filesBrowserStorageName')
    : entry.name || entry.handle?.name || translate('filesDeviceLocal')

/** 当前运行环境是否为 Electron（IDE 内置浏览器等），其无法显示文件夹授权确认框 */
export const isElectronBrowser = () =>
  typeof navigator !== 'undefined' && /Electron\//i.test(navigator.userAgent)

/** 本地位置显示名称：浏览器内置存储使用本地化名称，本地文件夹优先使用文件夹名 */
export const localEntryName = (entry: LocalLocationEntry, handle: DirectoryHandle | null) =>
  entry.mode === 'opfs'
    ? localLocationDisplayName(entry)
    : entry.name || handle?.name || localLocationDisplayName(entry)

/** 查找与新选择文件夹相同的已有本地位置：浏览器内置存储与原生路径、Web 句柄相同即复用 */
export const findSameLocalEntry = async (
  entries: LocalLocationEntry[],
  handle: DirectoryHandle,
  mode: LocationMode
): Promise<LocalLocationEntry | null> => {
  if (mode === 'opfs') {
    return entries.find((entry) => entry.mode === 'opfs') ?? null
  }
  const isSame = (handle as { isSameEntry?: (other: DirectoryHandle) => Promise<boolean> })
    .isSameEntry
  for (const entry of entries) {
    if (entry.mode !== 'disk' || !entry.handle) {
      continue
    }
    if (handle.nativePath && entry.handle.nativePath === handle.nativePath) {
      return entry
    }
    if (isSame) {
      try {
        if (await isSame.call(handle, entry.handle)) {
          return entry
        }
      } catch {
        // 无法比较时按新位置处理
      }
    }
  }
  return null
}

const compareByName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

const sortEntries = (entries: LocalLocationEntry[]): LocalLocationEntry[] =>
  entries
    .slice()
    .sort((a, b) => compareByName(localLocationDisplayName(a), localLocationDisplayName(b)))

/** 读取已保存的设备本地位置列表并写入状态 */
export const loadLocalLocationEntries = async (): Promise<LocalLocationEntry[]> => {
  const scope = getFilesScope()
  const locations = sortEntries(await loadLocalLocations(scope))
  // 读取期间已切换到其他范围时丢弃旧结果，避免覆盖新范围的位置列表
  if (scope === getFilesScope()) {
    useLocalLocations.setState({ locations, loaded: true })
  }
  return locations
}

/** 新增或更新一个设备本地位置：先更新内存列表供界面即时展示，再持久化到本地存储 */
export const persistLocalLocationEntry = async (entry: LocalLocationEntry): Promise<void> => {
  useLocalLocations.setState((state) => ({
    locations: sortEntries([...state.locations.filter((item) => item.key !== entry.key), entry]),
    loaded: true,
  }))
  try {
    await saveLocalLocation(entry, getFilesScope())
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[files] 保存设备本地位置失败', error)
  }
}

/** 移除一个设备本地位置：更新内存列表并删除持久化记录 */
export const removeLocalLocationEntry = async (
  entry: Pick<LocalLocationEntry, 'key' | 'locationId'>
): Promise<void> => {
  useLocalLocations.setState((state) => ({
    locations: state.locations.filter((item) => item.key !== entry.key),
    loaded: true,
  }))
  try {
    await deleteLocalLocation(entry, getFilesScope())
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[files] 删除设备本地位置失败', error)
  }
}

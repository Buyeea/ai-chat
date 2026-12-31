import { create } from 'zustand'
import { translate } from '../../i18n/index.js'
import { kvGet, kvSet } from '../../platform/kv.js'
import {
  deleteLocalLocation,
  loadLocalLocations,
  saveLocalLocation,
  type LocalLocationRecord,
} from './fileDb.js'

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

const ACTIVE_KEY = 'topic-demo:files-active-local'

/** 当前选中的设备本地位置记录键；空字符串表示没有记录 */
export const readActiveLocalLocationKey = (): string => kvGet(ACTIVE_KEY) ?? ''

/** 记住当前选中的设备本地位置记录键 */
export const saveActiveLocalLocationKey = (key: string) => {
  kvSet(ACTIVE_KEY, key || null)
}

/** 设备本地位置的显示名称：浏览器内置存储使用本地化名称，本地文件夹优先使用已保存名称或句柄名 */
export const localLocationDisplayName = (
  entry: Pick<LocalLocationEntry, 'mode' | 'name' | 'handle'>
) =>
  entry.mode === 'opfs'
    ? translate('filesBrowserStorageName')
    : entry.name || entry.handle?.name || translate('filesDeviceLocal')

const compareByName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

const sortEntries = (entries: LocalLocationEntry[]): LocalLocationEntry[] =>
  entries
    .slice()
    .sort((a, b) => compareByName(localLocationDisplayName(a), localLocationDisplayName(b)))

/** 读取已保存的设备本地位置列表并写入状态 */
export const loadLocalLocationEntries = async (): Promise<LocalLocationEntry[]> => {
  const locations = sortEntries(await loadLocalLocations())
  useLocalLocations.setState({ locations, loaded: true })
  return locations
}

/** 新增或更新一个设备本地位置：先更新内存列表供界面即时展示，再持久化到本地存储 */
export const persistLocalLocationEntry = async (entry: LocalLocationEntry): Promise<void> => {
  useLocalLocations.setState((state) => ({
    locations: sortEntries([...state.locations.filter((item) => item.key !== entry.key), entry]),
    loaded: true,
  }))
  try {
    await saveLocalLocation(entry)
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
    await deleteLocalLocation(entry)
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[files] 删除设备本地位置失败', error)
  }
}

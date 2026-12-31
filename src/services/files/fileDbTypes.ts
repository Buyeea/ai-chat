import type { DirectoryHandle } from './types.js'

/** 存储位置类型：disk 为本地文件夹，opfs 为浏览器内置存储（兼容模式） */
export type LocationMode = 'disk' | 'opfs'

/** 存储位置的基础信息：与目录句柄分开保存，句柄无法持久化时仍能恢复位置展示 */
export type LocationMeta = {
  locationId: string
  mode: LocationMode
  /** 本地文件夹名称；浏览器内置存储为空字符串 */
  name: string
}

/** 已保存的设备本地位置记录：基础信息 + 可恢复的目录句柄 */
export type LocalLocationRecord = LocationMeta & {
  /** 记录唯一键：新增位置使用 locationId，旧版本留下的单位置记录可能为 root */
  key: string
  /** 目录句柄；原生端由保存的路径重建，句柄丢失或路径失效时为 null */
  handle: DirectoryHandle | null
}

export const createLocationId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

/** 目录元信息主键：位置 ID + 相对根目录的路径（文件名不含 /，可直接拼接） */
export const dirMetaKey = (locationId: string, path: string[]) => `${locationId}|${path.join('/')}`

/** 存储位置类型：disk 为本地文件夹，opfs 为浏览器内置存储（兼容模式） */
export type LocationMode = 'disk' | 'opfs'

/** 存储位置的基础信息：与目录句柄分开保存，句柄无法持久化时仍能恢复位置展示 */
export type LocationMeta = {
  locationId: string
  mode: LocationMode
  /** 本地文件夹名称；浏览器内置存储为空字符串 */
  name: string
}

export const createLocationId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

/** 目录元信息主键：位置 ID + 相对根目录的路径（文件名不含 /，可直接拼接） */
export const dirMetaKey = (locationId: string, path: string[]) => `${locationId}|${path.join('/')}`

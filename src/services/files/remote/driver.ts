/** 远程存储目录项：由各协议驱动统一返回，供虚拟句柄转换为文件/文件夹句柄 */
export type RemoteEntry = {
  name: string
  kind: 'file' | 'directory'
  size?: number
  modifiedAt?: number
}

export type RemoteFileData = {
  blob: Blob
  size: number
  lastModified: number
}

/**
 * 远程存储驱动：只关心协议层的目录列举与文件读写，
 * 句柄、排序、移动/复制/重命名等通用逻辑由 handles.ts 与现有文件操作复用。
 */
export type RemoteDriver = {
  /** 列出目录的直接子项 */
  list(path: string[]): Promise<RemoteEntry[]>
  /** 读取文件内容与元信息 */
  readFile(path: string[]): Promise<RemoteFileData>
  /** 写入（新建或覆盖）文件内容 */
  writeFile(path: string[], data: Blob): Promise<void>
  /** 创建文件夹（已存在视为成功） */
  createDirectory(path: string[]): Promise<void>
  /** 删除文件或文件夹（文件夹递归删除）；isDirectory 来自句柄调用时的递归标记 */
  remove(path: string[], isDirectory: boolean): Promise<void>
  /** 读取文件元信息；不存在或不是文件时返回 null */
  statFile(path: string[]): Promise<{ size: number; lastModified: number } | null>
}

/** 子项名称校验：远程路径由名称拼接，禁止空名、相对路径与分隔符 */
export const assertChildName = (name: string): void => {
  if (!name || name === '.' || name === '..' || /[\\/]/.test(name)) {
    throw new DOMException('Invalid name', 'InvalidModificationError')
  }
}

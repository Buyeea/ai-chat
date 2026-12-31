/**
 * 文件功能的使用范围：知识库（发现页小应用）与工作区（文件栏）。
 * 两者复用同一套文件页界面与操作，但存储位置、远程配置、上次浏览位置等持久化数据完全独立，
 * 避免在知识库中增删或切换位置影响工作区，反之亦然。
 */
export type FilesScope = 'knowledge' | 'workspace'

let currentScope: FilesScope = 'knowledge'

export const getFilesScope = (): FilesScope => currentScope

export const setFilesScope = (scope: FilesScope) => {
  currentScope = scope
}

/** 按范围派生存储键：知识库沿用原键（接管已有位置数据），工作区使用独立后缀 */
export const scopeStorageKey = (base: string, scope: FilesScope = currentScope): string =>
  scope === 'knowledge' ? base : `${base}-workspace`

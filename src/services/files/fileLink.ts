import type { SessionFileLink } from '../chat/types.js'

/** 根据当前存储位置、目录路径与打开的文件生成会话关联目标；未选择位置时返回 null */
export const createFileLink = (
  locationId: string,
  path: string[],
  file?: string
): SessionFileLink | null => {
  if (!locationId) {
    return null
  }
  return {
    locationId,
    path: [...path],
    ...(file ? { file } : {}),
  }
}

/** 判断会话关联是否指向当前上下文：同一存储位置、同一目录，且目录/文件级别一致 */
export const matchesFileLink = (
  link: SessionFileLink | undefined,
  scope: SessionFileLink | null
): boolean => {
  if (!link || !scope || link.locationId !== scope.locationId) {
    return false
  }
  if (link.path.length !== scope.path.length) {
    return false
  }
  for (let index = 0; index < scope.path.length; index += 1) {
    if (link.path[index] !== scope.path[index]) {
      return false
    }
  }
  return (link.file ?? '') === (scope.file ?? '')
}

/** 关联目标的稳定键，用于在上下文变化时重置侧边栏选择 */
export const fileLinkKey = (scope: SessionFileLink | null): string =>
  scope ? `${scope.locationId}|${scope.path.join('/')}|${scope.file ?? ''}` : ''

import type { TopicFileLink } from '../topic/types.js'

/** 根据当前存储位置生成话题关联目标；未选择存储位置时返回 null */
export const createFileLink = (locationId: string): TopicFileLink | null => {
  if (!locationId) {
    return null
  }
  return { locationId }
}

/** 判断话题关联是否指向同一存储位置（不区分目录或打开的文件） */
export const matchesFileLink = (
  link: TopicFileLink | undefined,
  scope: TopicFileLink | null
): boolean => {
  if (!link || !scope) {
    return false
  }
  return link.locationId === scope.locationId
}

/** 关联目标的稳定键，用于在切换存储位置时重置侧边栏选择 */
export const fileLinkKey = (scope: TopicFileLink | null): string => scope?.locationId ?? ''

import type { TopicFileLink } from '../topic/types.js'
import type { FilesScope } from './scope.js'

/** 话题关联的存储位置所属范围；旧话题没有记录时按知识库处理 */
export const fileLinkScope = (link: Pick<TopicFileLink, 'scope'>): FilesScope =>
  link.scope ?? 'knowledge'

/** 根据当前存储位置生成话题关联目标；未选择存储位置时返回 null */
export const createFileLink = (
  locationId: string,
  scope: FilesScope = 'knowledge'
): TopicFileLink | null => {
  if (!locationId) {
    return null
  }
  return { locationId, scope }
}

/** 判断话题关联是否指向同一存储位置（不区分目录或打开的文件，也不同范围混用） */
export const matchesFileLink = (
  link: TopicFileLink | undefined,
  scope: TopicFileLink | null
): boolean => {
  if (!link || !scope) {
    return false
  }
  return link.locationId === scope.locationId && fileLinkScope(link) === fileLinkScope(scope)
}

/** 关联目标的稳定键，用于在切换存储位置时重置侧边栏选择与工作区状态 */
export const fileLinkKey = (scope: TopicFileLink | null): string =>
  scope ? `${fileLinkScope(scope)}:${scope.locationId}` : ''

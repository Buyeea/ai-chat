import type { TopicFileLink } from '../topic/types.js'
import { loadLocalLocations } from './fileDb.js'
import { fileLinkScope } from './fileLink.js'
import { getActiveFileSource } from './localFiles.js'
import { createRemoteDriver, createRemoteRootHandle } from './remote/index.js'
import { readFileLocations } from './remoteLocations.js'
import type { FilesScope } from './scope.js'
import { getBrowserStorageDirectory, type DirectoryHandle } from './types.js'

/** 按范围与位置 ID 从持久化记录中重建根目录句柄，不改变当前界面使用的范围 */
const resolveStoredRoot = async (
  scope: FilesScope,
  targetLocationId: string
): Promise<DirectoryHandle | null> => {
  if (targetLocationId.startsWith('remote:')) {
    const configId = targetLocationId.slice('remote:'.length)
    const config = readFileLocations(scope).find((item) => item.id === configId)
    if (!config) {
      return null
    }
    return createRemoteRootHandle(createRemoteDriver(config), config.name)
  }
  const records = await loadLocalLocations(scope)
  const record = records.find((item) => item.locationId === targetLocationId)
  if (!record) {
    return null
  }
  if (record.mode === 'opfs') {
    return record.handle ?? (await getBrowserStorageDirectory())
  }
  return record.handle
}

/**
 * 解析话题关联存储位置对应的根目录句柄，供知识库/工作区话题读取内容与保存产物。
 * 优先使用当前已授权会话；当前不在该范围或位置不同时按关联范围读取持久化记录重建句柄。
 */
export const resolveLinkedFileSource = async (
  link: TopicFileLink
): Promise<DirectoryHandle | null> => {
  const active = getActiveFileSource(link)
  if (active) {
    return active
  }
  try {
    return await resolveStoredRoot(fileLinkScope(link), link.locationId)
  } catch {
    return null
  }
}

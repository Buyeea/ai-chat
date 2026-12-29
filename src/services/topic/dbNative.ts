import { invoke } from '@tauri-apps/api/core'
import { blobToBase64, bytesFromInvoke } from '../../platform/bytes.js'
import type { StoredFile } from './dbTypes.js'
import type { Topic, TopicSummary } from './types.js'

/**
 * 原生端话题存储适配：调用 Rust 命令写入 SQLite（话题 / 消息索引 / 附件元数据 / 暂存表），
 * 附件原件存应用数据目录，历史导入暂存文件带 s_ 前缀，提交时整体替换。
 */

type NativeFileInput = {
  id: string
  name: string
  mime: string
  size: number
  isImage: boolean
  data: string
}

const toFileInput = async (file: StoredFile): Promise<NativeFileInput> => ({
  id: file.id,
  name: file.blob instanceof File ? file.blob.name : '',
  mime: file.blob.type || '',
  size: file.blob.size,
  isImage: false,
  data: file.blob.size === 0 ? '' : await blobToBase64(file.blob),
})

const toFileInputs = (files: StoredFile[]) => Promise.all(files.map(toFileInput))

export const loadTopicSummaries = async (): Promise<TopicSummary[]> =>
  invoke<TopicSummary[]>('topic_summaries_list')

export const loadTopic = async (id: string): Promise<Topic | undefined> => {
  const topic = await invoke<Topic | null>('topic_load', { id })
  return topic ?? undefined
}

export const saveTopic = async (topic: Topic, files: StoredFile[] = []): Promise<void> => {
  await invoke('topic_save', { topic, files: await toFileInputs(files) })
}

export const renameTopic = async (id: string, title: string): Promise<void> => {
  await invoke('topic_rename', { id, title })
}

export const deleteTopic = async (topicId: string): Promise<void> => {
  await invoke('topic_delete', { topicId })
}

export const saveFiles = async (files: StoredFile[]): Promise<void> => {
  if (files.length === 0) {
    return
  }
  await invoke('attachment_save', { files: await toFileInputs(files) })
}

export const loadFile = async (id: string): Promise<Blob | undefined> => {
  try {
    const info = await invoke<{ name: string; mime: string; size: number } | null>(
      'attachment_info',
      { id }
    )
    if (!info) {
      return undefined
    }
    const buffer = await invoke<ArrayBuffer>('attachment_load', { id })
    const bytes = bytesFromInvoke(buffer)
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    return new Blob([copy], info.mime ? { type: info.mime } : undefined)
  } catch (error) {
    if (String(error).includes('NOT_FOUND')) {
      return undefined
    }
    throw error
  }
}

export const clearStaging = async (): Promise<void> => {
  await invoke('staging_clear')
}

export const addStagingTopics = async (topics: Topic[]): Promise<void> => {
  if (topics.length === 0) {
    return
  }
  await invoke('staging_add_topics', { topics })
}

export const saveStagingFiles = async (files: StoredFile[]): Promise<void> => {
  if (files.length === 0) {
    return
  }
  await invoke('staging_save_files', { files: await toFileInputs(files) })
}

export const updateStagingFileTypes = async (
  types: ReadonlyMap<string, string>,
  topicIds: ReadonlySet<string>
): Promise<void> => {
  if (topicIds.size === 0) {
    return
  }
  await invoke('staging_update_file_types', {
    types: Object.fromEntries(types),
    topicIds: [...topicIds],
  })
}

export const commitStaging = async (): Promise<TopicSummary[]> =>
  invoke<TopicSummary[]>('staging_commit')

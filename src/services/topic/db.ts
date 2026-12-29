import { isTauriRuntime } from '../../platform/runtime.js'
import * as native from './dbNative.js'
import type { StoredFile } from './dbTypes.js'
import * as web from './dbWeb.js'
import type { Topic, TopicSummary } from './types.js'

/**
 * 话题存储门面：Web 端走 IndexedDB（dbWeb），原生端走 SQLite 命令（dbNative），
 * 业务层只依赖这里导出的函数。
 */

export type { StoredFile }
export { reportStorageError } from './dbTypes.js'

const impl = isTauriRuntime() ? native : web

export const loadTopicSummaries = (): Promise<TopicSummary[]> => impl.loadTopicSummaries()

export const loadTopic = (id: string): Promise<Topic | undefined> => impl.loadTopic(id)

export const saveTopic = (topic: Topic, files: StoredFile[] = []): Promise<void> =>
  impl.saveTopic(topic, files)

export const renameTopic = (id: string, title: string): Promise<void> => impl.renameTopic(id, title)

export const deleteTopic = (topicId: string): Promise<void> => impl.deleteTopic(topicId)

export const saveFiles = (files: StoredFile[]): Promise<void> => impl.saveFiles(files)

export const loadFile = (id: string): Promise<Blob | undefined> => impl.loadFile(id)

export const clearStaging = (): Promise<void> => impl.clearStaging()

export const addStagingTopics = (topics: Topic[]): Promise<void> => impl.addStagingTopics(topics)

export const saveStagingFiles = (files: StoredFile[]): Promise<void> => impl.saveStagingFiles(files)

export const updateStagingFileTypes = (
  types: ReadonlyMap<string, string>,
  topicIds: ReadonlySet<string>
): Promise<void> => impl.updateStagingFileTypes(types, topicIds)

export const commitStaging = (): Promise<TopicSummary[]> => impl.commitStaging()

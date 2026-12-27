import { openDB, deleteDB, type DBSchema, type IDBPDatabase } from 'idb'
import {
  LEGACY_CONTEXT_KIND,
  LEGACY_TOPIC_DB,
  LEGACY_TOPIC_ID_PREFIX,
  markLegacyTopicsMigrated,
  isLegacyTopicsMigrated,
} from '../legacyData.js'
import {
  toTopicSummary,
  type Message,
  type MessageContext,
  type Topic,
  type TopicSummary,
  type UserMessage,
} from './types.js'

/** IndexedDB 存储结构版本；新增或调整存储、索引时递增。 */
const DB_VERSION = 11
const DB_NAME = 'topic-demo'

/** 文件原件按附件的本地 id 存储，所有引用同一 id 的消息共用一份；用于缩略图、打开查看，以及没有 serverId 时补传。 */
export type StoredFile = {
  id: string
  blob: Blob
}

/** 文件引用留在摘要中，删除话题时据此判断原件是否仍被引用。 */
type StoredTopicSummary = TopicSummary & { fileIds: string[] }

interface TopicDB extends DBSchema {
  /** 当前使用的话题，界面读写都在这里 */
  topics: { key: string; value: Topic }
  topicSummaries: {
    key: string
    value: StoredTopicSummary
    /** 早期版本建立的索引；删除话题不再依赖它，旧库缺失也能正常工作 */
    indexes: { fileIds: string }
  }
  /** 当前使用的文件原件 */
  files: { key: string; value: StoredFile }
  /**
   * 历史导入的暂存：导入过程中话题与原件只写入这两个存储，`topics` / `files` 保持不变；
   * 全部校验通过后在一个事务中替换正式数据并清空暂存，失败时只清空暂存。
   */
  topicsStaging: { key: string; value: Topic }
  filesStaging: { key: string; value: StoredFile }
}

let dbPromise: Promise<IDBPDatabase<TopicDB>> | null = null

const storedSummary = (topic: Topic): StoredTopicSummary => ({
  ...toTopicSummary(topic),
  fileIds: [
    ...new Set(
      topic.messages.flatMap((message) =>
        message.role === 'user' ? message.files.map((file) => file.id) : []
      )
    ),
  ],
})

const abortTransaction = (tx: { abort(): void }) => {
  try {
    tx.abort()
  } catch {
    // 事务已因请求失败中止。
  }
}

const openTopicDB = () =>
  openDB<TopicDB>(DB_NAME, DB_VERSION, {
    upgrade(db, _oldVersion, _newVersion, tx) {
      // 初始化当前格式需要的存储与索引，不迁移旧消息。
      for (const name of ['topics', 'files', 'topicsStaging', 'filesStaging'] as const) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name, { keyPath: 'id' })
        }
      }
      const summaries = db.objectStoreNames.contains('topicSummaries')
        ? tx.objectStore('topicSummaries')
        : db.createObjectStore('topicSummaries', { keyPath: 'id' })
      if (!summaries.indexNames.contains('fileIds')) {
        summaries.createIndex('fileIds', 'fileIds', { multiEntry: true })
      }
    },
  })

/** 旧版话题记录：消息上下文仍使用旧的类型与 id 前缀 */
type LegacyContext = Omit<MessageContext, 'kind' | 'id'> & { id: string; kind: string }
type LegacyMessage =
  | (Omit<UserMessage, 'contexts'> & { contexts?: LegacyContext[] })
  | Exclude<Message, UserMessage>
type LegacyTopic = Omit<Topic, 'messages'> & { messages: LegacyMessage[] }

interface LegacyTopicDB extends DBSchema {
  sessions: { key: string; value: LegacyTopic }
  sessionSummaries: { key: string; value: StoredTopicSummary }
  sessionsStaging: { key: string; value: LegacyTopic }
  files: { key: string; value: StoredFile }
  filesStaging: { key: string; value: StoredFile }
}

const migrateLegacyContext = (context: LegacyContext): MessageContext => {
  const id = context.id.startsWith(LEGACY_TOPIC_ID_PREFIX)
    ? `topic:${context.id.slice(LEGACY_TOPIC_ID_PREFIX.length)}`
    : context.id
  return {
    ...context,
    id,
    kind: context.kind === LEGACY_CONTEXT_KIND ? 'topic' : (context.kind as MessageContext['kind']),
  }
}

const migrateLegacyTopic = (topic: LegacyTopic): Topic => ({
  ...topic,
  messages: topic.messages.map(
    (message): Message =>
      message.role === 'user' && message.contexts
        ? { ...message, contexts: message.contexts.map(migrateLegacyContext) }
        : (message as Message)
  ),
})

/** 把旧库的话题、摘要与原件复制到新库，成功后删除旧库；只执行一次。 */
const migrateLegacyTopics = async (db: IDBPDatabase<TopicDB>): Promise<void> => {
  if (isLegacyTopicsMigrated()) {
    return
  }
  const legacy = await openDB<LegacyTopicDB>(LEGACY_TOPIC_DB)
  try {
    if (legacy.objectStoreNames.contains('sessions')) {
      const hasTopics = (await db.count('topics')) > 0
      if (!hasTopics) {
        const has = (store: 'sessionSummaries' | 'sessionsStaging' | 'files' | 'filesStaging') =>
          legacy.objectStoreNames.contains(store)
        const topics = await legacy.getAll('sessions')
        const summaries = has('sessionSummaries') ? await legacy.getAll('sessionSummaries') : []
        const staging = has('sessionsStaging') ? await legacy.getAll('sessionsStaging') : []
        const files = has('files') ? await legacy.getAll('files') : []
        const stagingFiles = has('filesStaging') ? await legacy.getAll('filesStaging') : []
        const tx = db.transaction(
          ['topics', 'topicSummaries', 'topicsStaging', 'files', 'filesStaging'],
          'readwrite'
        )
        for (const topic of topics) {
          await tx.objectStore('topics').put(migrateLegacyTopic(topic))
        }
        for (const summary of summaries) {
          await tx.objectStore('topicSummaries').put(summary)
        }
        for (const topic of staging) {
          await tx.objectStore('topicsStaging').put(migrateLegacyTopic(topic))
        }
        for (const file of files) {
          await tx.objectStore('files').put(file)
        }
        for (const file of stagingFiles) {
          await tx.objectStore('filesStaging').put(file)
        }
        await tx.done
      }
    }
  } finally {
    legacy.close()
  }
  markLegacyTopicsMigrated()
  // 旧库删除受其他标签页阻塞时不等待，已写入标记避免下次重复覆盖。
  void deleteDB(LEGACY_TOPIC_DB).catch(() => {})
}

// 每个操作拿到连接后立即创建事务；IndexedDB 按创建顺序执行范围重叠的事务，读取总能看到之前发起的写入。
const getDB = () =>
  (dbPromise ??= (async () => {
    const db = await openTopicDB()
    try {
      await migrateLegacyTopics(db)
    } catch (error) {
      // 迁移失败保留旧库，下次启动重试；不阻塞界面使用新库。
      reportStorageError('migrate legacy topics')(error)
    }
    return db
  })().catch((error: unknown) => {
    // 打开失败后允许界面重试，避免一直复用已拒绝的 Promise。
    dbPromise = null
    throw error
  }))

export const loadTopicSummaries = async (): Promise<TopicSummary[]> =>
  (await (await getDB()).getAll('topicSummaries')).map(toTopicSummary)

export const loadTopic = async (id: string): Promise<Topic | undefined> =>
  (await getDB()).get('topics', id)

export const saveTopic = async (topic: Topic, files: StoredFile[] = []): Promise<void> => {
  const summary = storedSummary(topic)
  const tx = (await getDB()).transaction(['topics', 'topicSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const file of files) {
          await tx.objectStore('files').put(file)
        }
        await tx.objectStore('topics').put(topic)
        await tx.objectStore('topicSummaries').put(summary)
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 未打开的话题也可重命名，只读取该话题，原子更新详情和列表。 */
export const renameTopic = async (id: string, title: string): Promise<void> => {
  const tx = (await getDB()).transaction(['topics', 'topicSummaries'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const topics = tx.objectStore('topics')
        const topic = await topics.get(id)
        if (topic) {
          topic.title = title
          await topics.put(topic)
          await tx.objectStore('topicSummaries').put(storedSummary(topic))
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/** 删除话题，仅清理已无话题引用的本地原件；远端文件不删。 */
export const deleteTopic = async (topicId: string): Promise<void> => {
  const tx = (await getDB()).transaction(['topics', 'topicSummaries', 'files'], 'readwrite')
  await Promise.all([
    (async () => {
      try {
        const summaries = tx.objectStore('topicSummaries')
        const summary = await summaries.get(topicId)
        await tx.objectStore('topics').delete(topicId)
        await summaries.delete(topicId)
        const fileIds = summary?.fileIds ?? []
        if (fileIds.length > 0) {
          // 不依赖 fileIds 索引：旧库可能没建该索引，读全部摘要判断原件是否仍被引用
          const remaining = await summaries.getAll()
          const referenced = new Set(remaining.flatMap((entry) => entry.fileIds ?? []))
          for (const id of fileIds) {
            if (!referenced.has(id)) {
              await tx.objectStore('files').delete(id)
            }
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

const putFiles = async (store: 'files' | 'filesStaging', files: StoredFile[]) => {
  if (!files.length) {
    return
  }
  const tx = (await getDB()).transaction(store, 'readwrite')
  await Promise.all([...files.map((file) => tx.store.put(file)), tx.done])
}

export const saveFiles = (files: StoredFile[]): Promise<void> => putFiles('files', files)

export const loadFile = async (id: string): Promise<Blob | undefined> =>
  (await (await getDB()).get('files', id))?.blob

/** 清空导入暂存：开始导入前清除上次中断（如关闭页面）遗留的数据，导入失败后清除本次写入。 */
export const clearStaging = async (): Promise<void> => {
  const tx = (await getDB()).transaction(['topicsStaging', 'filesStaging'], 'readwrite')
  await Promise.all([
    tx.objectStore('topicsStaging').clear(),
    tx.objectStore('filesStaging').clear(),
    tx.done,
  ])
}

export const addStagingTopics = async (topics: Topic[]): Promise<void> => {
  if (!topics.length) {
    return
  }
  const tx = (await getDB()).transaction('topicsStaging', 'readwrite')
  await Promise.all([...topics.map((topic) => tx.store.add(topic)), tx.done])
}

export const saveStagingFiles = (files: StoredFile[]): Promise<void> =>
  putFiles('filesStaging', files)

/** 回填 MIME，保留归档中的 isImage 标识。 */
export const updateStagingFileTypes = async (
  types: ReadonlyMap<string, string>,
  topicIds: ReadonlySet<string>
): Promise<void> => {
  if (topicIds.size === 0) {
    return
  }
  const tx = (await getDB()).transaction('topicsStaging', 'readwrite')
  await Promise.all([
    (async () => {
      try {
        for (const id of topicIds) {
          const topic = await tx.store.get(id)
          if (!topic) {
            continue
          }
          let changed = false
          for (const message of topic.messages) {
            if (message.role !== 'user') {
              continue
            }
            for (const file of message.files) {
              const type = types.get(file.id) ?? ''
              if (file.mimeType !== type) {
                file.mimeType = type
                changed = true
              }
            }
          }
          if (changed) {
            await tx.store.put(topic)
          }
        }
      } catch (error) {
        abortTransaction(tx)
        throw error
      }
    })(),
    tx.done,
  ])
}

/**
 * 导入完成后用暂存替换正式数据：同一事务中替换话题、摘要和原件，并清空暂存。
 * 逐条游标复制，同一时间只读取一条记录；事务失败时整体回滚，正式数据不变。
 */
export const commitStaging = async (): Promise<TopicSummary[]> => {
  const summaries: TopicSummary[] = []
  const tx = (await getDB()).transaction(
    ['topics', 'topicSummaries', 'files', 'topicsStaging', 'filesStaging'],
    'readwrite'
  )
  const move = async (from: 'topicsStaging' | 'filesStaging', to: 'topics' | 'files') => {
    try {
      const target = tx.objectStore(to)
      await target.clear()
      if (to === 'topics') {
        await tx.objectStore('topicSummaries').clear()
      }
      for (
        let cursor = await tx.objectStore(from).openCursor();
        cursor;
        cursor = await cursor.continue()
      ) {
        await target.put(cursor.value)
        if (to === 'topics') {
          const summary = storedSummary(cursor.value as Topic)
          await tx.objectStore('topicSummaries').put(summary)
          summaries.push(toTopicSummary(summary))
        }
      }
      await tx.objectStore(from).clear()
    } catch (error) {
      // 同步抛出的错误不会让事务自动回滚，需显式中止，避免只提交清空和部分移入。
      abortTransaction(tx)
      throw error
    }
  }
  await Promise.all([move('topicsStaging', 'topics'), move('filesStaging', 'files'), tx.done])
  // 直接返回本次提交的列表，调用方无需在替换成功后再发起可能失败的读取。
  return summaries
}

/** 本地存储失败不打断话题，只在控制台留痕 */
export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}

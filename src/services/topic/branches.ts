import type { Message, Topic } from './types.js'

/** 将线性消息列表规范化为单分支，保留消息 ID、内容及时间。 */
export const normalizeTopic = (topic: Topic): Topic =>
  topic.rootMessageId !== undefined
    ? topic
    : {
        ...topic,
        rootMessageId: topic.messages[0]?.id ?? null,
        messages: topic.messages.map((message, index, messages) => ({
          ...message,
          parentId: messages[index - 1]?.id ?? null,
          selectedChildId: messages[index + 1]?.id,
        })),
      }

/** 展示内容与请求上下文共用当前选中的分支路径。 */
export const getVisibleMessages = (topic: Topic): Message[] => {
  if (topic.rootMessageId === undefined) {
    return topic.messages
  }
  const byId = new Map(topic.messages.map((message) => [message.id, message]))
  const path: Message[] = []
  let id = topic.rootMessageId
  while (id) {
    const message = byId.get(id)
    if (!message) {
      break
    }
    path.push(message)
    byId.delete(id)
    id = message.selectedChildId ?? null
  }
  return path
}

export type MessageVersions = { ids: string[]; index: number }

/** 一次遍历收集兄弟版本；版本列表未变化时复用旧对象与索引，避免流式正文更新重绘历史消息。 */
export const buildMessageVersions = (
  topic: Topic,
  previous: ReadonlyMap<string, MessageVersions>
): ReadonlyMap<string, MessageVersions> => {
  const groups = new Map<string | null | undefined, string[]>()
  for (const message of topic.messages) {
    const key = topic.rootMessageId === undefined ? message.id : message.parentId
    const ids = groups.get(key)
    if (ids) {
      ids.push(message.id)
    } else {
      groups.set(key, [message.id])
    }
  }

  const versions = new Map<string, MessageVersions>()
  let unchanged = previous.size === topic.messages.length
  for (const ids of groups.values()) {
    const cachedIds = previous.get(ids[0])?.ids
    const stableIds =
      cachedIds?.length === ids.length && ids.every((id, index) => id === cachedIds[index])
        ? cachedIds
        : ids
    ids.forEach((id, index) => {
      const cached = previous.get(id)
      const version =
        cached?.ids === stableIds && cached.index === index ? cached : { ids: stableIds, index }
      versions.set(id, version)
      if (version !== cached) {
        unchanged = false
      }
    })
  }
  return unchanged ? previous : versions
}

/** 新消息挂在指定父节点下，并选择新分支；原节点与其后续话题保持不变。 */
export const appendBranch = (
  original: Topic,
  parentId: string | null,
  messages: Message[]
): Topic => {
  const topic = normalizeTopic(original)
  const first = messages[0]
  if (!first) {
    return topic
  }
  return {
    ...topic,
    rootMessageId: parentId === null ? first.id : topic.rootMessageId,
    messages: [
      ...topic.messages.map((message) =>
        message.id === parentId ? { ...message, selectedChildId: first.id } : message
      ),
      ...messages.map((message, index) => ({
        ...message,
        parentId: messages[index - 1]?.id ?? parentId,
        selectedChildId: messages[index + 1]?.id,
      })),
    ],
  }
}

/** 仅允许切换当前路径上某一节点的兄弟版本，恢复该版本已选中的后续分支。 */
export const selectVersion = (original: Topic, messageId: string): Topic => {
  const topic = normalizeTopic(original)
  const message = topic.messages.find((item) => item.id === messageId)
  if (!message || !getVisibleMessages(topic).some((item) => item.parentId === message.parentId)) {
    return original
  }
  return {
    ...topic,
    rootMessageId: message.parentId === null ? message.id : topic.rootMessageId,
    messages: topic.messages.map((item) =>
      item.id === message.parentId ? { ...item, selectedChildId: message.id } : item
    ),
  }
}

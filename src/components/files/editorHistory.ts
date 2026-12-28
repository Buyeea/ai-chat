/** Markdown 编辑器的撤销 / 重做历史：记录草稿快照，连续输入在时间窗内合并为一步 */

/** 最多保留的历史步数 */
export const HISTORY_LIMIT = 100
/** 连续输入合并为一步的时间窗（毫秒） */
const TYPING_MERGE_MS = 1000

export type EditorHistory = {
  entries: string[]
  index: number
  lastTime: number
  lastTyping: boolean
}

export const createEditorHistory = (initial: string): EditorHistory => ({
  entries: [initial],
  index: 0,
  lastTime: 0,
  lastTyping: false,
})

/** 记录一次内容变化；typing 为 true 时，时间窗内的连续输入替换为同一历史步 */
export const recordEditorHistory = (
  history: EditorHistory,
  value: string,
  typing: boolean,
  now: number
): void => {
  if (history.entries[history.index] === value) {
    return
  }
  const merge = typing && history.lastTyping && now - history.lastTime < TYPING_MERGE_MS
  history.entries = history.entries.slice(0, history.index + 1)
  if (merge) {
    history.entries[history.index] = value
  } else {
    history.entries.push(value)
    history.index = history.entries.length - 1
    if (history.entries.length > HISTORY_LIMIT) {
      history.entries.shift()
      history.index -= 1
    }
  }
  history.lastTime = now
  history.lastTyping = typing
}

export const canUndoHistory = (history: EditorHistory): boolean => history.index > 0

export const canRedoHistory = (history: EditorHistory): boolean =>
  history.index < history.entries.length - 1

/** 回退一步并返回对应内容；不可撤销时返回 null */
export const undoEditorHistory = (history: EditorHistory): string | null => {
  if (!canUndoHistory(history)) {
    return null
  }
  history.index -= 1
  history.lastTime = 0
  history.lastTyping = false
  return history.entries[history.index] ?? null
}

/** 前进一步并返回对应内容；不可重做时返回 null */
export const redoEditorHistory = (history: EditorHistory): string | null => {
  if (!canRedoHistory(history)) {
    return null
  }
  history.index += 1
  history.lastTime = 0
  history.lastTyping = false
  return history.entries[history.index] ?? null
}

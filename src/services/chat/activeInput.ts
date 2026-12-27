/** 已挂载的对话输入框：记录目标会话（null 表示新对话）与最近交互顺序 */
type ActiveInputEntry = { sessionId: string | null; touchedAt: number }

const inputs = new Map<symbol, ActiveInputEntry>()
let touchCounter = 0

export type ChatInputHandle = {
  /** 标记该输入框为最近交互的输入框（聚焦、点击或挂载时调用） */
  touch: () => void
  /** 卸载时移除注册 */
  unregister: () => void
}

/** 注册对话输入框，供右键「添加到当前活动对话输入框」定位目标草稿 */
export const registerChatInput = (sessionId: string | null): ChatInputHandle => {
  const id = Symbol('chat-input')
  inputs.set(id, { sessionId, touchedAt: ++touchCounter })
  return {
    touch: () => {
      const entry = inputs.get(id)
      if (entry) {
        entry.touchedAt = ++touchCounter
      }
    },
    unregister: () => {
      inputs.delete(id)
    },
  }
}

/**
 * 当前活动对话输入框的目标会话；桌面文件页侧边栏、移动端抽屉里的输入框与主话题页
 * 各自使用独立会话，不能统一取 store.activeId。没有已注册输入框时返回 null。
 */
export const getActiveChatInputSession = (): { sessionId: string | null } | null => {
  let latest: ActiveInputEntry | null = null
  for (const entry of inputs.values()) {
    if (!latest || entry.touchedAt > latest.touchedAt) {
      latest = entry
    }
  }
  return latest ? { sessionId: latest.sessionId } : null
}

import type { MouseEvent as ReactMouseEvent } from 'react'
import { translate } from '../../i18n/index.js'
import { getActiveChatInputSession } from '../../services/chat/activeInput.js'
import { addDraftContext } from '../../services/chat/drafts.js'
import { useChatStore } from '../../services/chat/store.js'
import type { MessageContext } from '../../services/chat/types.js'
import { showToast } from '../base/toastState.js'
import { openContextMenu } from './contextMenuState.js'

/**
 * 在对象上右键时弹出菜单，点击后把该对象整理成上下文标签加入当前对话输入框的草稿。
 * 输入框与文本域保留浏览器原生右键菜单。
 */
export const openAddContextMenu = (
  event: ReactMouseEvent,
  build: () => MessageContext | Promise<MessageContext>
) => {
  const target = event.target
  if (
    target instanceof HTMLElement &&
    target.closest('input, textarea, [contenteditable="true"]')
  ) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  openContextMenu(event.clientX, event.clientY, [
    {
      key: 'add-context',
      label: translate('addToChatContext'),
      onSelect: () => {
        void Promise.resolve()
          .then(build)
          .then((context) => {
            // 优先加入当前可见/最近操作的输入框（文件页侧边栏、移动端抽屉），否则用主话题页当前会话
            const active = getActiveChatInputSession()
            const sessionId = active ? active.sessionId : useChatStore.getState().activeId
            const added = addDraftContext(sessionId, context)
            showToast({ key: added ? 'contextAdded' : 'contextAlreadyAdded' })
          })
          .catch(() => showToast({ key: 'contextAddFailed', type: 'error' }))
      },
    },
  ])
}

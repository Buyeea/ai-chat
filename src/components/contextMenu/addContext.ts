import type { MouseEvent as ReactMouseEvent } from 'react'
import { translate } from '../../i18n/index.js'
import { getActiveChatInputSession } from '../../services/chat/activeInput.js'
import { addDraftContext } from '../../services/chat/drafts.js'
import { useChatStore } from '../../services/chat/store.js'
import type { MessageContext } from '../../services/chat/types.js'
import { createFileLink, matchesFileLink } from '../../services/files/fileLink.js'
import { useLocalFiles } from '../../services/files/localFiles.js'
import { showToast } from '../base/toastState.js'
import { openFileChatDrawer } from '../../app/fileChatDrawer.js'
import { showMobileChat } from '../../app/mobileView.js'
import { getTab, setTab } from '../../app/tabState.js'
import { isMobileViewport } from '../../app/viewport.js'
import { openContextMenu } from './contextMenuState.js'

/**
 * 解析要加入的对话输入框：优先使用已挂载的活动输入框；
 * 移动端选择对象时对话页 / 文件页抽屉往往未打开，按当前页面推断会话，
 * 并返回把输入框显示出来的动作，让添加结果立即可见。
 */
const resolveAddContextTarget = (): { sessionId: string | null; reveal: () => void } => {
  const active = getActiveChatInputSession()
  if (active) {
    return { sessionId: active.sessionId, reveal: () => {} }
  }
  const mobile = isMobileViewport()
  if (getTab() === 'files') {
    const files = useLocalFiles.getState()
    const file = mobile && files.mobileView !== 'preview' ? undefined : files.selected?.name
    const scope = createFileLink(files.locationId, files.path, file)
    const linked = useChatStore
      .getState()
      .sessions.filter((session) => matchesFileLink(session.fileLink, scope))
    return {
      sessionId: linked[0]?.id ?? null,
      reveal: mobile ? openFileChatDrawer : () => {},
    }
  }
  // 对话输入框不在当前页面（移动端会话清单、发现页等）：切到话题页显示输入框
  return {
    sessionId: useChatStore.getState().activeId,
    reveal: () => {
      setTab('home')
      if (mobile) {
        showMobileChat()
      }
    },
  }
}

/** 容器内是否有非折叠选区；有则返回选中的纯文本 */
export const selectedTextWithin = (container: Element | null): string | null => {
  if (!container) {
    return null
  }
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return null
  }
  const range = selection.getRangeAt(0)
  if (!container.contains(range.commonAncestorContainer)) {
    return null
  }
  const text = selection.toString().trim()
  return text || null
}

/**
 * 在对象上右键（移动端长按）时弹出菜单，点击后把该对象整理成上下文标签加入当前对话输入框的草稿。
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
            const { sessionId, reveal } = resolveAddContextTarget()
            const added = addDraftContext(sessionId, context)
            showToast({ key: added ? 'contextAdded' : 'contextAlreadyAdded' })
            reveal()
          })
          .catch(() => showToast({ key: 'contextAddFailed', type: 'error' }))
      },
    },
  ])
}

import type { MouseEvent as ReactMouseEvent } from 'react'
import { translate } from '../../i18n/index.js'
import { getActiveTopicInput } from '../../services/topic/activeInput.js'
import { addDraftContext } from '../../services/topic/drafts.js'
import { useTopicStore } from '../../services/topic/store.js'
import type { MessageContext } from '../../services/topic/types.js'
import { createFileLink, matchesFileLink } from '../../services/files/fileLink.js'
import { useLocalFiles } from '../../services/files/localFiles.js'
import { showToast } from '../base/toastState.js'
import { openFileTopicDrawer } from '../../app/fileTopicDrawer.js'
import { setFilesTopicCollapsed } from '../../services/settings.js'
import { showMobileTopic } from '../../app/mobileView.js'
import { getTab, setTab } from '../../app/tabState.js'
import { isMobileViewport } from '../../app/viewport.js'
import { openContextMenu } from './contextMenuState.js'

/**
 * 解析要加入的话题输入框：优先使用已挂载的活动输入框；
 * 移动端选择对象时话题页 / 文件页抽屉往往未打开，按当前页面推断话题，
 * 并返回把输入框显示出来的动作，让添加结果立即可见。
 */
const resolveAddContextTarget = (): { topicId: string | null; reveal: () => void } => {
  const active = getActiveTopicInput()
  if (active) {
    return { topicId: active.topicId, reveal: () => {} }
  }
  const mobile = isMobileViewport()
  if (getTab() === 'files') {
    const filesState = useLocalFiles.getState()
    const scope = createFileLink(filesState.locationId, filesState.scope)
    const linked = useTopicStore
      .getState()
      .topics.filter((topic) => matchesFileLink(topic.fileLink, scope))
    return {
      topicId: linked[0]?.id ?? null,
      reveal: mobile ? openFileTopicDrawer : () => setFilesTopicCollapsed(false),
    }
  }
  // 话题输入框不在当前页面（移动端话题清单、发现页等）：切到话题页显示输入框
  return {
    topicId: useTopicStore.getState().activeId,
    reveal: () => {
      setTab('home')
      if (mobile) {
        showMobileTopic()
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

/** 把对象整理成引用标签加入当前活动话题输入框，并提示结果、展开对应输入框 */
export const addContextToTopic = (build: () => MessageContext | Promise<MessageContext>) => {
  void Promise.resolve()
    .then(build)
    .then((context) => {
      const { topicId, reveal } = resolveAddContextTarget()
      addDraftContext(topicId, context)
      showToast({ key: 'contextAdded' })
      reveal()
    })
    .catch(() => showToast({ key: 'contextAddFailed', type: 'error' }))
}

/** 右键目标为输入框、文本域或可编辑文档时保留浏览器原生右键菜单 */
export const isEditableContextTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  target.closest('input, textarea, [contenteditable="true"]') !== null

/**
 * 在对象上右键（移动端长按）时弹出菜单，点击后把该对象整理成上下文标签加入当前话题输入框的草稿。
 * 输入框与文本域保留浏览器原生右键菜单。
 */
export const openAddContextMenu = (
  event: ReactMouseEvent,
  build: () => MessageContext | Promise<MessageContext>
) => {
  if (isEditableContextTarget(event.target)) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  openContextMenu(event.clientX, event.clientY, [
    {
      key: 'add-context',
      label: translate('addToTopicContext'),
      onSelect: () => addContextToTopic(build),
    },
  ])
}

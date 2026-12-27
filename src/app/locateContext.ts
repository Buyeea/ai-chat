import { showToast } from '../components/base/toastState.js'
import { selectSession, useChatStore } from '../services/chat/store.js'
import type { MessageContext } from '../services/chat/types.js'
import {
  openFileDirectoryPath,
  selectLocalFile,
  useLocalFiles,
} from '../services/files/localFiles.js'
import { showMobileChat } from './mobileView.js'
import { setTab } from './tabState.js'

const FLASH_DURATION = 1600

/** 高亮闪烁并滚动到目标元素 */
const flash = (element: HTMLElement) => {
  element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' })
  if (typeof element.animate !== 'function') {
    return
  }
  const color =
    getComputedStyle(element).getPropertyValue('--dsw-alias-brand-primary').trim() ||
    'rgba(77, 107, 254, 0.85)'
  element.animate(
    [
      { outline: `2px solid ${color}`, outlineOffset: '2px' },
      { outline: `2px solid ${color}`, outlineOffset: '2px', offset: 0.35 },
      { outline: '2px solid transparent', outlineOffset: '2px' },
    ],
    { duration: FLASH_DURATION, easing: 'ease-out' }
  )
}

/** 等待切换页面或加载会话后目标元素出现 */
const waitForElement = async (selector: string, timeout = 2500): Promise<HTMLElement | null> => {
  const deadline = performance.now() + timeout
  while (performance.now() < deadline) {
    const element = document.querySelector<HTMLElement>(selector)
    if (element) {
      return element
    }
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve())
    })
  }
  return document.querySelector<HTMLElement>(selector)
}

const locateMessage = async (messageId: string): Promise<boolean> => {
  const selector = `[data-message-id="${CSS.escape(messageId)}"]`
  const existing = document.querySelector<HTMLElement>(selector)
  if (existing) {
    flash(existing)
    return true
  }
  // 消息不在当前视图：查找已缓存的会话并切换过去
  const session = Object.values(useChatStore.getState().sessionCache).find((item) =>
    item.messages.some((message) => message.id === messageId)
  )
  if (!session) {
    return false
  }
  setTab('home')
  showMobileChat()
  selectSession(session.id)
  const element = await waitForElement(selector)
  if (!element) {
    return false
  }
  flash(element)
  return true
}

const locateSession = async (sessionId: string): Promise<boolean> => {
  if (!useChatStore.getState().sessions.some((item) => item.id === sessionId)) {
    return false
  }
  setTab('home')
  showMobileChat()
  selectSession(sessionId)
  const element = await waitForElement(`[data-session-id="${CSS.escape(sessionId)}"]`, 1200)
  if (element) {
    flash(element)
  }
  return true
}

const parseFileContextPath = (
  context: MessageContext
): { path: string[]; name: string; kind: 'file' | 'directory' } | null => {
  const { id } = context
  let fullPath: string | null = null
  let kind: 'file' | 'directory' = 'file'
  if (id.startsWith('file:')) {
    fullPath = id.slice('file:'.length)
  } else if (id.startsWith('folder:')) {
    fullPath = id.slice('folder:'.length)
    kind = 'directory'
  } else if (id.startsWith('file-selection:')) {
    const raw = id.slice('file-selection:'.length)
    const separator = raw.lastIndexOf(':')
    fullPath = separator === -1 ? raw : raw.slice(0, separator)
  }
  if (!fullPath) {
    return null
  }
  const parts = fullPath.split('/').filter(Boolean)
  const name = parts.pop()
  if (!name) {
    return null
  }
  return { path: parts, name, kind }
}

const locateFile = async (context: MessageContext): Promise<boolean> => {
  const parsed = parseFileContextPath(context)
  if (!parsed) {
    return false
  }
  setTab('files')
  const opened = await openFileDirectoryPath(parsed.path)
  if (!opened) {
    return false
  }
  const element = await waitForElement(`[data-entry-name="${CSS.escape(parsed.name)}"]`, 1500)
  if (!element) {
    return false
  }
  flash(element)
  if (parsed.kind === 'file') {
    const entry = useLocalFiles
      .getState()
      .entries.find((item) => item.kind === 'file' && item.name === parsed.name)
    if (entry) {
      selectLocalFile(entry)
      const preview = await waitForElement('[data-preview-name]', 1200)
      if (preview) {
        flash(preview)
      }
    }
  }
  return true
}

/** 点击输入框中的对象标签：切换到对应页面并高亮定位到该对象 */
export const locateContext = async (context: MessageContext): Promise<void> => {
  let found = false
  try {
    if (context.id.startsWith('message:')) {
      found = await locateMessage(context.id.slice('message:'.length))
    } else if (context.id.startsWith('session:')) {
      found = await locateSession(context.id.slice('session:'.length))
    } else if (context.kind === 'discover') {
      setTab('discover')
      const page = await waitForElement('[data-discover-page]', 1200)
      if (page) {
        flash(page)
      }
      found = page !== null
    } else {
      found = await locateFile(context)
    }
  } catch {
    found = false
  }
  if (!found) {
    showToast({ key: 'contextLocateFailed', type: 'error' })
  }
}

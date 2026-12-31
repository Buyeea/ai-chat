import { showToast } from '../components/base/toastState.js'
import { selectTopic, useTopicStore } from '../services/topic/store.js'
import type { MessageContext } from '../services/topic/types.js'
import {
  openFileDirectoryPath,
  selectLocalFile,
  useLocalFiles,
} from '../services/files/localFiles.js'
import { showMobileTopic } from './mobileView.js'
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

/** 等待切换页面或加载话题后目标元素出现 */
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

/** 找到消息气泡元素；消息不在当前视图时切换到所属缓存话题 */
const resolveMessageElement = async (messageId: string): Promise<HTMLElement | null> => {
  const selector = `[data-message-id="${CSS.escape(messageId)}"]`
  const existing = document.querySelector<HTMLElement>(selector)
  if (existing) {
    return existing
  }
  // 消息不在当前视图：查找已缓存的话题并切换过去
  const topic = Object.values(useTopicStore.getState().topicCache).find((item) =>
    item.messages.some((message) => message.id === messageId)
  )
  if (!topic) {
    return null
  }
  setTab('home')
  showMobileTopic()
  selectTopic(topic.id)
  return waitForElement(selector)
}

const locateMessage = async (messageId: string): Promise<boolean> => {
  const element = await resolveMessageElement(messageId)
  if (!element) {
    return false
  }
  flash(element)
  return true
}

const locateTopic = async (topicId: string): Promise<boolean> => {
  if (!useTopicStore.getState().topics.some((item) => item.id === topicId)) {
    return false
  }
  setTab('home')
  showMobileTopic()
  selectTopic(topicId)
  const element = await waitForElement(`[data-topic-id="${CSS.escape(topicId)}"]`, 1200)
  if (element) {
    flash(element)
  }
  return true
}

const parseFileContextPath = (
  context: MessageContext
): { path: string[]; name: string; kind: 'file' | 'directory' } | null => {
  const id = context.sourceId ?? context.id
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

type CharPosition = { node: Text; offset: number }

const normalizeSnippet = (text: string) => text.replace(/\s+/g, ' ').trim()

/** 提取预览正文文本节点并归一化（连续空白合并为单个空格），同时记录每个字符的来源位置 */
const normalizeTextNodes = (nodes: Text[]): { text: string; map: CharPosition[] } => {
  let text = ''
  const map: CharPosition[] = []
  let pendingSpace: CharPosition | null = null
  for (const node of nodes) {
    const value = node.nodeValue ?? ''
    for (let index = 0; index < value.length; index++) {
      const char = value[index]
      if (/\s/.test(char)) {
        if (text.length > 0 && !pendingSpace) {
          pendingSpace = { node, offset: index }
        }
        continue
      }
      if (pendingSpace) {
        map.push(pendingSpace)
        text += ' '
        pendingSpace = null
      }
      map.push({ node, offset: index })
      text += char
    }
  }
  return { text, map }
}

/** 在预览正文中查找选中文本对应的 DOM 范围 */
const findRange = (container: HTMLElement, snippet: string): Range | null => {
  const target = normalizeSnippet(snippet)
  if (!target) {
    return null
  }
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim()) {
      nodes.push(node as Text)
    }
  }
  const { text, map } = normalizeTextNodes(nodes)
  const index = text.indexOf(target)
  if (index === -1) {
    return null
  }
  const start = map[index]
  const end = map[index + target.length - 1]
  if (!start || !end) {
    return null
  }
  const range = document.createRange()
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset + 1)
  return range
}

const startElementOf = (range: Range): HTMLElement | null =>
  range.startContainer.nodeType === Node.ELEMENT_NODE
    ? (range.startContainer as HTMLElement)
    : range.startContainer.parentElement

/** 把范围起始位置滚动到最近可滚动容器的上部可见区域 */
const scrollRangeIntoView = (range: Range) => {
  const rect = range.getBoundingClientRect()
  let parent = startElementOf(range)
  while (parent) {
    const style = getComputedStyle(parent)
    if (/(auto|scroll)/.test(style.overflowY) && parent.scrollHeight > parent.clientHeight) {
      const containerRect = parent.getBoundingClientRect()
      parent.scrollTo({
        top: parent.scrollTop + rect.top - containerRect.top - parent.clientHeight / 3,
      })
      return
    }
    parent = parent.parentElement
  }
  window.scrollTo({ top: window.scrollY + rect.top - window.innerHeight / 3 })
}

/** 用浮层标出 Range 覆盖的文本区域并淡出，不改动预览 DOM */
const highlightRange = (range: Range) => {
  const rects = Array.from(range.getClientRects()).filter(
    (rect) => rect.width > 0 && rect.height > 0
  )
  if (rects.length === 0) {
    return
  }
  const color =
    getComputedStyle(document.body).getPropertyValue('--dsw-alias-brand-primary').trim() ||
    'rgba(77, 107, 254, 0.85)'
  const layer = document.createElement('div')
  layer.style.cssText = 'position:fixed;inset:0;z-index:1200;pointer-events:none;'
  for (const rect of rects) {
    const mark = document.createElement('div')
    mark.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top}px;width:${rect.width}px;height:${rect.height}px;border-radius:3px;background-color:${color};opacity:0.28;`
    layer.appendChild(mark)
  }
  document.body.appendChild(layer)
  const remove = () => layer.remove()
  if (typeof layer.animate === 'function') {
    const animation = layer.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], {
      duration: 2200,
      easing: 'ease-out',
    })
    animation.onfinish = remove
  } else {
    window.setTimeout(remove, 2200)
  }
}

/** 在容器内按选中文本定位并高亮；容器异步加载期间重试 */
const locateSelectionIn = async (
  findContainer: () => HTMLElement | null,
  snippet: string
): Promise<boolean> => {
  const firstLine =
    snippet
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? snippet
  const candidates = [snippet, firstLine, snippet.slice(0, 60)]
    .map(normalizeSnippet)
    .filter((text, index, list) => text !== '' && list.indexOf(text) === index)
  const deadline = performance.now() + 3000
  while (performance.now() < deadline) {
    const container = findContainer()
    if (container) {
      for (const candidate of candidates) {
        const range = findRange(container, candidate)
        if (range) {
          scrollRangeIntoView(range)
          await new Promise<void>((resolve) => {
            requestAnimationFrame(() => resolve())
          })
          highlightRange(range)
          return true
        }
      }
    }
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve())
    })
  }
  return false
}

/** 取出选中片段的原文；旧数据没有 quote 字段时从内容中兜底解析 */
const selectionSnippet = (context: MessageContext): string => {
  if (context.quote?.trim()) {
    return context.quote
  }
  const separator = context.content.indexOf('\n\n')
  return separator === -1 ? '' : context.content.slice(separator + 2)
}

/** 消息中选中片段：定位到所属消息并只高亮选中的那部分内容 */
const locateMessageSelection = async (
  messageId: string,
  context: MessageContext
): Promise<boolean> => {
  const element = await resolveMessageElement(messageId)
  if (!element) {
    return false
  }
  const snippet = selectionSnippet(context)
  if (snippet && (await locateSelectionIn(() => element, snippet))) {
    return true
  }
  flash(element)
  return true
}

const locateFile = async (context: MessageContext): Promise<boolean> => {
  const parsed = parseFileContextPath(context)
  if (!parsed) {
    return false
  }
  const isSelection = (context.sourceId ?? context.id).startsWith('file-selection:')
  setTab('files')
  const opened = await openFileDirectoryPath(parsed.path)
  if (!opened) {
    return false
  }
  const element = await waitForElement(`[data-entry-name="${CSS.escape(parsed.name)}"]`, 1500)
  if (!element) {
    return false
  }
  if (parsed.kind === 'file') {
    const entry = useLocalFiles
      .getState()
      .entries.find((item) => item.kind === 'file' && item.name === parsed.name)
    if (entry) {
      selectLocalFile(entry)
      if (isSelection) {
        // 选中片段：打开预览后只高亮选中的那部分内容
        const snippet = selectionSnippet(context)
        if (
          snippet &&
          (await locateSelectionIn(
            () => document.querySelector<HTMLElement>('[data-preview-body]'),
            snippet
          ))
        ) {
          return true
        }
        const preview = await waitForElement('[data-preview-name]', 1200)
        if (preview) {
          flash(preview)
        }
        return true
      }
      const preview = await waitForElement('[data-preview-name]', 1200)
      if (preview) {
        flash(preview)
      }
    }
    if (!isSelection) {
      flash(element)
    }
    return true
  }
  flash(element)
  return true
}

/** 点击输入框中的对象标签：切换到对应页面并高亮定位到该对象 */
export const locateContext = async (context: MessageContext): Promise<void> => {
  let found = false
  const sourceId = context.sourceId ?? context.id
  try {
    if (sourceId.startsWith('message-selection:')) {
      const raw = sourceId.slice('message-selection:'.length)
      const separator = raw.lastIndexOf(':')
      const messageId = separator === -1 ? raw : raw.slice(0, separator)
      found = await locateMessageSelection(messageId, context)
    } else if (sourceId.startsWith('message:')) {
      found = await locateMessage(sourceId.slice('message:'.length))
    } else if (sourceId.startsWith('topic:')) {
      found = await locateTopic(sourceId.slice('topic:'.length))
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

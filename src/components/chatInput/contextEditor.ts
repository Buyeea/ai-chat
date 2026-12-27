import { contextMarker, splitContextText } from '../../services/chat/contextMarkers.js'
import type { MessageContext } from '../../services/chat/types.js'
import styles from './ChatInput.module.css'

const CLOSE_ICON =
  '<path d="M10.6074 4.40278L8.00975 6.99973L10.6074 9.59739L9.59736 10.6074L6.9997 8.00978L4.40274 10.6074L3.3927 9.59739L5.98966 6.99973L3.3927 4.40278L4.40274 3.39273L6.9997 5.98969L9.59736 3.39273L10.6074 4.40278Z" fill="currentColor"/>'

const KIND_ICONS: Record<MessageContext['kind'], string> = {
  folder:
    '<path d="M2.9 6.3c0-.8.65-1.45 1.45-1.45h3.05l1.75 2h6.5c.8 0 1.45.65 1.45 1.45v6.05c0 .8-.65 1.45-1.45 1.45H4.35c-.8 0-1.45-.65-1.45-1.45V6.3Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  file: '<rect x="2.75" y="4.75" width="14.5" height="10.5" rx="2.5" stroke="currentColor" stroke-width="1.6"/>',
  discover:
    '<circle cx="10" cy="10" r="7.1" stroke="currentColor" stroke-width="1.4"/><path d="m12.9 7.1-1.55 4.25L7.1 12.9l1.55-4.25L12.9 7.1Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  message:
    '<path d="M6.6 6.2V5a2.6 2.6 0 0 1 2.6-2.6h5.4A2.6 2.6 0 0 1 17.2 5v4.8a2.6 2.6 0 0 1-2.6 2.6h-1.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.4 6.2h5.2a2.6 2.6 0 0 1 2.6 2.6v4.4a2.6 2.6 0 0 1-2.6 2.6H8.8L5.4 18v-2.2a2.6 2.6 0 0 1-2.6-2.6V8.8a2.6 2.6 0 0 1 2.6-2.6Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  session:
    '<path d="M6.6 6.2V5a2.6 2.6 0 0 1 2.6-2.6h5.4A2.6 2.6 0 0 1 17.2 5v4.8a2.6 2.6 0 0 1-2.6 2.6h-1.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M5.4 6.2h5.2a2.6 2.6 0 0 1 2.6 2.6v4.4a2.6 2.6 0 0 1-2.6 2.6H8.8L5.4 18v-2.2a2.6 2.6 0 0 1-2.6-2.6V8.8a2.6 2.6 0 0 1 2.6-2.6Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
}

const createIcon = (kind: MessageContext['kind']) => {
  const icon = document.createElement('span')
  icon.className = styles.chipIcon
  icon.setAttribute('aria-hidden', 'true')
  icon.innerHTML = `<svg width="14" height="14" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">${KIND_ICONS[kind]}</svg>`
  return icon
}

/** 内联上下文标签：左侧移除按钮 + 图标 + 名称，整块不可编辑，作为文本流中的原子节点 */
const createChip = (context: MessageContext, removeLabel: string) => {
  const chip = document.createElement('span')
  chip.className = styles.chip
  chip.contentEditable = 'false'
  chip.dataset.contextId = context.id
  chip.title = context.detail || context.title

  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = styles.chipRemove
  remove.dataset.contextRemove = 'true'
  remove.tabIndex = -1
  remove.setAttribute('aria-label', removeLabel)
  remove.innerHTML = `<svg width="8" height="8" viewBox="0 0 14 14" fill="none" xmlns="http://www.w3.org/2000/svg">${CLOSE_ICON}</svg>`

  const title = document.createElement('span')
  title.className = styles.chipTitle
  title.textContent = context.title

  chip.append(remove, createIcon(context.kind), title)
  return chip
}

/** 单个节点在标记文本中的长度与内容 */
const serializeNode = (node: Node): string => {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.nodeValue ?? ''
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return ''
  }
  const element = node as HTMLElement
  const contextId = element.dataset.contextId
  if (contextId !== undefined) {
    return contextMarker(contextId)
  }
  if (element.tagName === 'BR') {
    return '\n'
  }
  const inner = Array.from(element.childNodes).map(serializeNode).join('')
  if (element.tagName === 'DIV' || element.tagName === 'P') {
    return `\n${inner}`
  }
  return inner
}

/** 把编辑区 DOM 还原为带标记的文本，供草稿与发送流程使用 */
export const serializeEditor = (editor: HTMLElement): string =>
  Array.from(editor.childNodes)
    .map(serializeNode)
    .join('')
    .replace(/\u00a0/g, ' ')
    .replace(/^\n+/, '')

/** 用标记文本重建编辑区 DOM，标记渲染为内联标签 */
export const renderEditor = (
  editor: HTMLElement,
  text: string,
  contexts: MessageContext[],
  removeLabel: string
) => {
  const byId = new Map(contexts.map((item) => [item.id, item]))
  const nodes: Node[] = []
  for (const part of splitContextText(text)) {
    if (part.contextId !== null) {
      const context = byId.get(part.contextId)
      if (context) {
        nodes.push(createChip(context, removeLabel))
      } else {
        nodes.push(document.createTextNode(contextMarker(part.contextId)))
      }
      continue
    }
    if (part.text) {
      nodes.push(document.createTextNode(part.text))
    }
  }
  editor.replaceChildren(...nodes)
}

/** 光标在标记文本中的偏移量（包含上下文标记的长度），不在编辑区时返回 null */
export const getCaretOffset = (editor: HTMLElement): number | null => {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) {
    return null
  }
  const range = selection.getRangeAt(0)
  if (!editor.contains(range.endContainer)) {
    return null
  }
  let offset = 0
  let found = false
  const walk = (parent: Node, target: Node, targetOffset: number) => {
    for (const child of Array.from(parent.childNodes)) {
      if (found) {
        return
      }
      if (child === target) {
        if (child.nodeType === Node.TEXT_NODE) {
          offset += targetOffset
        } else {
          const limit = Math.min(targetOffset, child.childNodes.length)
          for (let index = 0; index < limit; index++) {
            offset += serializeNode(child.childNodes[index]).length
          }
        }
        found = true
        return
      }
      if (child.nodeType === Node.ELEMENT_NODE && child.contains(target)) {
        walk(child, target, targetOffset)
        return
      }
      offset += serializeNode(child).length
    }
  }
  walk(editor, range.endContainer, range.endOffset)
  return offset
}

/** 把光标放到标记文本的指定偏移处（落在标签上时放到标签之后） */
export const setCaretOffset = (editor: HTMLElement, offset: number) => {
  const selection = window.getSelection()
  if (!selection) {
    return
  }
  const range = document.createRange()
  let remaining = Math.max(0, offset)
  let placed = false
  const walk = (parent: Node) => {
    for (const child of Array.from(parent.childNodes)) {
      if (placed) {
        return
      }
      if (child.nodeType === Node.TEXT_NODE) {
        const text = child.nodeValue ?? ''
        if (remaining <= text.length) {
          range.setStart(child, remaining)
          range.collapse(true)
          placed = true
          return
        }
        remaining -= text.length
        continue
      }
      if (child.nodeType !== Node.ELEMENT_NODE) {
        continue
      }
      const element = child as HTMLElement
      const contextId = element.dataset.contextId
      if (contextId !== undefined) {
        const length = contextMarker(contextId).length
        if (remaining <= length) {
          if (remaining === 0) {
            range.setStartBefore(child)
          } else {
            range.setStartAfter(child)
          }
          range.collapse(true)
          placed = true
          return
        }
        remaining -= length
        continue
      }
      if (element.tagName === 'BR') {
        if (remaining <= 1) {
          range.setStartAfter(child)
          range.collapse(true)
          placed = true
          return
        }
        remaining -= 1
        continue
      }
      walk(child)
    }
  }
  walk(editor)
  if (!placed) {
    range.selectNodeContents(editor)
    range.collapse(false)
  }
  selection.removeAllRanges()
  selection.addRange(range)
}

/** 在光标处插入纯文本（换行、粘贴等），调用方随后从 DOM 同步草稿 */
export const insertEditorText = (editor: HTMLElement, text: string) => {
  const selection = window.getSelection()
  if (
    !selection ||
    selection.rangeCount === 0 ||
    !editor.contains(selection.getRangeAt(0).startContainer)
  ) {
    setCaretOffset(editor, serializeEditor(editor).length)
  }
  const active = window.getSelection()
  if (!active || active.rangeCount === 0) {
    return
  }
  const range = active.getRangeAt(0)
  range.deleteContents()
  const node = document.createTextNode(text)
  range.insertNode(node)
  range.setStartAfter(node)
  range.collapse(true)
  active.removeAllRanges()
  active.addRange(range)
}

/**
 * 在可编辑的 Markdown 预览 DOM 上执行格式命令：
 * 预览根节点是 contentEditable 容器，内部为渲染后的 HTML 结构；
 * 命令直接修改 DOM，之后由 domToMarkdown 还原成 Markdown 草稿。
 */

import { getExtension } from '../../services/attachments.js'
import { markdownAssetSyntax } from '../../services/files/relativePath.js'
import { translate } from '../../i18n/index.js'
import { fileIconMarkup } from './FileIcon.js'

export type MarkdownFormatCommand =
  | 'heading1'
  | 'heading2'
  | 'heading3'
  | 'bold'
  | 'italic'
  | 'inlineCode'
  | 'codeBlock'
  | 'quote'
  | 'bulletList'
  | 'orderedList'
  | 'todo'
  | 'table'
  | 'divider'

type FormatOptions = {
  /** 插入表格时的列标题前缀 */
  tableColumnLabel?: string
  /** 插入待办时的默认待办文字 */
  todoText?: string
}

/** 可作为块格式目标的标签 */
const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE'])

/** 拆开引用时按块处理的标签 */
const QUOTE_BLOCK_TAGS = new Set([
  'P',
  'DIV',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
  'PRE',
  'UL',
  'OL',
  'TABLE',
  'HR',
])

const getElement = (node: Node): Element | null =>
  node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement

/** 找到选区所在的可做块格式的目标，表格单元格、列表项与岛节点不参与 */
const findFocusBlock = (root: HTMLElement, node: Node): HTMLElement | null => {
  let current = getElement(node)
  while (current && current !== root) {
    const tag = current.tagName
    if (
      tag === 'TD' ||
      tag === 'TH' ||
      tag === 'TABLE' ||
      tag === 'TR' ||
      tag === 'THEAD' ||
      tag === 'TBODY' ||
      tag === 'LI'
    ) {
      return null
    }
    if (current.hasAttribute('data-md-island') || current.classList.contains('ds-markdown')) {
      return null
    }
    if (BLOCK_TAGS.has(tag)) {
      return current as HTMLElement
    }
    current = current.parentElement
  }
  return null
}

/** 取编辑器中渲染 Markdown 的内容容器；空文档时手动创建一个，保证副本样式生效 */
const resolveContentRoot = (root: HTMLElement): HTMLElement => {
  const existing = root.querySelector(':scope > .ds-markdown')
  if (existing instanceof HTMLElement) {
    return existing
  }
  const created = document.createElement('div')
  created.className = 'ds-markdown'
  root.appendChild(created)
  return created
}

/** 选区的顶层块直接子节点（用于在块后插入表格、分隔线） */
const findTopLevelChild = (root: HTMLElement, node: Node): Element | null => {
  if (node === root || !root.contains(node)) {
    return null
  }
  let current: Node | null = node
  while (current && current.parentNode && current.parentNode !== root) {
    current = current.parentNode
  }
  if (!current || current.parentNode !== root) {
    return null
  }
  return current.nodeType === Node.ELEMENT_NODE ? (current as Element) : null
}

/** 取当前选区；选区不在编辑器内时恢复之前记住的选区，再把焦点放回编辑器 */
const resolveRange = (root: HTMLElement, savedRange?: Range | null): Range | null => {
  const selection = window.getSelection()
  if (!selection) {
    return null
  }
  let range: Range | null = null
  if (selection.rangeCount > 0) {
    const current = selection.getRangeAt(0)
    if (root.contains(current.commonAncestorContainer)) {
      range = current
    }
  }
  if (!range && savedRange && root.contains(savedRange.commonAncestorContainer)) {
    range = savedRange
  }
  if (!range) {
    range = document.createRange()
    range.selectNodeContents(root)
    range.collapse(false)
  }
  root.focus({ preventScroll: true })
  selection.removeAllRanges()
  selection.addRange(range)
  return range
}

const exec = (command: string, value?: string): boolean => {
  try {
    return value === undefined
      ? document.execCommand(command, false)
      : document.execCommand(command, false, value)
  } catch {
    return false
  }
}

const formatBlock = (tag: string): boolean => exec('formatBlock', tag)

const placeCaret = (node: Node, root: HTMLElement, atEnd = true) => {
  root.focus({ preventScroll: true })
  const selection = window.getSelection()
  if (!selection) {
    return
  }
  const range = document.createRange()
  range.selectNodeContents(node)
  range.collapse(!atEnd)
  selection.removeAllRanges()
  selection.addRange(range)
}

const placeCaretAtEnd = (node: Node, root: HTMLElement) => placeCaret(node, root, true)

/** 规范段落与块元素的类名，避免 formatBlock 替换标签后样式错位 */
const normalizeBlockClasses = (root: HTMLElement) => {
  root.querySelectorAll('p').forEach((paragraph) => {
    if (!paragraph.closest('[data-md-island]')) {
      paragraph.classList.add('ds-markdown-paragraph')
    }
  })
  root
    .querySelectorAll('h1, h2, h3, h4, h5, h6, blockquote, pre')
    .forEach((block) => block.classList.remove('ds-markdown-paragraph'))
}

const replaceBlockTag = (block: HTMLElement, tag: string, className?: string): HTMLElement => {
  const replacement = document.createElement(tag)
  if (className) {
    replacement.className = className
  }
  while (block.firstChild) {
    replacement.appendChild(block.firstChild)
  }
  block.replaceWith(replacement)
  return replacement
}

const toggleHeading = (root: HTMLElement, block: HTMLElement, level: 1 | 2 | 3): boolean => {
  const targetTag = `h${level}`
  const nextTag = block.tagName.toLowerCase() === targetTag ? 'p' : targetTag
  if (formatBlock(nextTag)) {
    normalizeBlockClasses(root)
    return true
  }
  const replacement = replaceBlockTag(
    block,
    nextTag,
    nextTag === 'p' ? 'ds-markdown-paragraph' : undefined
  )
  placeCaretAtEnd(replacement, root)
  return true
}

const unwrapBlockquote = (root: HTMLElement, quote: Element): boolean => {
  const parent = quote.parentNode
  if (!parent) {
    return false
  }
  const fragment = document.createDocumentFragment()
  let inlineNodes: Node[] = []
  const flushInline = () => {
    if (inlineNodes.length === 0) {
      return
    }
    const paragraph = document.createElement('p')
    paragraph.className = 'ds-markdown-paragraph'
    inlineNodes.forEach((node) => paragraph.appendChild(node))
    fragment.appendChild(paragraph)
    inlineNodes = []
  }
  Array.from(quote.childNodes).forEach((child) => {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const element = child as Element
      if (QUOTE_BLOCK_TAGS.has(element.tagName) || element.hasAttribute('data-md-island')) {
        flushInline()
        fragment.appendChild(child)
        return
      }
    }
    inlineNodes.push(child)
  })
  flushInline()
  const last = fragment.lastChild
  quote.replaceWith(fragment)
  if (last) {
    placeCaretAtEnd(last, root)
  }
  return true
}

const toggleQuote = (root: HTMLElement, block: HTMLElement): boolean => {
  const quote = block.closest('blockquote')
  if (quote && root.contains(quote) && !quote.hasAttribute('data-md-island')) {
    return unwrapBlockquote(root, quote)
  }
  if (formatBlock('blockquote')) {
    normalizeBlockClasses(root)
    return true
  }
  const wrapper = document.createElement('blockquote')
  block.replaceWith(wrapper)
  wrapper.appendChild(block)
  placeCaretAtEnd(block, root)
  return true
}

const toggleCodeBlock = (root: HTMLElement, block: HTMLElement): boolean => {
  if (block.tagName === 'PRE') {
    if (formatBlock('p')) {
      normalizeBlockClasses(root)
      return true
    }
    const paragraph = replaceBlockTag(block, 'p', 'ds-markdown-paragraph')
    placeCaretAtEnd(paragraph, root)
    return true
  }
  if (formatBlock('pre')) {
    normalizeBlockClasses(root)
    return true
  }
  const pre = replaceBlockTag(block, 'pre')
  placeCaretAtEnd(pre, root)
  return true
}

const toggleInlineCode = (root: HTMLElement, range: Range): boolean => {
  if (range.collapsed) {
    return false
  }
  const common = range.commonAncestorContainer
  const code = getElement(common)?.closest('code')
  if (code && root.contains(code) && !code.closest('[data-md-island]')) {
    const parent = code.parentNode
    if (!parent) {
      return false
    }
    const first = code.firstChild
    const last = code.lastChild
    while (code.firstChild) {
      parent.insertBefore(code.firstChild, code)
    }
    code.remove()
    const selection = window.getSelection()
    if (selection && first && last) {
      const unwrapped = document.createRange()
      unwrapped.setStartBefore(first)
      unwrapped.setEndAfter(last)
      selection.removeAllRanges()
      selection.addRange(unwrapped)
    }
    return true
  }
  try {
    const wrapper = document.createElement('code')
    wrapper.appendChild(range.extractContents())
    range.insertNode(wrapper)
    const selection = window.getSelection()
    if (selection) {
      const wrapped = document.createRange()
      wrapped.selectNodeContents(wrapper)
      selection.removeAllRanges()
      selection.addRange(wrapped)
    }
    return true
  } catch {
    return false
  }
}

const insertBlocksAfterSelection = (root: HTMLElement, range: Range, blocks: HTMLElement[]) => {
  const contentRoot = resolveContentRoot(root)
  const anchor = findTopLevelChild(contentRoot, range.startContainer)
  const reference = anchor ? anchor.nextSibling : null
  blocks.forEach((block) => contentRoot.insertBefore(block, reference))
}

const createTableBlock = (columnLabel: string): HTMLElement => {
  const wrapper = document.createElement('div')
  wrapper.className = 'markdown-table-wrapper'
  const table = document.createElement('table')
  const thead = document.createElement('thead')
  const headRow = document.createElement('tr')
  for (let index = 1; index <= 2; index += 1) {
    const cell = document.createElement('th')
    cell.textContent = `${columnLabel} ${index}`
    headRow.appendChild(cell)
  }
  thead.appendChild(headRow)
  table.appendChild(thead)
  const tbody = document.createElement('tbody')
  for (let rowIndex = 0; rowIndex < 2; rowIndex += 1) {
    const row = document.createElement('tr')
    for (let cellIndex = 0; cellIndex < 2; cellIndex += 1) {
      const cell = document.createElement('td')
      cell.appendChild(document.createElement('br'))
      row.appendChild(cell)
    }
    tbody.appendChild(row)
  }
  table.appendChild(tbody)
  wrapper.appendChild(table)
  return wrapper
}

const insertTable = (root: HTMLElement, range: Range, columnLabel: string): boolean => {
  const wrapper = createTableBlock(columnLabel)
  insertBlocksAfterSelection(root, range, [wrapper])
  const firstCell = wrapper.querySelector('th')
  if (firstCell) {
    root.focus({ preventScroll: true })
    const selection = window.getSelection()
    if (selection) {
      const cellRange = document.createRange()
      cellRange.selectNodeContents(firstCell)
      selection.removeAllRanges()
      selection.addRange(cellRange)
    }
  }
  return true
}

const insertDivider = (root: HTMLElement, range: Range): boolean => {
  const divider = document.createElement('hr')
  const paragraph = document.createElement('p')
  paragraph.className = 'ds-markdown-paragraph'
  paragraph.appendChild(document.createElement('br'))
  insertBlocksAfterSelection(root, range, [divider, paragraph])
  placeCaret(paragraph, root, false)
  return true
}

const insertTodo = (root: HTMLElement, range: Range, rawText: string): boolean => {
  const list = document.createElement('ul')
  const item = document.createElement('li')
  item.className = 'ds-markdown-task-list-item'
  const checkbox = document.createElement('span')
  checkbox.className = 'ds-markdown-task-checkbox'
  checkbox.setAttribute('contenteditable', 'false')
  checkbox.textContent = '□  '
  const paragraph = document.createElement('p')
  paragraph.className = 'ds-markdown-paragraph'
  const text = document.createTextNode(rawText.trim() || 'To-do')
  paragraph.appendChild(text)
  item.append(checkbox, paragraph)
  list.appendChild(item)
  insertBlocksAfterSelection(root, range, [list])
  root.focus({ preventScroll: true })
  const selection = window.getSelection()
  if (selection) {
    // 选中默认待办文字，直接输入即可替换
    const selected = document.createRange()
    selected.selectNodeContents(text)
    selection.removeAllRanges()
    selection.addRange(selected)
  }
  return true
}

/** 在编辑器选区上执行格式命令，返回是否改动了 DOM */
export const applyMarkdownFormat = (
  root: HTMLElement,
  command: MarkdownFormatCommand,
  savedRange?: Range | null,
  options?: FormatOptions
): boolean => {
  const range = resolveRange(root, savedRange)
  if (!range) {
    return false
  }
  if (command === 'bold' || command === 'italic') {
    exec('styleWithCSS', 'false')
    return exec(command)
  }
  if (command === 'bulletList') {
    return exec('insertUnorderedList')
  }
  if (command === 'orderedList') {
    return exec('insertOrderedList')
  }
  if (command === 'inlineCode') {
    return toggleInlineCode(root, range)
  }
  if (command === 'table') {
    return insertTable(root, range, options?.tableColumnLabel?.trim() || 'Column')
  }
  if (command === 'divider') {
    return insertDivider(root, range)
  }
  if (command === 'todo') {
    return insertTodo(root, range, options?.todoText ?? '')
  }
  const block = findFocusBlock(root, range.startContainer)
  if (!block) {
    return false
  }
  switch (command) {
    case 'heading1':
      return toggleHeading(root, block, 1)
    case 'heading2':
      return toggleHeading(root, block, 2)
    case 'heading3':
      return toggleHeading(root, block, 3)
    case 'codeBlock':
      return toggleCodeBlock(root, block)
    case 'quote':
      return toggleQuote(root, block)
    default:
      return false
  }
}

/** 把链接插入到当前选区：有选中文字时把文字变成链接，否则插入以地址为文字的链接 */
export const insertMarkdownLink = (
  root: HTMLElement,
  rawUrl: string,
  savedRange?: Range | null
): boolean => {
  const url = rawUrl.trim()
  if (!url) {
    return false
  }
  const range = resolveRange(root, savedRange)
  if (!range) {
    return false
  }
  const link = document.createElement('a')
  link.setAttribute('href', url)
  if (range.collapsed) {
    link.textContent = url
    range.insertNode(link)
  } else {
    try {
      link.appendChild(range.extractContents())
    } catch {
      link.textContent = range.toString() || url
    }
    range.insertNode(link)
  }
  const selection = window.getSelection()
  if (selection) {
    const after = document.createRange()
    after.setStartAfter(link)
    after.collapse(true)
    selection.removeAllRanges()
    selection.addRange(after)
  }
  return true
}

/** 可直接行内插入资源岛的块级容器 */
const INLINE_BLOCK_TAGS = new Set([
  'P',
  'LI',
  'TD',
  'TH',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
])

/** 找到选区所在的可直接插入行内节点的容器；代码块内或岛内返回 null */
const findInlineContainer = (contentRoot: HTMLElement, node: Node): Element | null => {
  let current = getElement(node)
  while (current && current !== contentRoot) {
    if (current.hasAttribute('data-md-island') || current.tagName === 'PRE') {
      return null
    }
    if (INLINE_BLOCK_TAGS.has(current.tagName)) {
      return current
    }
    if (current.tagName === 'DIV' && current.classList.contains('ds-markdown-paragraph')) {
      return current
    }
    current = current.parentElement
  }
  return null
}

const placeCaretAfter = (node: Node, root: HTMLElement) => {
  root.focus({ preventScroll: true })
  const selection = window.getSelection()
  if (!selection) {
    return
  }
  const range = document.createRange()
  range.setStartAfter(node)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
}

/** 在当前选区处插入不可拆分的行内岛节点，并把光标放到节点之后 */
const insertInlineIsland = (
  root: HTMLElement,
  island: HTMLElement,
  savedRange?: Range | null
): boolean => {
  const range = resolveRange(root, savedRange)
  if (!range) {
    return false
  }
  if (getElement(range.startContainer)?.closest('[data-md-island]')) {
    return false
  }
  const contentRoot = resolveContentRoot(root)
  if (!contentRoot.contains(range.startContainer)) {
    range.selectNodeContents(contentRoot)
    range.collapse(false)
  }
  const container = findInlineContainer(contentRoot, range.startContainer)
  if (container) {
    range.deleteContents()
    range.insertNode(island)
    placeCaretAfter(island, root)
    return true
  }
  // 不在可内联插入的块内（空文档、代码块后等）：另起一个段落承载岛节点
  const paragraph = document.createElement('p')
  paragraph.className = 'ds-markdown-paragraph'
  paragraph.appendChild(island)
  const anchor = findTopLevelChild(contentRoot, range.startContainer)
  if (anchor && anchor.parentNode === contentRoot) {
    contentRoot.insertBefore(paragraph, anchor.nextSibling)
  } else {
    contentRoot.appendChild(paragraph)
  }
  placeCaretAfter(island, root)
  return true
}

/** 创建图片/文件岛右上角的删除按钮，点击由编辑区委托处理 */
const createAssetDeleteButton = () => {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'ds-markdown-asset-delete'
  button.setAttribute('data-island-delete', 'true')
  button.setAttribute('contenteditable', 'false')
  const label = translate('delete')
  button.setAttribute('aria-label', label)
  button.title = label
  return button
}

/** 在选区处插入本地图片岛节点：立即显示图片，Markdown 源码由 data-md-src 保留 */
export const insertMarkdownImage = (
  root: HTMLElement,
  name: string,
  relative: string,
  src: string,
  savedRange?: Range | null
): boolean => {
  const island = document.createElement('span')
  island.className = 'ds-markdown-island ds-markdown-image-island'
  island.setAttribute('data-md-island', 'true')
  island.setAttribute('data-md-src', markdownAssetSyntax('image', name, relative))
  island.setAttribute('contenteditable', 'false')
  const image = document.createElement('img')
  image.className = 'ds-markdown-local-image'
  image.src = src
  image.alt = name
  image.draggable = false
  island.append(image, createAssetDeleteButton())
  return insertInlineIsland(root, island, savedRange)
}

/** 在选区处插入本地文件对象标签岛节点：显示文件图标与文件名，点击定位留给预览态处理 */
export const insertMarkdownFile = (
  root: HTMLElement,
  name: string,
  relative: string,
  savedRange?: Range | null
): boolean => {
  const island = document.createElement('span')
  island.className = 'ds-markdown-island ds-markdown-file-tag'
  island.setAttribute('data-md-island', 'true')
  island.setAttribute('data-md-src', markdownAssetSyntax('file', name, relative))
  island.setAttribute('contenteditable', 'false')
  const icon = document.createElement('span')
  icon.className = 'ds-markdown-file-tag-icon'
  icon.innerHTML = fileIconMarkup(getExtension(name))
  const label = document.createElement('span')
  label.className = 'ds-markdown-file-tag-name'
  label.textContent = name
  island.append(icon, label, createAssetDeleteButton())
  return insertInlineIsland(root, island, savedRange)
}

/**
 * 把可编辑 Markdown 预览的 DOM 转回 Markdown 源文。
 * - 常用结构（标题、段落、行内强调、列表、引用、表格、分隔线）按当前 DOM 重新生成；
 * - 代码块、公式、链接、图片等带 data-md-island 的节点原样输出 data-md-src 记录的源码；
 * - 文本按 Markdown 行内语法做最小转义，空块跳过。
 */

const ISLAND_ATTR = 'data-md-island'
const SOURCE_ATTR = 'data-md-src'

const isElement = (node: Node): node is HTMLElement => node.nodeType === Node.ELEMENT_NODE

const tagName = (el: Element) => el.tagName.toLowerCase()

const normalizeText = (text: string) => text.replace(/\u00a0/g, ' ').replace(/\u200b/g, '')

/** 行内文本的最小转义：保持所见即所得，同时避免重新解析时变成语法 */
const escapeInlineText = (text: string): string =>
  normalizeText(text)
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\*/g, '\\*')
    .replace(/_/g, (match: string, offset: number, whole: string) => {
      const prev = whole[offset - 1] ?? ''
      const next = whole[offset + 1] ?? ''
      // 词内的下划线不会触发强调，保持原样避免破坏 snake_case 之类的文本
      return /[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next) ? match : '\\_'
    })
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .replace(/</g, '\\<')
    .replace(/\$/g, '\\$')
    .replace(/~/g, '\\~')

/** 段落每行开头若是 Markdown 块级标记，加反斜杠避免被重新解析 */
const protectLineStarts = (text: string): string =>
  text
    .split('\n')
    .map((line) => {
      if (/^\s*\d+[.)](\s|$)/.test(line)) {
        return line.replace(/^(\s*)(\d+)([.)])/, '$1$2\\$3')
      }
      // 单独成行的 --- / === 等会被当成 setext 标题下划线或分隔线
      if (/^\s*(?:-+|=+|\*{3,}|_{3,})\s*$/.test(line)) {
        return line.replace(/^(\s*)([-=*_])/, '$1\\$2')
      }
      if (/^\s*[#>+-](\s|$)/.test(line)) {
        return line.replace(/^(\s*)([#>+-])/, '$1\\$2')
      }
      return line
    })
    .join('\n')

const islandSource = (el: HTMLElement) => el.getAttribute(SOURCE_ATTR) ?? ''

const BLOCK_TAGS = new Set([
  'p',
  'div',
  'section',
  'article',
  'ul',
  'ol',
  'blockquote',
  'table',
  'hr',
  'pre',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
])

const hasBlockChild = (el: Element) =>
  Array.from(el.children).some((child) => BLOCK_TAGS.has(tagName(child)))

/** 行内代码：按内容选择足够长的反引号围栏，首尾是反引号时补空格 */
const serializeCodeSpan = (text: string): string => {
  const content = normalizeText(text).replace(/\s*\n\s*/g, ' ')
  if (!content) {
    return ''
  }
  const runs = content.match(/`+/g) ?? []
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0)
  const fence = '`'.repeat(longest + 1)
  const pad = content.startsWith('`') || content.endsWith('`') ? ' ' : ''
  return `${fence}${pad}${content}${pad}${fence}`
}

const serializeInline = (parent: Node): string => {
  let result = ''
  parent.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      result += escapeInlineText(child.textContent ?? '')
      return
    }
    if (!isElement(child)) {
      return
    }
    if (child.hasAttribute(ISLAND_ATTR)) {
      result += islandSource(child)
      return
    }
    const tag = tagName(child)
    if (tag === 'br') {
      result += '\n'
      return
    }
    if (tag === 'strong' || tag === 'b') {
      const inner = serializeInline(child)
      result += inner.trim() ? `**${inner}**` : inner
      return
    }
    if (tag === 'em' || tag === 'i') {
      const inner = serializeInline(child)
      result += inner.trim() ? `*${inner}*` : inner
      return
    }
    if (tag === 'code') {
      result += serializeCodeSpan(child.textContent ?? '')
      return
    }
    if (tag === 'a') {
      const href = child.getAttribute('href') ?? ''
      const inner = serializeInline(child).replace(/\n+/g, ' ').trim()
      if (!href) {
        result += inner
        return
      }
      const destination = /[\s()<>]/.test(href)
        ? `<${href.replace(/</g, '%3C').replace(/>/g, '%3E')}>`
        : href.replace(/[()]/g, (match) => `\\${match}`)
      result += `[${inner || escapeInlineText(href)}](${destination})`
      return
    }
    // 在段落里回车或粘贴时浏览器可能插入 div/p，按换行展开
    if (tag === 'div' || tag === 'p') {
      const inner = serializeInline(child).replace(/^\n+|\n+$/g, '')
      if (inner) {
        if (result && !result.endsWith('\n')) {
          result += '\n'
        }
        result += inner
      }
      return
    }
    let inner = serializeInline(child)
    if (inner.trim()) {
      const { fontStyle, fontWeight } = child.style
      if (fontStyle === 'italic') {
        inner = `*${inner}*`
      }
      if (fontWeight === 'bold' || Number(fontWeight) >= 600) {
        inner = `**${inner}**`
      }
    }
    result += inner
  })
  return result
}

/** 取纯文本：把 br 与块容器转成换行，供代码块等纯文本节点还原 */
const plainTextOf = (parent: Node): string => {
  let result = ''
  parent.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      result += normalizeText(child.textContent ?? '')
      return
    }
    if (!isElement(child)) {
      return
    }
    const tag = tagName(child)
    if (tag === 'br') {
      result += '\n'
      return
    }
    const block = tag === 'div' || tag === 'p'
    if (block && result && !result.endsWith('\n')) {
      result += '\n'
    }
    result += plainTextOf(child)
    if (block && result && !result.endsWith('\n')) {
      result += '\n'
    }
  })
  return result
}

const indentText = (text: string, width: number): string => {
  const prefix = ' '.repeat(width)
  return text
    .split('\n')
    .map((line) => (line ? prefix + line : ''))
    .join('\n')
}

const serializeTable = (wrapper: HTMLElement): string => {
  const table = tagName(wrapper) === 'table' ? wrapper : wrapper.querySelector('table')
  if (!table) {
    return ''
  }
  const cellText = (cell: Element) =>
    serializeInline(cell).replace(/\n+/g, ' ').replace(/\|/g, '\\|').trim()
  const headerCells = Array.from(table.querySelectorAll('thead tr:first-child th')).map(cellText)
  if (headerCells.length === 0) {
    return ''
  }
  const rows = Array.from(table.querySelectorAll('tbody tr')).map((row) =>
    Array.from(row.children).map(cellText)
  )
  const pad = (cells: string[]) =>
    Array.from({ length: headerCells.length }, (_, index) => cells[index] ?? '')
  const lines = [
    `| ${headerCells.join(' | ')} |`,
    `| ${headerCells.map(() => '---').join(' | ')} |`,
    ...rows.map((cells) => `| ${pad(cells).join(' | ')} |`),
  ]
  return lines.join('\n')
}

const serializeList = (list: HTMLElement, ordered: boolean): string => {
  const startAttr = list.getAttribute('start')
  const start = startAttr && /^\d+$/.test(startAttr) ? Number(startAttr) : 1
  const items: string[] = []
  let index = 0
  Array.from(list.children).forEach((child) => {
    if (tagName(child) !== 'li') {
      return
    }
    const item = child as HTMLElement
    const isTask = item.classList.contains('ds-markdown-task-list-item')
    let checked = false
    if (isTask) {
      const box = item.querySelector(':scope > .ds-markdown-task-checkbox')
      checked = (box?.textContent ?? '').includes('☑')
    }
    const parts: string[] = []
    const nested: string[] = []
    item.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = escapeInlineText(node.textContent ?? '').trim()
        if (text) {
          parts.push(text)
        }
        return
      }
      if (!isElement(node)) {
        return
      }
      if (node.classList.contains('ds-markdown-task-checkbox')) {
        return
      }
      const tag = tagName(node)
      if (tag === 'ul' || tag === 'ol') {
        nested.push(serializeList(node, tag === 'ol'))
        return
      }
      if (node.hasAttribute(ISLAND_ATTR)) {
        const source = islandSource(node).trim()
        if (source) {
          parts.push(source)
        }
        return
      }
      if (tag === 'p' || tag === 'div' || tag === 'span' || tag === 'section') {
        const inline = serializeInline(node).replace(/^\n+|\n+$/g, '')
        if (inline.trim()) {
          parts.push(protectLineStarts(inline))
        }
        return
      }
      const block = serializeBlock(node)
      if (block) {
        parts.push(block)
      }
    })
    const markerBase = ordered ? `${start + index}. ` : '- '
    index += 1
    const marker = isTask ? `${markerBase}${checked ? '[x]' : '[ ]'} ` : markerBase
    const content = parts.join('\n')
    if (isTask && !content) {
      // 空待办用零宽空格占位，保证重新解析时仍识别为待办项
      items.push(`${marker}\u200b`)
      return
    }
    const lines = content ? content.split('\n') : []
    const continuation = ' '.repeat(marker.length)
    let itemText = lines.length > 0 ? marker + lines[0] : marker.trimEnd()
    for (let lineIndex = 1; lineIndex < lines.length; lineIndex += 1) {
      itemText += '\n' + (lines[lineIndex] ? continuation + lines[lineIndex] : '')
    }
    for (const childList of nested) {
      itemText += '\n' + indentText(childList, marker.length)
    }
    items.push(itemText)
  })
  return items.join('\n')
}

const serializeBlock = (el: HTMLElement): string => {
  if (el.hasAttribute(ISLAND_ATTR)) {
    return islandSource(el).trim()
  }
  const tag = tagName(el)
  const heading = /^h([1-6])$/.exec(tag)
  if (heading) {
    const inline = serializeInline(el).replace(/\n+/g, ' ').trim()
    return inline ? `${'#'.repeat(Number(heading[1]))} ${inline}` : ''
  }
  if (tag === 'p' || el.classList.contains('ds-markdown-paragraph')) {
    if (hasBlockChild(el)) {
      return serializeBlocks(el).join('\n\n')
    }
    const inline = serializeInline(el).replace(/^\n+|\n+$/g, '')
    return inline.trim() ? protectLineStarts(inline) : ''
  }
  if (tag === 'blockquote') {
    const inner = serializeBlocks(el).join('\n\n')
    if (!inner) {
      return ''
    }
    return inner
      .split('\n')
      .map((line) => (line ? `> ${line}` : '>'))
      .join('\n')
  }
  if (tag === 'ul' || tag === 'ol') {
    return serializeList(el, tag === 'ol')
  }
  if (tag === 'hr') {
    return '---'
  }
  if (tag === 'table' || el.classList.contains('markdown-table-wrapper')) {
    return serializeTable(el)
  }
  if (tag === 'pre') {
    const text = plainTextOf(el).replace(/\n+$/, '')
    if (!text) {
      return ''
    }
    const fenceRuns = text.match(/^`+/gm) ?? []
    const longest = fenceRuns.reduce((max, run) => Math.max(max, run.length), 0)
    const fence = '`'.repeat(Math.max(3, longest + 1))
    return `${fence}\n${text}\n${fence}`
  }
  if (tag === 'div' || tag === 'section' || tag === 'article') {
    if (hasBlockChild(el)) {
      return serializeBlocks(el).join('\n\n')
    }
    const inline = serializeInline(el).replace(/^\n+|\n+$/g, '')
    return inline.trim() ? protectLineStarts(inline) : ''
  }
  const inline = serializeInline(el).replace(/^\n+|\n+$/g, '')
  return inline.trim() ? protectLineStarts(inline) : ''
}

const serializeBlocks = (parent: Node): string[] => {
  const blocks: string[] = []
  parent.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = escapeInlineText(child.textContent ?? '').replace(/^\n+|\n+$/g, '')
      if (text.trim()) {
        blocks.push(protectLineStarts(text))
      }
      return
    }
    if (!isElement(child)) {
      return
    }
    const block = serializeBlock(child)
    if (block.trim()) {
      blocks.push(block)
    }
  })
  return blocks
}

/** 将可编辑预览对应的 DOM 转换为 Markdown；空文档返回空字符串 */
export const domToMarkdown = (root: HTMLElement): string => {
  const markdown = serializeBlocks(root).join('\n\n')
  return markdown ? `${markdown}\n` : ''
}

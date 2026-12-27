/** 输入文本中的上下文标记：[[ctx:<encodeURIComponent(id)>]]，编辑器据此渲染为内联标签 */
const MARKER_RE = /\[\[ctx:([^\]]+)\]\]/g

export const contextMarker = (id: string) => `[[ctx:${encodeURIComponent(id)}]]`

const decodeId = (value: string) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** 取出文本中引用的上下文 id（按出现顺序） */
export const extractContextIds = (text: string): string[] => {
  const ids: string[] = []
  for (const match of text.matchAll(MARKER_RE)) {
    ids.push(decodeId(match[1]))
  }
  return ids
}

/** 去掉上下文标记，得到发送与显示用的纯文本 */
export const stripContextMarkers = (text: string): string =>
  text.replace(MARKER_RE, '').replace(/ {2,}/g, ' ')

/** 删除文本中指定上下文的全部标记（连同标记后的一个空格） */
export const removeContextMarkers = (text: string, id: string): string => {
  const marker = contextMarker(id)
  let result = text
  let index = result.indexOf(marker)
  while (index !== -1) {
    let end = index + marker.length
    if (result[end] === ' ') {
      end += 1
    }
    result = result.slice(0, index) + result.slice(end)
    index = result.indexOf(marker, index)
  }
  return result
}

/** 把带标记的文本拆成纯文本片段与上下文 id */
export const splitContextText = (text: string): { text: string; contextId: string | null }[] => {
  const parts: { text: string; contextId: string | null }[] = []
  let last = 0
  for (const match of text.matchAll(MARKER_RE)) {
    const index = match.index ?? 0
    if (index > last) {
      parts.push({ text: text.slice(last, index), contextId: null })
    }
    parts.push({ text: '', contextId: decodeId(match[1]) })
    last = index + match[0].length
  }
  if (last < text.length) {
    parts.push({ text: text.slice(last), contextId: null })
  }
  return parts
}

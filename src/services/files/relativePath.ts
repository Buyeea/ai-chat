/**
 * 文件页 Markdown 本地资源使用的相对路径工具（纯逻辑，不依赖 DOM / 文件系统）：
 * - relativePath：由当前文档目录与目标文件路径计算相对路径；
 * - resolveRelativePath：把 Markdown 中的相对地址还原为存储位置根目录下的路径，越界或非本地地址返回 null；
 * - decodeLocalPath：URL 百分号编码路径的解码兜底；
 * - markdownAssetSyntax：生成插入 Markdown 的图片 / 文件语法。
 */

/** 计算从文档目录 fromDir 指向目标 toPath 的相对路径（POSIX 分隔符） */
export const relativePath = (fromDir: string[], toPath: string[]): string => {
  let common = 0
  while (common < fromDir.length && common < toPath.length && fromDir[common] === toPath[common]) {
    common += 1
  }
  const parts: string[] = []
  for (let index = common; index < fromDir.length; index += 1) {
    parts.push('..')
  }
  for (let index = common; index < toPath.length; index += 1) {
    parts.push(toPath[index])
  }
  return parts.length > 0 ? parts.join('/') : '.'
}

const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

/** 把相对地址解析到当前存储位置根目录下的路径；非本地相对地址或越出根目录返回 null */
export const resolveRelativePath = (baseDir: string[], rawUrl: string): string[] | null => {
  const url = rawUrl.trim()
  if (!url || url.startsWith('#') || url.startsWith('/') || SCHEME_RE.test(url)) {
    return null
  }
  const result = baseDir.slice()
  for (const segment of url.split('/')) {
    if (!segment || segment === '.') {
      continue
    }
    if (segment === '..') {
      if (result.length === 0) {
        return null
      }
      result.pop()
      continue
    }
    result.push(segment)
  }
  return result.length > 0 ? result : null
}

/** 对路径片段做百分号解码；不含百分号或解码失败时返回 null */
export const decodeLocalPath = (path: string[]): string[] | null => {
  if (!path.some((segment) => segment.includes('%'))) {
    return null
  }
  try {
    return path.map((segment) => decodeURIComponent(segment))
  } catch {
    return null
  }
}

/** 转义 Markdown 链接文字中的语法字符 */
const escapeLabel = (text: string) => text.replace(/([\\`*_[\]<>$~])/g, '\\$1')

/** 转义 Markdown 链接目标：含空白、括号等字符时使用尖括号形式 */
const escapeDestination = (path: string) => {
  if (/[\s()<>\\]/.test(path)) {
    return `<${path.replace(/</g, '%3C').replace(/>/g, '%3E').replace(/\\/g, '%5C')}>`
  }
  return path
}

/** 生成插入 Markdown 的图片或文件语法，默认使用原文件名作为文字 */
export const markdownAssetSyntax = (
  kind: 'image' | 'file',
  name: string,
  relative: string
): string => {
  const label = escapeLabel(name)
  const destination = escapeDestination(relative)
  return kind === 'image' ? `![${label}](${destination})` : `[${label}](${destination})`
}

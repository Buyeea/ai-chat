/** 从渲染后的 Markdown 提取出的一条标题 */
export type TocHeading = {
  /** 在文档全部标题中的序号，用于定位对应 DOM 元素 */
  index: number
  /** 标题级别 1–6 */
  depth: number
  text: string
}

/** 目录树节点 */
export type TocNode = TocHeading & {
  children: TocNode[]
}

/** 目录面板的一行：带缩进层级与折叠状态 */
export type TocRow = {
  node: TocNode
  /** 相对根节点的缩进层级，从 0 开始 */
  level: number
  hasChildren: boolean
  collapsed: boolean
}

/** 把按文档顺序排列的标题构建成层级树：更深的标题归入前面最近的较浅标题 */
export const buildTocTree = (headings: TocHeading[]): TocNode[] => {
  const roots: TocNode[] = []
  const stack: TocNode[] = []
  for (const heading of headings) {
    const node: TocNode = { ...heading, children: [] }
    while (stack.length > 0 && stack[stack.length - 1].depth >= node.depth) {
      stack.pop()
    }
    const parent = stack[stack.length - 1]
    if (parent) {
      parent.children.push(node)
    } else {
      roots.push(node)
    }
    stack.push(node)
  }
  return roots
}

/** 把目录树展开成可见行：折叠的节点不展示其后代 */
export const flattenTocTree = (nodes: TocNode[], collapsed: ReadonlySet<number>): TocRow[] => {
  const rows: TocRow[] = []
  const walk = (list: TocNode[], level: number) => {
    for (const node of list) {
      const hasChildren = node.children.length > 0
      const isCollapsed = hasChildren && collapsed.has(node.index)
      rows.push({ node, level, hasChildren, collapsed: isCollapsed })
      if (hasChildren && !isCollapsed) {
        walk(node.children, level + 1)
      }
    }
  }
  walk(nodes, 0)
  return rows
}

/** 按各标题相对滚动容器顶部的位置找出当前激活标题：最后一个到达阈值线的标题 */
export const resolveActiveHeading = (
  offsets: Array<{ index: number; top: number }>,
  threshold: number
): number | null => {
  let active: number | null = null
  for (const item of offsets) {
    if (item.top <= threshold) {
      active = item.index
    } else {
      break
    }
  }
  return active ?? offsets[0]?.index ?? null
}

/** 判断两组标题是否完全一致，避免内容未变时重复触发目录刷新 */
export const isSameHeadings = (left: TocHeading[], right: TocHeading[]): boolean => {
  if (left.length !== right.length) {
    return false
  }
  return left.every(
    (item, index) =>
      item.index === right[index].index &&
      item.depth === right[index].depth &&
      item.text === right[index].text
  )
}

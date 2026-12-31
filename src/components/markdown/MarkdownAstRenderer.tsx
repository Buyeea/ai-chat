import {
  createContext,
  createElement,
  memo,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react'
import clsx from 'clsx'
import type {
  BlockContent,
  DefinitionContent,
  List as ListNode,
  PhrasingContent,
  Root,
  Table as TableNode,
} from 'mdast'
import { CitationLink } from '../search/CitationLink.js'
import { CodeBlock } from './CodeBlock.js'
import { LocalMarkdownImage, LocalMarkdownLink } from './localAssets.js'
import { InlineMath, MathBlock } from './MathFormula.js'

/** 可编辑预览传入的原始 Markdown 源文；未传入时渲染结果与普通预览一致 */
const MarkdownSourceContext = createContext<string | undefined>(undefined)

type PositionedNode = {
  position?: {
    start: { offset?: number }
    end: { offset?: number }
  }
}

/** 按节点在源文中的位置截取原始 Markdown，无法截取时返回 undefined */
const nodeSource = (source: string | undefined, node: PositionedNode): string | undefined => {
  if (source === undefined) {
    return undefined
  }
  const start = node.position?.start.offset
  const end = node.position?.end.offset
  if (start === undefined || end === undefined || start < 0 || end > source.length || end < start) {
    return undefined
  }
  return source.slice(start, end)
}

/**
 * 行内不可直接编辑的节点（公式、链接、图片、行内 HTML 等）：
 * 外包一层记录原始源码的节点，编辑后由 DOM 还原 Markdown 时原样输出。
 */
const Island = ({ node, children }: { node: PositionedNode; children: ReactNode }) => {
  const source = useContext(MarkdownSourceContext)
  const raw = nodeSource(source, node)
  if (raw === undefined) {
    return <>{children}</>
  }
  return (
    <span
      className="ds-markdown-island"
      data-md-island="true"
      data-md-src={raw}
      contentEditable={false}
    >
      {children}
    </span>
  )
}

/** 块级不可内联编辑的节点（块级 HTML 等） */
const IslandBlock = ({ node, children }: { node: PositionedNode; children: ReactNode }) => {
  const source = useContext(MarkdownSourceContext)
  const raw = nodeSource(source, node)
  if (raw === undefined) {
    return <>{children}</>
  }
  return (
    <div
      className="ds-markdown-island-block"
      data-md-island="true"
      data-md-src={raw}
      contentEditable={false}
    >
      {children}
    </div>
  )
}

const Html = memo(function Html({ value }: { value: string }) {
  if (/^<br\s*\/?>$/i.test(value)) {
    return <br />
  }
  return <span className="ds-markdown-html">{value}</span>
})

const List = memo(function List({ node, loading }: { node: ListNode; loading: boolean }) {
  const ListTag = node.ordered ? 'ol' : 'ul'
  return (
    <ListTag start={node.ordered ? node.start || undefined : undefined}>
      {node.children.map((child, index) => {
        // GFM: task item 的 checked 为 boolean；普通 listItem 为 null
        const checked = child.checked
        const isTaskItem = typeof checked === 'boolean'
        return (
          <li key={index} className={isTaskItem ? 'ds-markdown-task-list-item' : undefined}>
            {isTaskItem ? (
              // □ U+25A1 / ☑ U+2611
              <span className="ds-markdown-task-checkbox" contentEditable={false}>
                {checked ? '☑  ' : '□  '}
              </span>
            ) : null}
            <MarkdownBlockContentOrDefinitionContent nodes={child.children} loading={loading} />
          </li>
        )
      })}
    </ListTag>
  )
})

const Table = memo(function Table({ node }: { node: TableNode }) {
  const columnCount = node.children[0]?.children.length
  return (
    <div className="markdown-table-wrapper">
      <table>
        {node.children[0] ? (
          <thead>
            <tr>
              {node.children[0].children.map((cell, cellIndex) => {
                return (
                  <th key={cellIndex}>
                    <MarkdownPhrasingContent nodes={cell.children} />
                  </th>
                )
              })}
            </tr>
          </thead>
        ) : null}
        {node.children[1] ? (
          <tbody>
            {node.children.slice(1).map((row, rowIndex) => {
              const curColumnCount = row.children.length || 0
              return (
                <tr key={rowIndex}>
                  {row.children.map((cell, cellIndex) => {
                    return (
                      <td key={cellIndex}>
                        <MarkdownPhrasingContent nodes={cell.children} />
                      </td>
                    )
                  })}
                  {/* 补齐到列数 */}
                  {Array.from({ length: columnCount - curColumnCount }).map((_, idx) => (
                    <td key={`ptd_${idx}`} />
                  ))}
                </tr>
              )
            })}
          </tbody>
        ) : null}
      </table>
    </div>
  )
})

const MarkdownPhrasingContent = memo(function MarkdownPhrasingContent({
  nodes,
}: {
  nodes: PhrasingContent[]
}) {
  return (
    <>
      {nodes.map((node, index) => {
        return <MarkdownPhrasingContentItem key={index} node={node} />
      })}
    </>
  )
})

const MarkdownPhrasingContentItem = memo(function MarkdownPhrasingContentItem({
  node,
}: {
  node: PhrasingContent
}) {
  const editable = useContext(MarkdownSourceContext) !== undefined
  switch (node.type) {
    case 'inlineMath':
      return (
        <Island node={node}>
          <InlineMath value={node.value} />
        </Island>
      )
    case 'break':
      return <br />
    case 'emphasis':
      return (
        <em>
          <MarkdownPhrasingContent nodes={node.children} />
        </em>
      )
    case 'image':
      return (
        <Island node={node}>
          <LocalMarkdownImage node={node} editable={editable} />
        </Island>
      )
    case 'html':
      return (
        <Island node={node}>
          <Html value={node.value} />
        </Island>
      )
    case 'inlineCode':
      return <code>{node.value}</code>
    case 'link':
      return (
        <Island node={node}>
          <LocalMarkdownLink node={node} editable={editable}>
            <MarkdownPhrasingContent nodes={node.children} />
          </LocalMarkdownLink>
        </Island>
      )
    case 'strong':
      return (
        <strong>
          <MarkdownPhrasingContent nodes={node.children} />
        </strong>
      )
    case 'text':
      return <TextContent>{node.value}</TextContent>
    case 'citation':
      return (
        <Island node={node}>
          <CitationLink source={node.source} />
        </Island>
      )
    default:
      // 删除线、脚注、引用式链接已在解析时换成文本
      return null
  }
})

// 按 \n 拆行插 <br>：源文每个换行（含软换行）都渲染为视觉换行
const TextContent = memo(function TextContent({ children }: { children: string }) {
  const result: ReactNode[] = []
  children.split(/\r?\n/).forEach((line, index) => {
    result.push(<span key={index + 's'}>{line}</span>, <br key={index + 'br'} />)
  })
  result.pop()
  return result
})

const MarkdownBlockContentOrDefinitionContent = memo(
  function MarkdownBlockContentOrDefinitionContent({
    nodes,
    loading,
  }: {
    nodes: Array<BlockContent | DefinitionContent>
    loading: boolean
  }) {
    const source = useContext(MarkdownSourceContext)
    return nodes.map((node, index) => {
      switch (node.type) {
        case 'math':
          return (
            <MathBlock key={index} value={node.value} islandSource={nodeSource(source, node)} />
          )
        case 'thematicBreak': {
          const raw = nodeSource(source, node)
          return raw === undefined ? (
            <hr key={index} />
          ) : (
            <hr key={index} data-md-island="true" data-md-src={raw} contentEditable={false} />
          )
        }
        case 'blockquote':
          return (
            <blockquote key={index}>
              <MarkdownBlockContentOrDefinitionContent nodes={node.children} loading={loading} />
            </blockquote>
          )
        case 'html':
          return (
            <IslandBlock key={index} node={node}>
              <Html value={node.value} />
            </IslandBlock>
          )
        case 'heading':
          return node.children.length === 0
            ? null
            : createElement(
                `h${node.depth}`,
                { key: index },
                <MarkdownPhrasingContent nodes={node.children} />
              )
        case 'paragraph':
          return (
            <p key={index} className="ds-markdown-paragraph">
              <MarkdownPhrasingContent nodes={node.children} />
            </p>
          )
        case 'code':
          return (
            <CodeBlock
              key={index}
              code={node.value}
              infostring={node.lang || 'text'}
              loading={loading}
              islandSource={nodeSource(source, node)}
            />
          )
        case 'table':
          return <Table node={node} key={index} />
        case 'list':
          return <List key={index} node={node} loading={loading} />
        default:
          // 脚注与定义已在解析时换成段落
          return null
      }
    })
  }
)

export const MarkdownAstRenderer = memo(function MarkdownAstRenderer({
  ast,
  onUpdate,
  className,
  loading = false,
  source,
}: {
  ast: Root
  className?: string
  loading?: boolean
  /** 可编辑预览传入的原始 Markdown；不可内联编辑的节点会记录原始源码 */
  source?: string
  /**
   * layoutEffect 之后触发 -> 进行页面滚动
   */
  onUpdate: () => void
}) {
  const onUpdateRef = useRef<() => void>(() => 0)
  onUpdateRef.current = onUpdate
  useLayoutEffect(() => {
    onUpdateRef.current()
  }, [ast.children])

  return useMemo(
    () => (
      <MarkdownSourceContext.Provider value={source}>
        <div className={clsx('ds-markdown', className)}>
          {/* 解析器在根节点下产出块级内容。 */}
          <MarkdownBlockContentOrDefinitionContent
            nodes={ast.children as Array<BlockContent | DefinitionContent>}
            loading={loading}
          />
        </div>
      </MarkdownSourceContext.Provider>
    ),
    [className, ast.children, loading, source]
  )
})

import clsx from 'clsx'
import type { MessageContext } from '../../services/topic/types.js'
import { IconCompassOutline20, IconFolderOutline20, IconTopicOutline20 } from '../base/icons.js'
import { Tooltip } from '../base/Tooltip.js'
import styles from './ContextChips.module.css'

/** 文件上下文图标：带折角的文档 */
const FileContextIcon = () => (
  <svg width={20} height={20} viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path
      d="M5.4 2.9h5.3l4 4v10.2a1 1 0 0 1-1 1H5.4a1 1 0 0 1-1-1V3.9a1 1 0 0 1 1-1Z"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinejoin="round"
    />
    <path d="M10.7 2.9v4h4" stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round" />
  </svg>
)

/** 文件选中片段上下文图标：文档内带文字行 */
const SelectionContextIcon = () => (
  <svg width={20} height={20} viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path
      d="M5.4 2.9h5.3l4 4v10.2a1 1 0 0 1-1 1H5.4a1 1 0 0 1-1-1V3.9a1 1 0 0 1 1-1Z"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinejoin="round"
    />
    <path d="M10.7 2.9v4h4" stroke="currentColor" strokeWidth={1.4} strokeLinejoin="round" />
    <path d="M7 10.4h6M7 13.2h3.8" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" />
  </svg>
)

/** 消息上下文图标：引用符号 */
const MessageContextIcon = () => (
  <svg width={20} height={20} viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path
      d="M8.3 5.8c-2 .7-3.2 2.3-3.2 4.4v4h3.8v-3.8H6.7c0-.9.5-1.6 1.7-2.1l-.1-2.5ZM15.1 5.8c-2 .7-3.2 2.3-3.2 4.4v4h3.8v-3.8h-2.2c0-.9.5-1.6 1.7-2.1l-.1-2.5Z"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinejoin="round"
    />
  </svg>
)

const ContextIcon = ({ item }: { item: MessageContext }) => {
  if (item.kind === 'folder') {
    return <IconFolderOutline20 />
  }
  if (item.kind === 'file') {
    return <FileContextIcon />
  }
  if (item.kind === 'selection') {
    return <SelectionContextIcon />
  }
  if (item.kind === 'discover') {
    return <IconCompassOutline20 />
  }
  if (item.kind === 'message') {
    return <MessageContextIcon />
  }
  return <IconTopicOutline20 />
}

/** 已发送消息的上下文标签：灰色圆角胶囊，悬停显示来源路径等详情 */
export const ContextChips = ({
  items,
  flush,
}: {
  items: MessageContext[]
  /** 去掉外层内边距，用于消息气泡等自带间距的场景 */
  flush?: boolean
}) => {
  if (items.length === 0) {
    return null
  }
  return (
    <div className={clsx(styles.chips, flush && styles.flush)}>
      {items.map((item) => (
        <Tooltip key={item.id} content={item.detail || item.title} placement="top">
          <span className={styles.chip}>
            <span className={styles.icon}>
              <ContextIcon item={item} />
            </span>
            <span className={styles.title}>{item.title}</span>
          </span>
        </Tooltip>
      ))}
    </div>
  )
}

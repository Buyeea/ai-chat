import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import type { MessageContext } from '../../services/chat/types.js'
import {
  IconCloseFill14,
  IconCompassOutline20,
  IconFolderOutline20,
  IconTopicOutline20,
} from '../base/icons.js'
import styles from './ContextChips.module.css'

/** 文件上下文图标：与输入框内文件引用一致的圆角矩形描边 */
const FileContextIcon = () => (
  <svg width={20} height={20} viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect
      x={2.75}
      y={4.75}
      width={14.5}
      height={10.5}
      rx={2.5}
      stroke="currentColor"
      strokeWidth={1.6}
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
  if (item.kind === 'discover') {
    return <IconCompassOutline20 />
  }
  return <IconTopicOutline20 />
}

/** 上下文标签行：输入框草稿可逐个移除，已发送消息中只展示 */
export const ContextChips = ({
  items,
  onRemove,
  flush,
}: {
  items: MessageContext[]
  onRemove?: (id: string) => void
  /** 去掉外层内边距，用于消息气泡等自带间距的场景 */
  flush?: boolean
}) => {
  const t = useTranslate()
  if (items.length === 0) {
    return null
  }
  return (
    <div className={clsx(styles.chips, flush && styles.flush)}>
      {items.map((item) => (
        <span
          key={item.id}
          className={styles.chip}
          title={item.detail ? `${item.title}\n${item.detail}` : item.title}
        >
          <span className={styles.icon}>
            <ContextIcon item={item} />
          </span>
          <span className={styles.title}>{item.title}</span>
          {onRemove ? (
            <button
              type="button"
              className={styles.remove}
              aria-label={t('delete')}
              onClick={() => onRemove(item.id)}
            >
              <IconCloseFill14 />
            </button>
          ) : null}
        </span>
      ))}
    </div>
  )
}

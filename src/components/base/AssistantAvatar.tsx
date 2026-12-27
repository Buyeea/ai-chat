import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import defaultAvatar from '../../assets/assistant-avatar.webp'
import styles from './AssistantAvatar.module.css'

/**
 * 智能助理头像：有自定义图片时显示图片，否则显示内置默认头像。
 * 传 onClick 时是按钮（桌面主导航、移动首页标题栏、模板页更换头像），不传时只作展示。
 */
export const AssistantAvatar = ({
  src,
  name,
  onClick,
  actionLabel,
  size = 'md',
}: {
  src?: string
  name?: string
  onClick?: () => void
  /** 按钮的提示与无障碍名称；不传时使用昵称 */
  actionLabel?: string
  /** sm：设置分组导航；md：导航与首页；lg：设置卡片；xl：模板页大号头像 */
  size?: 'sm' | 'md' | 'lg' | 'xl'
}) => {
  const t = useTranslate()
  const label = name || t('assistantDefaultName')
  const action = actionLabel || label
  const className = clsx(
    styles.avatar,
    size === 'sm' && styles.sm,
    size === 'lg' && styles.lg,
    size === 'xl' && styles.xl
  )
  const content = <img className={styles.image} src={src || defaultAvatar} alt="" />

  if (!onClick) {
    return <span className={className}>{content}</span>
  }
  return (
    <button
      type="button"
      className={className}
      title={action}
      aria-label={action}
      onClick={onClick}
    >
      {content}
    </button>
  )
}

import clsx from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import styles from './AssistantAvatar.module.css'

/**
 * 智能助理头像：有自定义图片时显示图片，否则显示主色星芒。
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
  const iconSize = size === 'xl' ? 44 : size === 'lg' ? 34 : size === 'sm' ? 18 : 28
  const content = src ? (
    <img className={styles.image} src={src} alt="" />
  ) : (
    <svg width={iconSize} height={iconSize} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 2.6l2.28 6.12L20.4 11l-6.12 2.28L12 19.4l-2.28-6.12L3.6 11l6.12-2.28L12 2.6Z"
        fill="currentColor"
      />
      <circle cx="18.4" cy="18.4" r="2.1" fill="currentColor" />
    </svg>
  )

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

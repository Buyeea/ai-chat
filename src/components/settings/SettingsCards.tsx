import type { ReactNode } from 'react'
import { IconChevronRightOutline14 } from '../base/icons.js'
import styles from './SettingsCards.module.css'

export type SettingsCardItem = {
  value: string
  label: string
  /** 图标或头像；不传时只显示名称 */
  icon?: ReactNode
  onSelect: () => void
}

/** 设置入口卡片：单行显示图标、名称与箭头；「我的」与智能助理设置共用 */
export const SettingsCards = ({ items }: { items: SettingsCardItem[] }) => (
  <div className={styles.cards}>
    {items.map((item) => (
      <button key={item.value} type="button" className={styles.card} onClick={item.onSelect}>
        <span className={styles.icon}>{item.icon}</span>
        <span className={styles.label}>{item.label}</span>
        <span className={styles.arrow}>
          <IconChevronRightOutline14 />
        </span>
      </button>
    ))}
  </div>
)

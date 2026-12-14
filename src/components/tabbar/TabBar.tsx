import clsx from 'clsx'
import type { ReactNode } from 'react'
import { setTab, useTab, type Tab } from '../../app/tabState.js'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { AssistantAvatar } from '../base/AssistantAvatar.js'
import {
  IconCompassOutline20,
  IconFolderOutline20,
  IconTopicOutline20,
  IconUserOutline20,
} from '../base/icons.js'
import {
  openAssistantSettings,
  closeAssistantSettings,
  useAssistantSettingsOpen,
} from '../settings/settingsPageState.js'
import { useSettings } from '../../services/settings.js'
import { useAssistantName } from '../assistant/assistantName.js'
import styles from './TabBar.module.css'

const tabs: { value: Tab; label: TranslationKey; icon: ReactNode }[] = [
  { value: 'home', label: 'tabHome', icon: <IconTopicOutline20 /> },
  { value: 'files', label: 'tabFiles', icon: <IconFolderOutline20 /> },
  { value: 'discover', label: 'tabDiscover', icon: <IconCompassOutline20 /> },
  { value: 'mine', label: 'tabMine', icon: <IconUserOutline20 /> },
]

/**
 * 主导航：桌面端为最左侧竖栏，顶部是与主导航同款的智能助理入口（仅头像尺寸保持原样）；
 * 移动端为底部栏，不显示该入口。移动端聊天页整页显示，不渲染本导航
 */
export const TabBar = () => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const tab = useTab()
  const assistantOpen = useAssistantSettingsOpen()
  const assistantAvatar = useSettings((state) => state.assistantAvatar)
  const name = useAssistantName()
  return (
    <nav className={styles.bar} aria-label={t('tabBarLabel')}>
      {isMobile ? null : (
        <button
          type="button"
          aria-current={assistantOpen ? 'page' : undefined}
          aria-label={t('assistantSettingsTitle')}
          title={t('assistantSettingsTitle')}
          className={clsx(styles.item, styles.assistant, assistantOpen && styles.active)}
          onClick={() => openAssistantSettings()}
        >
          {/* 整块按钮负责点击与反馈，头像只作展示，避免按钮嵌套 */}
          <AssistantAvatar src={assistantAvatar} name={name} />
          <span className={clsx(styles.label, styles.name)}>{name}</span>
        </button>
      )}
      {tabs.map((item) => {
        // 智能助理设置打开时它是当前页，主导航各 tab 不再高亮
        const active = !assistantOpen && tab === item.value
        return (
          <button
            key={item.value}
            type="button"
            aria-current={active ? 'page' : undefined}
            className={clsx(styles.item, active && styles.active)}
            onClick={() => {
              // 切主导航时关闭智能助理设置页，回到该 tab 的页面
              closeAssistantSettings()
              setTab(item.value)
            }}
          >
            <span className={styles.icon}>{item.icon}</span>
            <span className={styles.label}>{t(item.label)}</span>
          </button>
        )
      })}
    </nav>
  )
}

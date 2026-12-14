import clsx from 'clsx'
import type { ReactNode } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { IconChevronLeftOutline20, IconModelOutline16, IconServerOutline16 } from '../base/icons.js'
import { useIsMobile } from '../../app/viewport.js'
import { AssistantAvatar } from '../base/AssistantAvatar.js'
import { IconButton } from '../base/IconButton.js'
import { ModelSettings } from '../settings/ModelSettings.js'
import { ProviderSettings } from '../settings/ProviderSettings.js'
import { SettingsCards } from '../settings/SettingsCards.js'
import { useSettings } from '../../services/settings.js'
import {
  closeAssistantSettings,
  setAssistantSection,
  useAssistantSection,
  type AssistantSection,
} from '../settings/settingsPageState.js'
import { AssistantTemplateSettings } from './AssistantTemplateSettings.js'
import { useAssistantName } from './assistantName.js'
import pageStyles from '../settings/Settings.module.css'
import styles from './AssistantSettings.module.css'

// 模板卡片显示助理头像与昵称，因此不需要图标
const sections: { value: AssistantSection; label: TranslationKey; icon?: ReactNode }[] = [
  { value: 'template', label: 'assistantTemplateOption' },
  {
    value: 'provider',
    label: 'assistantProviderOption',
    icon: <IconServerOutline16 />,
  },
  {
    value: 'model',
    label: 'assistantModelOption',
    icon: <IconModelOutline16 />,
  },
]

/**
 * 智能助理设置：由头像打开，不属于主导航。
 * 桌面端与「我的」同构：标题 + 左侧分组导航 + 右侧维护页；
 * 移动端首屏是三张单行卡片，点卡片进入对应维护页，返回按钮逐级退回。
 */
export const AssistantSettings = () => (useIsMobile() ? <MobileAssistant /> : <DesktopAssistant />)

/** 移动端：卡片入口 → 分组维护页 */
const MobileAssistant = () => {
  const t = useTranslate()
  const section = useAssistantSection()
  const assistantName = useAssistantName()
  const assistantAvatar = useSettings((state) => state.assistantAvatar)
  const current = sections.find((item) => item.value === section)
  const items = sections.map((item) => ({
    value: item.value,
    // 模板卡片用头像与昵称代替图标和名称，点进去就是助理自身的设置
    label: item.value === 'template' ? assistantName : t(item.label),
    icon:
      item.value === 'template' ? (
        <AssistantAvatar src={assistantAvatar} name={assistantName} size="lg" />
      ) : (
        item.icon
      ),
    onSelect: () => setAssistantSection(item.value),
  }))
  return (
    <div className={pageStyles.page}>
      <div className={styles.header}>
        <IconButton
          size="xl"
          tone="primary"
          icon={<IconChevronLeftOutline20 />}
          aria-label={t('back')}
          onClick={() => {
            if (section === null) {
              closeAssistantSettings()
            } else {
              setAssistantSection(null)
            }
          }}
        />
        <div className={styles.title}>
          {current ? t(current.label) : t('assistantSettingsTitle')}
        </div>
      </div>
      {section === null ? (
        <div className={styles.cardsWrap}>
          <SettingsCards items={items} />
        </div>
      ) : (
        <div className={styles.content}>
          <SectionContent section={section} />
        </div>
      )}
    </div>
  )
}

/** 桌面端：左侧分组导航 + 右侧维护页，默认停在「智能助理模板」 */
const DesktopAssistant = () => {
  const t = useTranslate()
  const section = useAssistantSection() ?? 'template'
  const assistantName = useAssistantName()
  const assistantAvatar = useSettings((state) => state.assistantAvatar)
  return (
    <div className={pageStyles.page}>
      <div className={pageStyles.header}>{t('assistantSettingsTitle')}</div>
      <div className={pageStyles.body}>
        <div role="tablist" className={pageStyles.navigation}>
          {sections.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={section === item.value}
              className={clsx(
                pageStyles.navItem,
                section === item.value && pageStyles.navItemActive
              )}
              onClick={() => setAssistantSection(item.value)}
            >
              {item.value === 'template' ? (
                <AssistantAvatar src={assistantAvatar} name={assistantName} size="sm" />
              ) : (
                item.icon
              )}
              {t(item.label)}
            </button>
          ))}
        </div>
        <div role="tabpanel" className={pageStyles.content}>
          <SectionContent section={section} />
        </div>
      </div>
    </div>
  )
}

/** 分组维护页：桌面端与移动端共用 */
const SectionContent = ({ section }: { section: AssistantSection }) =>
  section === 'template' ? (
    <AssistantTemplateSettings />
  ) : section === 'provider' ? (
    <ProviderSettings />
  ) : (
    <ModelSettings />
  )

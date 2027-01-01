import clsx from 'clsx'
import type { ReactNode } from 'react'
import { useTranslate, type TranslationKey } from '../../i18n/index.js'
import { IconChevronLeftOutline20, IconModelOutline16 } from '../base/icons.js'
import { useIsMobile } from '../../app/viewport.js'
import { AssistantAvatar } from '../base/AssistantAvatar.js'
import { IconButton } from '../base/IconButton.js'
import { ModelServicesSettings } from '../settings/ModelServicesSettings.js'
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
import { PageWindowControls, pageTitleBarDragRegion } from '../titlebar/WindowControls.js'
import pageStyles from '../settings/Settings.module.css'
import layoutStyles from '../settings/DesktopSettingsLayout.module.css'
import styles from './AssistantSettings.module.css'

// 模板卡片显示助理头像与昵称，因此不需要图标
const sections: { value: AssistantSection; label: TranslationKey; icon?: ReactNode }[] = [
  { value: 'template', label: 'assistantTemplateOption' },
  {
    value: 'models',
    label: 'assistantModelOption',
    icon: <IconModelOutline16 />,
  },
]

/**
 * 智能助理设置：由头像打开，不属于主导航。
 * 桌面端左侧为与首页同款的侧边栏（标题 + 分组导航），右侧为维护页；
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
      <div className={styles.header} data-tauri-drag-region={pageTitleBarDragRegion}>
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
        <PageWindowControls />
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

/** 桌面端：左侧首页同款侧边栏 + 右侧维护页，默认停在「智能助理模板」 */
const DesktopAssistant = () => {
  const t = useTranslate()
  const section = useAssistantSection() ?? 'template'
  const assistantName = useAssistantName()
  const assistantAvatar = useSettings((state) => state.assistantAvatar)
  return (
    <div className={layoutStyles.page}>
      <aside className={layoutStyles.sidebar}>
        <div className={layoutStyles.sidebarTop}>
          <div className={layoutStyles.sidebarTitle}>{t('assistantSettingsTitle')}</div>
        </div>
        <div role="tablist" className={layoutStyles.navigation}>
          {sections.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={section === item.value}
              className={clsx(
                layoutStyles.navItem,
                section === item.value && layoutStyles.navItemActive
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
      </aside>
      <div role="tabpanel" className={layoutStyles.content}>
        <SectionContent section={section} />
      </div>
    </div>
  )
}

/** 分组维护页：桌面端与移动端共用；自定义模型页内再按服务商分组展示模型 */
const SectionContent = ({ section }: { section: AssistantSection }) =>
  section === 'template' ? <AssistantTemplateSettings /> : <ModelServicesSettings />

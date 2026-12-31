import { useTranslate } from '../../i18n/index.js'
import { showMobileTopic } from '../../app/mobileView.js'
import { newTopic } from '../../services/topic/store.js'
import { useSettings } from '../../services/settings.js'
import { useAssistantName } from '../assistant/assistantName.js'
import { openAssistantSettings } from '../settings/settingsPageState.js'
import { AssistantAvatar } from '../base/AssistantAvatar.js'
import { IconNewTopicOutline20 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { PageWindowControls, pageTitleBarDragRegion } from '../titlebar/WindowControls.js'
import { TopicList } from './TopicList.js'
import styles from './MobileTopicList.module.css'

/**
 * 移动端首页：整页话题清单，点条目进入话题页，新话题也进入话题页。
 * 标题栏最左是智能助理头像与昵称，点头像进入智能助理设置；
 * 窄屏桌面原生端顶栏额外承担程序标题栏的拖动与窗口按钮。
 * 桌面端不使用，桌面侧栏常驻。
 */
export const MobileTopicList = () => {
  const t = useTranslate()
  const assistantAvatar = useSettings((state) => state.assistantAvatar)
  const name = useAssistantName()
  return (
    <div className={styles.page}>
      <div className={styles.header} data-tauri-drag-region={pageTitleBarDragRegion}>
        <AssistantAvatar
          src={assistantAvatar}
          name={name}
          onClick={() => openAssistantSettings()}
        />
        <div className={styles.assistantName}>{name}</div>
        <IconButton
          size="xl"
          tone="primary"
          icon={<IconNewTopicOutline20 />}
          aria-label={t('newTopic')}
          onClick={() => {
            newTopic()
            showMobileTopic()
          }}
        />
        <PageWindowControls />
      </div>
      <TopicList onOpen={showMobileTopic} />
    </div>
  )
}

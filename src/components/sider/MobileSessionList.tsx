import { useTranslate } from '../../i18n/index.js'
import { showMobileChat } from '../../app/mobileView.js'
import { newChat } from '../../services/chat/store.js'
import { useSettings } from '../../services/settings.js'
import { useAssistantName } from '../assistant/assistantName.js'
import { openAssistantSettings } from '../settings/settingsPageState.js'
import { AssistantAvatar } from '../base/AssistantAvatar.js'
import { IconNewChatOutline20 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { SessionList } from './SessionList.js'
import styles from './MobileSessionList.module.css'

/**
 * 移动端首页：整页会话清单，点条目进入聊天页，新对话也进入聊天页。
 * 标题栏最左是智能助理头像与昵称，点头像进入智能助理设置。
 * 桌面端不使用，桌面侧栏常驻。
 */
export const MobileSessionList = () => {
  const t = useTranslate()
  const assistantAvatar = useSettings((state) => state.assistantAvatar)
  const name = useAssistantName()
  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <AssistantAvatar
          src={assistantAvatar}
          name={name}
          onClick={() => openAssistantSettings()}
        />
        <div className={styles.assistantName}>{name}</div>
        <IconButton
          size="xl"
          tone="primary"
          icon={<IconNewChatOutline20 />}
          aria-label={t('newChat')}
          onClick={() => {
            newChat()
            showMobileChat()
          }}
        />
      </div>
      <SessionList onOpen={showMobileChat} />
    </div>
  )
}

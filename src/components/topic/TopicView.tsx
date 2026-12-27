import clsx from 'clsx'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import type { Topic } from '../../services/topic/types.js'
import { TopicInput } from '../topicInput/TopicInput.js'
import { WorkspaceHint } from '../topicInput/WorkspaceHint.js'
import { MessageList } from '../messages/MessageList.js'
import { MobileHeader } from './MobileHeader.js'
import styles from './TopicView.module.css'

/** 话题页：标题栏（移动端为顶栏）+ 消息列表，输入框吸底 */
export const TopicView = ({
  topic,
  streaming,
  siderCollapsed,
}: {
  topic: Topic
  streaming: boolean
  siderCollapsed: boolean
}) => {
  const t = useTranslate()
  const isMobile = useIsMobile()
  const title = topic.title || t('untitledTopic')
  return (
    <div className={styles.view}>
      {isMobile ? (
        <MobileHeader title={title} />
      ) : (
        <div className={styles.header}>
          <div className={clsx(styles.title, siderCollapsed && styles.withCollapsedSider)}>
            {title}
          </div>
        </div>
      )}
      <MessageList
        topic={topic}
        streaming={streaming}
        footer={
          <div className={styles.inputContainer}>
            <WorkspaceHint scope={topic.fileLink ?? null} />
            <TopicInput topicId={topic.id} />
            <div className={styles.caveat}>{t('contentCaveat')}</div>
          </div>
        }
      />
    </div>
  )
}

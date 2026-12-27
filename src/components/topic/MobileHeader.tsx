import { IconChevronLeftOutline20, IconNewTopicOutline20 } from '../base/icons.js'
import { useTranslate } from '../../i18n/index.js'
import { showMobileList } from '../../app/mobileView.js'
import { newTopic } from '../../services/topic/store.js'
import { IconButton } from '../base/IconButton.js'
import styles from './MobileHeader.module.css'

/** 移动端话题页顶栏：左侧返回话题清单；话题页再显示标题与开启新话题 */
export const MobileHeader = ({ title }: { title?: string }) => {
  const t = useTranslate()
  return (
    <div className={styles.header}>
      <IconButton
        size="xl"
        tone="primary"
        icon={<IconChevronLeftOutline20 />}
        aria-label={t('back')}
        onClick={showMobileList}
      />
      {title === undefined ? null : (
        <>
          <div className={styles.title}>{title}</div>
          <IconButton
            size="xl"
            tone="primary"
            icon={<IconNewTopicOutline20 />}
            aria-label={t('newTopic')}
            onClick={newTopic}
          />
        </>
      )}
    </div>
  )
}

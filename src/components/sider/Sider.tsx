import { useTranslate } from '../../i18n/index.js'
import { IconPanelLeftOutline16, NewTopicIcon } from '../base/icons.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { newTopic } from '../../services/topic/store.js'
import { IconButton } from '../base/IconButton.js'
import { TopicList } from './TopicList.js'
import styles from './Sider.module.css'

/** 桌面侧边栏：名称与收起按钮、开启新话题、按时间分组的话题列表；设置入口在主导航的「我的」 */
export const Sider = () => {
  const t = useTranslate()
  return (
    <div className={styles.sider}>
      <div className={styles.top}>
        <div className={styles.appName}>{t('appName')}</div>
        <IconButton
          size="m"
          icon={<IconPanelLeftOutline16 />}
          tooltip={t('collapseSiderbarButton')}
          tooltipPlacement="bottom"
          onClick={() => setSiderCollapsed(true)}
        />
      </div>
      <button type="button" className={styles.newTopic} onClick={newTopic}>
        <span className={styles.newTopicIcon}>
          <NewTopicIcon />
        </span>
        {t('newTopic')}
      </button>
      <TopicList />
    </div>
  )
}

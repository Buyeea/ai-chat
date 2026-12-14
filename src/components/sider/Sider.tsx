import { useTranslate } from '../../i18n/index.js'
import { IconPanelLeftOutline16, NewChatIcon } from '../base/icons.js'
import { setSiderCollapsed } from '../../services/settings.js'
import { newChat } from '../../services/chat/store.js'
import { IconButton } from '../base/IconButton.js'
import { SessionList } from './SessionList.js'
import styles from './Sider.module.css'

/** 桌面侧边栏：名称与收起按钮、开启新对话、按时间分组的会话列表；设置入口在主导航的「我的」 */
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
      <button type="button" className={styles.newChat} onClick={newChat}>
        <span className={styles.newChatIcon}>
          <NewChatIcon />
        </span>
        {t('newChat')}
      </button>
      <SessionList />
    </div>
  )
}

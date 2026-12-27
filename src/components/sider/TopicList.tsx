import { useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { groupTopics } from '../../services/topic/topicGroups.js'
import { removeTopic, useTopicStore } from '../../services/topic/store.js'
import type { TopicSummary } from '../../services/topic/types.js'
import { Button } from '../base/Button.js'
import { Modal } from '../base/Modal.js'
import { showToast } from '../base/toastState.js'
import { TopicItem } from './TopicItem.js'
import styles from './TopicList.module.css'

/**
 * 话题列表：按时间分组，删除需二次确认。
 * 桌面侧栏与移动端清单页共用，父级提供高度与滚动区域。
 */
export const TopicList = ({ onOpen }: { onOpen?: () => void }) => {
  const t = useTranslate()
  const topics = useTopicStore((state) => state.topics)
  const activeId = useTopicStore((state) => state.activeId)
  const [now, setNow] = useState(Date.now)
  const groups = useMemo(() => groupTopics(topics, now, t), [topics, now, t])
  const [deleting, setDeleting] = useState<TopicSummary | null>(null)
  const [deletePending, setDeletePending] = useState(false)

  // 跨过零点或页面重新可见时刷新分组，避免「今天」里显示昨天的话题
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const refresh = () => {
      clearTimeout(timer)
      const time = Date.now()
      setNow(time)
      const midnight = new Date(time).setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, midnight - time)
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }
    refresh()
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return (
    <>
      <div className={styles.listWrap}>
        <div className={styles.list}>
          {groups.map((group) => (
            <div key={group.key} className={styles.section}>
              <div className={styles.sectionHeader}>{group.label}</div>
              {group.topics.map((topic) => (
                <TopicItem
                  key={topic.id}
                  topic={topic}
                  active={topic.id === activeId}
                  onDelete={() => setDeleting(topic)}
                  onOpen={onOpen}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      {deleting ? (
        <Modal
          title={t('deleteTopicModalContentTitle')}
          onClose={() => {
            if (!deletePending) {
              setDeleting(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={deletePending} onClick={() => setDeleting(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={deletePending}
                onClick={async () => {
                  setDeletePending(true)
                  try {
                    if (await removeTopic(deleting.id)) {
                      setDeleting(null)
                    } else {
                      showToast({ key: 'topicDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setDeletePending(false)
                  }
                }}
              >
                {t('delete')}
              </Button>
            </>
          }
        >
          {t('deleteTopicWithFilesDescription')}
        </Modal>
      ) : null}
    </>
  )
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  prefetchTopic,
  removeTopic,
  renameTopic,
  useTopicStore,
} from '../../services/topic/store.js'
import type { TopicFileLink, TopicSummary } from '../../services/topic/types.js'
import { createFileLink, fileLinkKey, matchesFileLink } from '../../services/files/fileLink.js'
import { useLocalFiles } from '../../services/files/localFiles.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { IconEditOutline16, IconTrashOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { TopicInput } from '../topicInput/TopicInput.js'
import { WorkspaceHint } from '../topicInput/WorkspaceHint.js'
import { MessageList } from '../messages/MessageList.js'
import styles from './FileTopics.module.css'

/** 当前文件上下文对应的关联目标；只在指定条件下关联当前打开的文件，否则关联当前目录 */
export const useFileScopeLink = (includeSelectedFile: boolean): TopicFileLink | null => {
  const locationId = useLocalFiles((state) => state.locationId)
  const path = useLocalFiles((state) => state.path)
  const selectedName = useLocalFiles((state) =>
    includeSelectedFile ? (state.selected?.name ?? null) : null
  )
  return useMemo(
    () => createFileLink(locationId, path, selectedName ?? undefined),
    [locationId, path, selectedName]
  )
}

/** 与当前上下文关联的话题摘要，按最近更新排序（沿用话题列表顺序） */
export const useLinkedTopics = (scope: TopicFileLink | null): TopicSummary[] => {
  const topics = useTopicStore((state) => state.topics)
  return useMemo(
    () => topics.filter((topic) => matchesFileLink(topic.fileLink, scope)),
    [topics, scope]
  )
}

/**
 * 关联话题的选择状态：默认选中最近更新的关联话题；
 * 上下文切换后自动恢复默认；select(null) 表示在当前上下文开启新话题。
 */
export const useFileTopicSelection = (scope: TopicFileLink | null) => {
  const linked = useLinkedTopics(scope)
  const scopeKey = fileLinkKey(scope)
  const [selection, setSelection] = useState<{
    scopeKey: string
    id: string | null | undefined
  }>({ scopeKey, id: undefined })
  const manualId = selection.scopeKey === scopeKey ? selection.id : undefined
  const selectedId =
    manualId === undefined
      ? (linked[0]?.id ?? null)
      : manualId === null
        ? null
        : linked.some((topic) => topic.id === manualId)
          ? manualId
          : (linked[0]?.id ?? null)
  const select = useCallback((id: string | null) => setSelection({ scopeKey, id }), [scopeKey])
  return { linked, selectedId, select }
}

/** 关联话题的删除入口：二次确认后删除话题，行为与话题页话题列表一致 */
export const FileTopicDeleteButton = ({
  topic,
  size = 'xs',
}: {
  topic: TopicSummary | undefined
  size?: 'xs' | 'm' | 'xl'
}) => {
  const t = useTranslate()
  const [target, setTarget] = useState<TopicSummary | null>(null)
  const [pending, setPending] = useState(false)
  if (!topic) {
    return null
  }
  return (
    <>
      <IconButton
        size={size}
        icon={<IconTrashOutline16 />}
        tooltip={t('delete')}
        tooltipPlacement="bottom"
        onClick={() => setTarget(topic)}
      />
      {target ? (
        <Modal
          title={t('deleteTopicModalContentTitle')}
          onClose={() => {
            if (!pending) {
              setTarget(null)
            }
          }}
          footer={
            <>
              <Button variant="outlined" disabled={pending} onClick={() => setTarget(null)}>
                {t('cancel')}
              </Button>
              <Button
                variant="danger"
                disabled={pending}
                onClick={async () => {
                  setPending(true)
                  try {
                    if (await removeTopic(target.id)) {
                      setTarget(null)
                    } else {
                      showToast({ key: 'topicDeleteFailed', type: 'error' })
                    }
                  } finally {
                    setPending(false)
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

/** 关联话题的重命名入口：与话题页话题列表一致，显示铅笔按钮 */
export const FileTopicRenameButton = ({
  topic,
  size = 'xs',
  onRename,
}: {
  topic: TopicSummary | undefined
  size?: 'xs' | 'm' | 'xl'
  onRename: () => void
}) => {
  const t = useTranslate()
  if (!topic) {
    return null
  }
  return (
    <IconButton
      size={size}
      icon={<IconEditOutline16 />}
      tooltip={t('topicItemMenuRenameOption')}
      tooltipPlacement="bottom"
      onClick={onRename}
    />
  )
}

/** 关联话题标题的内联重命名输入框：回车或失焦保存，Esc 取消 */
export const TopicRenameInput = ({
  topic,
  className,
  onDone,
}: {
  topic: TopicSummary
  className: string
  onDone: () => void
}) => {
  const t = useTranslate()
  const displayTitle = topic.title || t('untitledTopic')
  const finish = (title: string) => {
    onDone()
    const trimmed = title.trim()
    if (trimmed && trimmed !== displayTitle) {
      renameTopic(topic.id, trimmed)
    }
  }
  return (
    <input
      className={className}
      defaultValue={displayTitle}
      autoFocus
      onFocus={(event) => event.target.select()}
      onBlur={(event) => finish(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
          finish(event.currentTarget.value)
        } else if (event.key === 'Escape') {
          event.preventDefault()
          onDone()
        }
      }}
    />
  )
}

/** 文件页嵌入的完整话题内容：已有话题显示消息与输入框，无话题或新建时显示输入框 */
export const FileTopicBody = ({
  scope,
  topicId,
  linkedCount,
  onCreated,
}: {
  scope: TopicFileLink | null
  topicId: string | null
  linkedCount: number
  onCreated: (topicId: string) => void
}) => {
  const t = useTranslate()
  const topic = useTopicStore((state) =>
    topicId !== null && Object.hasOwn(state.topicCache, topicId)
      ? state.topicCache[topicId]
      : undefined
  )
  const loadError = useTopicStore((state) =>
    topicId === null ? false : state.topicLoadErrors[topicId] === true
  )
  const streaming = useTopicStore((state) =>
    topicId === null ? false : Object.hasOwn(state.streaming, topicId)
  )

  useEffect(() => {
    if (topicId !== null && !topic && !loadError) {
      prefetchTopic(topicId)
    }
  }, [topicId, topic, loadError])

  if (topicId !== null) {
    if (!topic) {
      return (
        <div className={styles.topicHint}>
          <span>{loadError ? t('topicLoadFailed') : t('topicLoading')}</span>
          {loadError ? (
            <Button variant="outlined" size="s" onClick={() => prefetchTopic(topicId)}>
              {t('retry')}
            </Button>
          ) : null}
        </div>
      )
    }
    return (
      <div className={styles.topicView}>
        <MessageList
          topic={topic}
          streaming={streaming}
          footer={
            <div className={styles.inputArea}>
              <WorkspaceHint scope={scope} />
              <TopicInput topicId={topic.id} autoFocus={false} />
              <div className={styles.caveat}>{t('contentCaveat')}</div>
            </div>
          }
        />
      </div>
    )
  }

  return (
    <div className={styles.topicNew}>
      <div className={styles.topicNewTop}>
        {linkedCount === 0 ? (
          <span className={styles.topicNewHint}>
            {t(scope?.file ? 'filesTopicEmptyFile' : 'filesTopicEmptyFolder')}
          </span>
        ) : null}
      </div>
      <div className={styles.inputArea}>
        <WorkspaceHint scope={scope} />
        <TopicInput topicId={null} fileLink={scope} onCreated={onCreated} autoFocus={false} />
        <div className={styles.caveat}>{t('contentCaveat')}</div>
      </div>
    </div>
  )
}

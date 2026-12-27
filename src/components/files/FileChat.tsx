import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { prefetchSession, removeSession, useChatStore } from '../../services/chat/store.js'
import type { SessionFileLink, SessionSummary } from '../../services/chat/types.js'
import { createFileLink, fileLinkKey, matchesFileLink } from '../../services/files/fileLink.js'
import { useKnowledgeBaseStatus } from '../../services/files/knowledgeBase.js'
import { useLocalFiles } from '../../services/files/localFiles.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { IconTrashOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { MessageList } from '../messages/MessageList.js'
import styles from './FileSessions.module.css'

/** 当前文件上下文对应的关联目标；只在指定条件下关联当前打开的文件，否则关联当前目录 */
export const useFileScopeLink = (includeSelectedFile: boolean): SessionFileLink | null => {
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

/** 与当前上下文关联的会话摘要，按最近更新排序（沿用会话列表顺序） */
export const useLinkedSessions = (scope: SessionFileLink | null): SessionSummary[] => {
  const sessions = useChatStore((state) => state.sessions)
  return useMemo(
    () => sessions.filter((session) => matchesFileLink(session.fileLink, scope)),
    [sessions, scope]
  )
}

/**
 * 关联会话的选择状态：默认选中最近更新的关联会话；
 * 上下文切换后自动恢复默认；select(null) 表示在当前上下文开启新对话。
 */
export const useFileSessionSelection = (scope: SessionFileLink | null) => {
  const linked = useLinkedSessions(scope)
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
        : linked.some((session) => session.id === manualId)
          ? manualId
          : (linked[0]?.id ?? null)
  const select = useCallback((id: string | null) => setSelection({ scopeKey, id }), [scopeKey])
  return { linked, selectedId, select }
}

/** 关联对话的删除入口：二次确认后删除会话，行为与话题页会话列表一致 */
export const FileSessionDeleteButton = ({
  session,
  size = 'xs',
}: {
  session: SessionSummary | undefined
  size?: 'xs' | 'm' | 'xl'
}) => {
  const t = useTranslate()
  const [target, setTarget] = useState<SessionSummary | null>(null)
  const [pending, setPending] = useState(false)
  if (!session) {
    return null
  }
  return (
    <>
      <IconButton
        size={size}
        icon={<IconTrashOutline16 />}
        tooltip={t('delete')}
        tooltipPlacement="bottom"
        onClick={() => setTarget(session)}
      />
      {target ? (
        <Modal
          title={t('deleteSessionModalContentTitle')}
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
                    if (await removeSession(target.id)) {
                      setTarget(null)
                    } else {
                      showToast({ key: 'sessionDeleteFailed', type: 'error' })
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
          {t('deleteSessionWithFilesDescription')}
        </Modal>
      ) : null}
    </>
  )
}

/** 输入框上方提示当前对话自动使用的知识库来源与最近一次构建结果 */
const KnowledgeBaseHint = ({ scope }: { scope: SessionFileLink | null }) => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const status = useKnowledgeBaseStatus((state) =>
    scope ? state.status[fileLinkKey(scope)] : undefined
  )
  if (!scope) {
    return null
  }
  const name = scope.file ?? scope.path.at(-1) ?? rootName
  const label = t(scope.file ? 'filesKnowledgeBaseFile' : 'filesKnowledgeBaseFolder', {
    name: name || t('filesNoLocation'),
  })
  let detail = ''
  if (status) {
    if (status.state === 'unavailable') {
      detail = t('filesKnowledgeBaseUnavailable')
    } else if (status.state === 'empty') {
      detail = t('filesKnowledgeBaseEmpty')
    } else if (status.state === 'partial') {
      detail =
        status.skipped > 0
          ? t('filesKnowledgeBasePartial', { count: status.included, skipped: status.skipped })
          : t('filesKnowledgeBaseTruncated', { count: status.included })
    } else {
      detail = t('filesKnowledgeBaseReady', { count: status.included })
    }
  }
  return (
    <div className={styles.kbHint} title={detail ? `${label} · ${detail}` : label}>
      <span className={styles.kbHintLabel}>{label}</span>
      {detail ? <span className={styles.kbHintDetail}>{detail}</span> : null}
    </div>
  )
}

/** 文件页嵌入的完整对话内容：已有会话显示消息与输入框，无会话或新建时显示输入框 */
export const FileChatBody = ({
  scope,
  sessionId,
  linkedCount,
  onCreated,
}: {
  scope: SessionFileLink | null
  sessionId: string | null
  linkedCount: number
  onCreated: (sessionId: string) => void
}) => {
  const t = useTranslate()
  const session = useChatStore((state) =>
    sessionId !== null && Object.hasOwn(state.sessionCache, sessionId)
      ? state.sessionCache[sessionId]
      : undefined
  )
  const loadError = useChatStore((state) =>
    sessionId === null ? false : state.sessionLoadErrors[sessionId] === true
  )
  const streaming = useChatStore((state) =>
    sessionId === null ? false : Object.hasOwn(state.streaming, sessionId)
  )

  useEffect(() => {
    if (sessionId !== null && !session && !loadError) {
      prefetchSession(sessionId)
    }
  }, [sessionId, session, loadError])

  if (sessionId !== null) {
    if (!session) {
      return (
        <div className={styles.chatHint}>
          <span>{loadError ? t('sessionLoadFailed') : t('sessionLoading')}</span>
          {loadError ? (
            <Button variant="outlined" size="s" onClick={() => prefetchSession(sessionId)}>
              {t('retry')}
            </Button>
          ) : null}
        </div>
      )
    }
    return (
      <div className={styles.chatView}>
        <MessageList
          session={session}
          streaming={streaming}
          footer={
            <div className={styles.inputArea}>
              <KnowledgeBaseHint scope={scope} />
              <ChatInput sessionId={session.id} autoFocus={false} />
              <div className={styles.caveat}>{t('contentCaveat')}</div>
            </div>
          }
        />
      </div>
    )
  }

  return (
    <div className={styles.chatNew}>
      <div className={styles.chatNewTop}>
        {linkedCount === 0 ? (
          <span className={styles.chatNewHint}>
            {t(scope?.file ? 'filesChatEmptyFile' : 'filesChatEmptyFolder')}
          </span>
        ) : null}
      </div>
      <div className={styles.inputArea}>
        <KnowledgeBaseHint scope={scope} />
        <ChatInput sessionId={null} fileLink={scope} onCreated={onCreated} autoFocus={false} />
        <div className={styles.caveat}>{t('contentCaveat')}</div>
      </div>
    </div>
  )
}

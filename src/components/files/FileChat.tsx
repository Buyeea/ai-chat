import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  prefetchSession,
  removeSession,
  renameSession,
  useChatStore,
} from '../../services/chat/store.js'
import type { SessionFileLink, SessionSummary } from '../../services/chat/types.js'
import { createFileLink, fileLinkKey, matchesFileLink } from '../../services/files/fileLink.js'
import { useLocalFiles } from '../../services/files/localFiles.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { Modal } from '../base/Modal.js'
import { IconEditOutline16, IconTrashOutline16 } from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { ChatInput } from '../chatInput/ChatInput.js'
import { WorkspaceHint } from '../chatInput/WorkspaceHint.js'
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

/** 关联对话的重命名入口：与话题页会话列表一致，显示铅笔按钮 */
export const FileSessionRenameButton = ({
  session,
  size = 'xs',
  onRename,
}: {
  session: SessionSummary | undefined
  size?: 'xs' | 'm' | 'xl'
  onRename: () => void
}) => {
  const t = useTranslate()
  if (!session) {
    return null
  }
  return (
    <IconButton
      size={size}
      icon={<IconEditOutline16 />}
      tooltip={t('sessionItemMenuRenameOption')}
      tooltipPlacement="bottom"
      onClick={onRename}
    />
  )
}

/** 关联对话标题的内联重命名输入框：回车或失焦保存，Esc 取消 */
export const SessionRenameInput = ({
  session,
  className,
  onDone,
}: {
  session: SessionSummary
  className: string
  onDone: () => void
}) => {
  const t = useTranslate()
  const displayTitle = session.title || t('untitledChat')
  const finish = (title: string) => {
    onDone()
    const trimmed = title.trim()
    if (trimmed && trimmed !== displayTitle) {
      renameSession(session.id, trimmed)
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
          onDone()
        }
      }}
    />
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
              <WorkspaceHint scope={scope} />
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
        <WorkspaceHint scope={scope} />
        <ChatInput sessionId={null} fileLink={scope} onCreated={onCreated} autoFocus={false} />
        <div className={styles.caveat}>{t('contentCaveat')}</div>
      </div>
    </div>
  )
}

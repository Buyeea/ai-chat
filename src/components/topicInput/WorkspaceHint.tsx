import { useEffect } from 'react'
import { useTranslate } from '../../i18n/index.js'
import type { TopicFileLink } from '../../services/topic/types.js'
import { fileLinkKey } from '../../services/files/fileLink.js'
import { useLocalFiles } from '../../services/files/localFiles.js'
import {
  loadLocalLocationEntries,
  localLocationDisplayName,
  useLocalLocations,
} from '../../services/files/localLocations.js'
import { useWorkspaceStatus } from '../../services/files/workspace.js'
import styles from './WorkspaceHint.module.css'

/** 输入框上方提示当前话题关联的存储位置工作区及其最近一次构建结果 */
export const WorkspaceHint = ({ scope }: { scope: TopicFileLink | null }) => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const locationsLoaded = useLocalLocations((state) => state.loaded)
  const location = useLocalLocations((state) =>
    scope ? state.locations.find((item) => item.locationId === scope.locationId) : undefined
  )
  const status = useWorkspaceStatus((state) =>
    scope ? state.status[fileLinkKey(scope)] : undefined
  )
  useEffect(() => {
    if (scope && !locationsLoaded) {
      void loadLocalLocationEntries().catch(() => undefined)
    }
  }, [scope, locationsLoaded])
  if (!scope) {
    return null
  }
  const name = location ? localLocationDisplayName(location) : rootName
  const agentMode = scope.scope === 'workspace'
  const label = t(agentMode ? 'filesAgentWorkspaceFolder' : 'filesWorkspaceFolder', {
    name: name || t('filesNoLocation'),
  })
  let detail = ''
  if (status) {
    if (status.state === 'unavailable') {
      detail = t('filesWorkspaceUnavailable')
    } else if (agentMode) {
      if (status.state === 'empty') {
        detail = t('filesAgentEmpty')
      } else if (status.state === 'partial') {
        detail = t('filesAgentPartial', { count: status.included, skipped: status.skipped })
      } else {
        detail =
          status.included > 0
            ? t('filesAgentReadyFiles', { count: status.included })
            : t('filesAgentReady')
      }
    } else if (status.state === 'empty') {
      detail = t('filesWorkspaceEmpty')
    } else if (status.state === 'partial') {
      detail =
        status.skipped > 0
          ? t('filesWorkspacePartial', { count: status.included, skipped: status.skipped })
          : t('filesWorkspaceTruncated', { count: status.included })
    } else {
      detail = t('filesWorkspaceReady', { count: status.included })
    }
  }
  return (
    <div className={styles.workspaceHint} title={detail ? `${label} · ${detail}` : label}>
      <span className={styles.workspaceHintLabel}>{label}</span>
      {detail ? <span className={styles.workspaceHintDetail}>{detail}</span> : null}
    </div>
  )
}

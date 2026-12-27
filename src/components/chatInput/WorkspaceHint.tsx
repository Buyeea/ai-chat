import { useTranslate } from '../../i18n/index.js'
import type { SessionFileLink } from '../../services/chat/types.js'
import { fileLinkKey } from '../../services/files/fileLink.js'
import { useLocalFiles } from '../../services/files/localFiles.js'
import { useWorkspaceStatus } from '../../services/files/workspace.js'
import styles from './WorkspaceHint.module.css'

/** 输入框上方提示当前对话关联的工作区或文件及其最近一次构建结果 */
export const WorkspaceHint = ({ scope }: { scope: SessionFileLink | null }) => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const status = useWorkspaceStatus((state) =>
    scope ? state.status[fileLinkKey(scope)] : undefined
  )
  if (!scope) {
    return null
  }
  const name = scope.file ?? scope.path.at(-1) ?? rootName
  const label = t(scope.file ? 'filesWorkspaceFile' : 'filesWorkspaceFolder', {
    name: name || t('filesNoLocation'),
  })
  let detail = ''
  if (status) {
    if (status.state === 'unavailable') {
      detail = t('filesWorkspaceUnavailable')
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

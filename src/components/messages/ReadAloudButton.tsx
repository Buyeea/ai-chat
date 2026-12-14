import { useTranslate } from '../../i18n/index.js'
import { getConversationTtsBackend, getTtsBackend } from '../../services/settings.js'
import {
  describeReadAloudError,
  toggleReadAloud,
  useReadAloud,
} from '../../services/speech/readAloud.js'
import { IconPlayMediaOutline16 } from '../base/icons.js'
import { IconButton } from '../base/IconButton.js'
import { showToast } from '../base/toastState.js'
import { ReadingBars } from './ReadingBars.js'

/** 朗读按钮：未朗读时点击开始，加载中或朗读中点击停止；正文原样提交，由服务端过滤 markdown */
export const ReadAloudButton = ({
  messageId,
  text,
  sessionId,
  modelConfigId,
}: {
  messageId: string
  text: string
  /** 回复所在对话；旧回复没有记录模型卡片时按对话当前模型朗读 */
  sessionId?: string
  /** 该回复使用的模型卡片；朗读按它的朗读服务商（未指定时为该模型的服务商）调用 */
  modelConfigId?: string
}) => {
  const t = useTranslate()
  const status = useReadAloud((state) => (state.messageId === messageId ? state.status : 'idle'))
  return (
    <IconButton
      icon={status === 'idle' ? <IconPlayMediaOutline16 /> : <ReadingBars mode={status} />}
      tooltip={status === 'idle' ? t('ttsPlay') : t('ttsStop')}
      tooltipPlacement="bottom"
      onClick={() => {
        const backend = getTtsBackend(modelConfigId) ?? getConversationTtsBackend(sessionId ?? null)
        if (!backend) {
          showToast({ key: 'modelUnavailable', type: 'error' })
          return
        }
        toggleReadAloud(backend, messageId, text, (error) =>
          showToast(describeReadAloudError(error))
        )
      }}
    />
  )
}

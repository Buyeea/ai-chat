import { useTranslate } from '../../i18n/index.js'
import { useSettings } from '../../services/settings.js'

/** 助理昵称：未设置或只有空白时使用默认名称「智能助理」 */
export const useAssistantName = () => {
  const t = useTranslate()
  const name = useSettings((state) => state.assistantName)
  return name.trim() || t('assistantDefaultName')
}

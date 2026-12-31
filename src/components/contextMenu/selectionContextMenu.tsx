import type { TranslationKey } from '../../i18n/index.js'
import type { MessageContext } from '../../services/topic/types.js'
import { copyText } from '../../utils/clipboard.js'
import {
  IconCopyOutline16,
  IconCutOutline16,
  IconLinkOutline16,
  IconPasteOutline16,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { openContextMenu, type ContextMenuItem } from './contextMenuState.js'
import { addContextToTopic } from './addContext.js'

/**
 * 打开选中文本的右键菜单：预览文档与聊天消息共用。
 * 均提供复制与引用到话题，编辑时（传入剪切、粘贴处理）增加剪切与粘贴。
 */
export const openSelectionContextMenu = ({
  x,
  y,
  text,
  editing = false,
  onCut,
  onPaste,
  addContext,
  t,
}: {
  x: number
  y: number
  text: string
  editing?: boolean
  onCut?: () => void
  onPaste?: () => void
  /** 把选中片段整理成上下文标签 */
  addContext: () => MessageContext
  t: (key: TranslationKey) => string
}) => {
  const items: ContextMenuItem[] = []
  if (editing && onCut) {
    items.push({ key: 'cut', label: t('cut'), icon: <IconCutOutline16 />, onSelect: onCut })
  }
  items.push({
    key: 'copy',
    label: t('copy'),
    icon: <IconCopyOutline16 />,
    onSelect: () => {
      void copyText(text).then((copied) => {
        showToast({ key: copied ? 'copied' : 'copyFailed' })
      })
    },
  })
  if (editing && onPaste) {
    items.push({ key: 'paste', label: t('paste'), icon: <IconPasteOutline16 />, onSelect: onPaste })
  }
  items.push({
    key: 'add-context',
    label: t('addToTopicContext'),
    icon: <IconLinkOutline16 />,
    onSelect: () => addContextToTopic(addContext),
  })
  openContextMenu(x, y, items)
}

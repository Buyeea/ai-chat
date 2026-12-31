import type { TranslationKey } from '../../i18n/index.js'
import { useLocalFiles } from '../../services/files/localFiles.js'
import { fileSelectionContext } from '../../services/topic/context.js'
import { copyText } from '../../utils/clipboard.js'
import {
  IconCopyOutline16,
  IconCutOutline16,
  IconLinkOutline16,
  IconPasteOutline16,
} from '../base/icons.js'
import { showToast } from '../base/toastState.js'
import { openContextMenu } from '../contextMenu/contextMenuState.js'
import { addContextToTopic } from '../contextMenu/addContext.js'

/** 打开选中文本的右键菜单：预览提供复制与引用到话题，编辑时增加剪切与粘贴 */
export const openSelectionContextMenu = ({
  x,
  y,
  fileName,
  text,
  editing,
  onCut,
  onPaste,
  t,
}: {
  x: number
  y: number
  fileName: string
  text: string
  editing: boolean
  onCut: () => void
  onPaste: () => void
  t: (key: TranslationKey) => string
}) => {
  openContextMenu(x, y, [
    ...(editing
      ? [{ key: 'cut', label: t('cut'), icon: <IconCutOutline16 />, onSelect: onCut }]
      : []),
    {
      key: 'copy',
      label: t('copy'),
      icon: <IconCopyOutline16 />,
      onSelect: () => {
        void copyText(text).then((copied) => {
          showToast({ key: copied ? 'copied' : 'copyFailed' })
        })
      },
    },
    ...(editing
      ? [{ key: 'paste', label: t('paste'), icon: <IconPasteOutline16 />, onSelect: onPaste }]
      : []),
    {
      key: 'add-context',
      label: t('addToTopicContext'),
      icon: <IconLinkOutline16 />,
      onSelect: () =>
        addContextToTopic(() =>
          fileSelectionContext(fileName, useLocalFiles.getState().path, text)
        ),
    },
  ])
}

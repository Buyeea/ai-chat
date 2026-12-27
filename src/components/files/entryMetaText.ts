import type { TranslationKey, TranslationParams } from '../../i18n/index.js'
import { formatSize } from '../../services/attachments.js'
import type { FileEntry } from '../../services/files/types.js'
import { formatDateTime } from '../../utils/format.js'

type Translate = (key: TranslationKey, params?: TranslationParams) => string

/** 列表项副标题：文件夹为「项数 · 记录时间」，文件为「大小 · 修改时间」 */
export const getEntryMetaText = (entry: FileEntry, t: Translate): string => {
  const time = entry.modifiedAt === undefined ? '' : (formatDateTime(entry.modifiedAt) ?? '')
  if (entry.kind === 'directory') {
    const count =
      entry.childCount === undefined ? '' : t('filesItemCount', { count: entry.childCount })
    return [count, time].filter(Boolean).join(' · ')
  }
  const size = entry.size === undefined ? '' : formatSize(entry.size)
  return [size, time].filter(Boolean).join(' · ')
}

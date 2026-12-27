import { useTranslate } from '../../i18n/index.js'
import {
  downloadLocalEntry,
  openFileDialog,
  openFileDirectory,
  selectLocalFile,
  useLocalFiles,
} from '../../services/files/localFiles.js'
import type { FileEntry } from '../../services/files/types.js'
import { IconButton } from '../base/IconButton.js'
import { Menu, type MenuOption } from '../base/Menu.js'
import { showToast } from '../base/toastState.js'
import {
  IconBrowseOutline16,
  IconCopyOutline16,
  IconDownloadOutline16,
  IconEditOutline16,
  IconEllipsisOutline16,
  IconFolderOutline20,
  IconMoveOutline16,
  IconPlayMediaOutline16,
  IconTrashOutline16,
} from '../base/icons.js'

/** 列表项右侧「...」菜单：预览/打开、下载、重命名、移动、复制、详情、删除 */
export const FileEntryMenu = ({ entry }: { entry: FileEntry }) => {
  const t = useTranslate()
  const writable = useLocalFiles((state) => state.writable)

  const download = () => {
    void downloadLocalEntry(entry).then((error) => {
      if (error) {
        showToast({ ...error, type: 'error' })
      }
    })
  }

  const writeOptions: MenuOption[] = writable
    ? [
        {
          key: 'rename',
          label: t('filesRename'),
          icon: <IconEditOutline16 />,
          onSelect: () => openFileDialog({ type: 'rename', entry }),
        },
        {
          key: 'move',
          label: t('filesMove'),
          icon: <IconMoveOutline16 />,
          onSelect: () => openFileDialog({ type: 'move', entries: [entry] }),
        },
        {
          key: 'copy',
          label: t('filesCopy'),
          icon: <IconCopyOutline16 />,
          onSelect: () => openFileDialog({ type: 'copy', entries: [entry] }),
        },
      ]
    : []

  const options: MenuOption[] = [
    {
      key: 'open',
      label: t(entry.kind === 'directory' ? 'filesOpen' : 'filesPreview'),
      icon: entry.kind === 'directory' ? <IconFolderOutline20 /> : <IconPlayMediaOutline16 />,
      onSelect: () => {
        if (entry.kind === 'directory') {
          openFileDirectory(entry)
        } else {
          selectLocalFile(entry)
        }
      },
    },
    ...(entry.kind === 'file'
      ? [
          {
            key: 'download',
            label: t('filesDownload'),
            icon: <IconDownloadOutline16 />,
            onSelect: download,
          },
        ]
      : []),
    ...writeOptions,
    {
      key: 'details',
      label: t('filesDetails'),
      icon: <IconBrowseOutline16 />,
      onSelect: () => openFileDialog({ type: 'details', entry }),
    },
    ...(writable
      ? [
          {
            key: 'delete',
            label: t('delete'),
            icon: <IconTrashOutline16 />,
            danger: true,
            onSelect: () => openFileDialog({ type: 'delete', entries: [entry] }),
          },
        ]
      : []),
  ]

  return (
    <Menu options={options} align="end">
      {({ toggle }) => (
        <IconButton
          icon={<IconEllipsisOutline16 />}
          aria-label={t('more')}
          onClick={(event) => {
            event.stopPropagation()
            toggle()
          }}
        />
      )}
    </Menu>
  )
}

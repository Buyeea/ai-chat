import { useTranslate } from '../../i18n/index.js'
import {
  downloadLocalEntry,
  ensureFileDirectoryPath,
  openFileDialog,
  openFileDirectory,
  selectLocalFile,
  useLocalFiles,
} from '../../services/files/localFiles.js'
import type { FileEntry } from '../../services/files/types.js'
import { fileEntryContext } from '../../services/topic/context.js'
import { IconButton } from '../base/IconButton.js'
import { Menu, type MenuOption } from '../base/Menu.js'
import { showToast } from '../base/toastState.js'
import { addContextToTopic } from '../contextMenu/addContext.js'
import {
  IconBrowseOutline16,
  IconCopyOutline16,
  IconDownloadOutline16,
  IconEditOutline16,
  IconEllipsisOutline16,
  IconFolderOutline20,
  IconLinkOutline16,
  IconMoveOutline16,
  IconPlayMediaOutline16,
  IconTrashOutline16,
} from '../base/icons.js'

/** 列表项右侧「...」菜单：预览/打开、下载、重命名、移动、复制、详情、删除 */
export const FileEntryMenu = ({
  entry,
  parentPath,
  showReference,
}: {
  entry: FileEntry
  /** 树形目录中节点所在目录的相对路径；提供时先切换到该目录再执行操作 */
  parentPath?: string[]
  /** 文件栏目录的三点菜单中提供「引用到话题」 */
  showReference?: boolean
}) => {
  const t = useTranslate()
  const writable = useLocalFiles((state) => state.writable)

  const runInParent = (action: () => void) => {
    if (!parentPath) {
      action()
      return
    }
    void ensureFileDirectoryPath(parentPath).then((ready) => {
      if (ready) {
        action()
      }
    })
  }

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
          onSelect: () => runInParent(() => openFileDialog({ type: 'rename', entry })),
        },
        {
          key: 'move',
          label: t('filesMove'),
          icon: <IconMoveOutline16 />,
          onSelect: () => runInParent(() => openFileDialog({ type: 'move', entries: [entry] })),
        },
        {
          key: 'copy',
          label: t('filesCopy'),
          icon: <IconCopyOutline16 />,
          onSelect: () => runInParent(() => openFileDialog({ type: 'copy', entries: [entry] })),
        },
      ]
    : []

  const options: MenuOption[] = [
    {
      key: 'open',
      label: t(entry.kind === 'directory' ? 'filesOpen' : 'filesPreview'),
      icon: entry.kind === 'directory' ? <IconFolderOutline20 /> : <IconPlayMediaOutline16 />,
      onSelect: () =>
        runInParent(() => {
          if (entry.kind === 'directory') {
            openFileDirectory(entry)
          } else {
            selectLocalFile(entry)
          }
        }),
    },
    ...(showReference && entry.kind === 'directory'
      ? [
          {
            key: 'reference',
            label: t('addToTopicContext'),
            icon: <IconLinkOutline16 />,
            onSelect: () =>
              addContextToTopic(() =>
                fileEntryContext(entry, parentPath ?? useLocalFiles.getState().path)
              ),
          },
        ]
      : []),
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
      onSelect: () => runInParent(() => openFileDialog({ type: 'details', entry })),
    },
    ...(writable
      ? [
          {
            key: 'delete',
            label: t('delete'),
            icon: <IconTrashOutline16 />,
            danger: true,
            onSelect: () => runInParent(() => openFileDialog({ type: 'delete', entries: [entry] })),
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

import clsx from 'clsx'
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { getExtension } from '../../services/attachments.js'
import {
  ensureFileDirectoryPath,
  selectLocalFile,
  useLocalFiles,
} from '../../services/files/localFiles.js'
import {
  expandTreeDirectory,
  refreshFileTree,
  revealTreePath,
  ROOT_TREE_KEY,
  syncFileTree,
  toggleTreeDirectory,
  treePathKey,
  useFileTree,
} from '../../services/files/fileTree.js'
import type { FileEntry } from '../../services/files/types.js'
import { fileEntryContext } from '../../services/topic/context.js'
import { IconChevronRightOutline14, IconFolderOutline20 } from '../base/icons.js'
import { openAddContextMenu } from '../contextMenu/addContext.js'
import { FileEntryMenu } from './FileEntryMenu.js'
import { FileIcon } from './FileIcon.js'
import styles from './FileTree.module.css'

/** 桌面文件栏的目录树：存储位置根目录为顶层，文件夹按需展开读取，文件为叶子节点 */
export const FileTree = () => {
  const t = useTranslate()
  const rootName = useLocalFiles((state) => state.rootName)
  const locationId = useLocalFiles((state) => state.locationId)
  const path = useLocalFiles((state) => state.path)
  const selected = useLocalFiles((state) => state.selected)
  const expanded = useFileTree((state) => state.expanded)
  const nodes = useFileTree((state) => state.nodes)
  const treeRef = useRef<HTMLDivElement>(null)
  const pathKey = treePathKey(path)

  // 切换存储位置时重建目录树；同一位置重新进入时刷新已展开节点，避免操作后缓存过期
  useEffect(() => {
    const reset = useFileTree.getState().locationId !== locationId
    void syncFileTree(locationId).then(() => {
      if (!reset) {
        return refreshFileTree()
      }
      return undefined
    })
  }, [locationId])

  // 当前目录变化时展开并加载其上级目录，保证当前节点在树中可见
  useEffect(() => {
    void revealTreePath(pathKey ? pathKey.split('/') : [])
  }, [locationId, pathKey])

  // 文件操作完成后刷新所有已展开的目录节点
  useEffect(
    () =>
      useLocalFiles.subscribe((state, previous) => {
        if (previous.busy && !state.busy) {
          void refreshFileTree()
        }
      }),
    []
  )

  // 当前目录节点变化后滚动到可见区域
  useEffect(() => {
    const active = treeRef.current?.querySelector<HTMLElement>('[data-tree-active="true"]')
    active?.scrollIntoView({ block: 'nearest' })
  }, [pathKey, locationId])

  const openFolder = (targetPath: string[]) => {
    void Promise.all([expandTreeDirectory(targetPath), ensureFileDirectoryPath(targetPath)]).catch(
      () => undefined
    )
  }

  const openFile = async (entry: FileEntry, parentPath: string[]) => {
    const ready = await ensureFileDirectoryPath(parentPath)
    if (ready) {
      selectLocalFile(entry)
    }
  }

  const onEntryContextMenu = (
    event: Parameters<typeof openAddContextMenu>[0],
    entry: FileEntry,
    parentPath: string[]
  ) => {
    openAddContextMenu(event, async () => {
      await ensureFileDirectoryPath(parentPath)
      return fileEntryContext(entry, parentPath)
    })
  }

  const renderHint = (depth: number, text: string) => (
    <div className={styles.hint} style={{ paddingLeft: depth * 14 + 26 }}>
      {text}
    </div>
  )

  const renderEntries = (entries: FileEntry[], parentPath: string[], depth: number): ReactNode[] =>
    entries.map((entry) => {
      const entryPath = [...parentPath, entry.name]
      const key = treePathKey(entryPath)
      if (entry.kind === 'directory') {
        const isExpanded = Boolean(expanded[key])
        const node = nodes[key]
        const active = pathKey === key
        return (
          <div key={key} className={styles.branch} role="treeitem" aria-expanded={isExpanded}>
            <div
              className={clsx(styles.row, active && styles.rowActive)}
              style={{ paddingLeft: depth * 14 }}
              data-tree-active={active ? 'true' : undefined}
              onContextMenu={(event) => onEntryContextMenu(event, entry, parentPath)}
            >
              <button
                type="button"
                className={styles.toggle}
                aria-label={entry.name}
                aria-expanded={isExpanded}
                onClick={() => void toggleTreeDirectory(entryPath)}
              >
                <span className={clsx(styles.chevron, isExpanded && styles.chevronOpen)}>
                  <IconChevronRightOutline14 />
                </span>
              </button>
              <button
                type="button"
                className={styles.main}
                title={entry.name}
                onClick={() => openFolder(entryPath)}
              >
                <span className={clsx(styles.icon, styles.folderIcon)}>
                  <IconFolderOutline20 />
                </span>
                <span className={styles.name}>{entry.name}</span>
              </button>
              <span className={styles.menu}>
                <FileEntryMenu entry={entry} parentPath={parentPath} showReference />
              </span>
            </div>
            {isExpanded ? renderChildren(node, entryPath, depth + 1) : null}
          </div>
        )
      }
      const active = pathKey === treePathKey(parentPath) && selected?.name === entry.name
      return (
        <div
          key={key}
          className={clsx(styles.row, active && styles.rowActive)}
          style={{ paddingLeft: depth * 14 }}
          role="treeitem"
          data-tree-active={active ? 'true' : undefined}
          onContextMenu={(event) => onEntryContextMenu(event, entry, parentPath)}
        >
          <span className={styles.toggleSpacer} />
          <button
            type="button"
            className={styles.main}
            title={entry.name}
            onClick={() => void openFile(entry, parentPath)}
          >
            <span className={styles.icon}>
              <FileIcon ext={getExtension(entry.name)} />
            </span>
            <span className={styles.name}>{entry.name}</span>
          </button>
          <span className={styles.menu}>
            <FileEntryMenu entry={entry} parentPath={parentPath} />
          </span>
        </div>
      )
    })

  const renderChildren = (
    node: (typeof nodes)[string] | undefined,
    parentPath: string[],
    depth: number
  ) => {
    if (!node || (node.loading && !node.loaded)) {
      return renderHint(depth, t('filesLoading'))
    }
    if (node.entries.length === 0) {
      return renderHint(depth, t('filesEmptyFolder'))
    }
    return renderEntries(node.entries, parentPath, depth)
  }

  const rootExpanded = expanded[ROOT_TREE_KEY] !== false
  const rootNode = nodes[ROOT_TREE_KEY]
  const rootActive = path.length === 0

  return (
    <div ref={treeRef} className={styles.tree} role="tree" aria-label={rootName}>
      <div
        className={clsx(styles.row, rootActive && styles.rowActive)}
        role="treeitem"
        aria-expanded={rootExpanded}
        data-tree-active={rootActive ? 'true' : undefined}
      >
        <button
          type="button"
          className={styles.toggle}
          aria-label={rootName}
          aria-expanded={rootExpanded}
          onClick={() => void toggleTreeDirectory([])}
        >
          <span className={clsx(styles.chevron, rootExpanded && styles.chevronOpen)}>
            <IconChevronRightOutline14 />
          </span>
        </button>
        <button
          type="button"
          className={styles.main}
          title={rootName}
          onClick={() => void ensureFileDirectoryPath([])}
        >
          <span className={clsx(styles.icon, styles.folderIcon)}>
            <IconFolderOutline20 />
          </span>
          <span className={styles.name}>{rootName}</span>
        </button>
      </div>
      {rootExpanded ? renderChildren(rootNode, [], 1) : null}
    </div>
  )
}

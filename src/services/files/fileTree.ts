import { create } from 'zustand'
import { listLocalDirectory } from './localFiles.js'
import type { FileEntry } from './types.js'

/** 树根节点（存储位置根目录）的路径键 */
export const ROOT_TREE_KEY = ''

/** 目录路径在树缓存中的键：文件名不含 /，可直接拼接 */
export const treePathKey = (path: string[]) => path.join('/')

type TreeNodeState = {
  entries: FileEntry[]
  /** 是否已成功读取过一次子项 */
  loaded: boolean
  loading: boolean
}

type FileTreeState = {
  /** 当前树所属的本地位置 ID，切换存储位置时重置 */
  locationId: string
  /** 已展开目录的路径键 */
  expanded: Record<string, boolean>
  /** 各目录已读取的子项缓存 */
  nodes: Record<string, TreeNodeState>
}

export const useFileTree = create<FileTreeState>(() => ({
  locationId: '',
  expanded: { [ROOT_TREE_KEY]: true },
  nodes: {},
}))

/** 位置切换代数：异步读取返回时代数变化则丢弃结果 */
let generation = 0
let tokenSeq = 0
/** 每个目录最近一次读取令牌，用于丢弃旧的重复请求 */
const loadingTokens = new Map<string, number>()

/** 重置目录树缓存并默认展开根目录 */
export const resetFileTree = (locationId: string) => {
  generation += 1
  loadingTokens.clear()
  useFileTree.setState({
    locationId,
    expanded: { [ROOT_TREE_KEY]: true },
    nodes: {},
  })
}

/** 读取指定目录的直接子项；fresh 为真时即使已缓存也重新读取 */
export const loadTreeDirectory = async (path: string[], fresh = false): Promise<void> => {
  const key = treePathKey(path)
  const state = useFileTree.getState()
  const node = state.nodes[key]
  if (!fresh && (node?.loaded || node?.loading)) {
    return
  }
  const currentGeneration = generation
  const token = ++tokenSeq
  loadingTokens.set(key, token)
  useFileTree.setState((current) => ({
    nodes: {
      ...current.nodes,
      [key]: {
        entries: node?.entries ?? [],
        loaded: node?.loaded ?? false,
        loading: true,
      },
    },
  }))
  const entries = await listLocalDirectory(path)
  if (currentGeneration !== generation || loadingTokens.get(key) !== token) {
    return
  }
  loadingTokens.delete(key)
  useFileTree.setState((current) => ({
    nodes: {
      ...current.nodes,
      [key]: {
        entries: entries ?? [],
        loaded: entries !== null,
        loading: false,
      },
    },
  }))
}

/** 切换目录展开状态：折叠直接收起，展开时强制刷新子项 */
export const toggleTreeDirectory = async (path: string[]): Promise<void> => {
  const key = treePathKey(path)
  const wasExpanded = Boolean(useFileTree.getState().expanded[key])
  if (wasExpanded) {
    useFileTree.setState((state) => ({
      expanded: { ...state.expanded, [key]: false },
    }))
    return
  }
  useFileTree.setState((state) => ({
    expanded: { ...state.expanded, [key]: true },
  }))
  await loadTreeDirectory(path, true)
}

/** 展开指定目录并按需读取子项；用于点击目录或定位当前目录 */
export const expandTreeDirectory = async (path: string[], fresh = false): Promise<void> => {
  const key = treePathKey(path)
  const wasExpanded = Boolean(useFileTree.getState().expanded[key])
  if (!wasExpanded) {
    useFileTree.setState((state) => ({
      expanded: { ...state.expanded, [key]: true },
    }))
  }
  const node = useFileTree.getState().nodes[key]
  await loadTreeDirectory(path, fresh || (!wasExpanded && Boolean(node?.loaded)))
}

/** 确保当前目录的所有上级目录都已展开并加载，使当前目录节点在树中可见 */
export const revealTreePath = async (path: string[]): Promise<void> => {
  for (let depth = 0; depth < path.length; depth += 1) {
    const prefix = path.slice(0, depth)
    const key = treePathKey(prefix)
    if (!useFileTree.getState().expanded[key]) {
      useFileTree.setState((state) => ({
        expanded: { ...state.expanded, [key]: true },
      }))
    }
    const node = useFileTree.getState().nodes[key]
    if (!node?.loaded && !node?.loading) {
      await loadTreeDirectory(prefix)
    }
  }
}

/** 同步目录树所属位置：切换位置时重置并读取根目录，已加载时按需补读根目录 */
export const syncFileTree = async (locationId: string): Promise<void> => {
  const state = useFileTree.getState()
  if (state.locationId !== locationId) {
    resetFileTree(locationId)
    await loadTreeDirectory([], true)
    return
  }
  const root = state.nodes[ROOT_TREE_KEY]
  if (!root?.loaded && !root?.loading) {
    await loadTreeDirectory([])
  }
}

/** 重新读取所有已展开目录的子项（文件操作完成后刷新树结构） */
export const refreshFileTree = async (): Promise<void> => {
  const { expanded, nodes } = useFileTree.getState()
  const paths = Object.keys(expanded)
    .filter((key) => expanded[key] && !nodes[key]?.loading)
    .map((key) => (key === ROOT_TREE_KEY ? [] : key.split('/')))
  await Promise.all(paths.map((path) => loadTreeDirectory(path, true)))
}

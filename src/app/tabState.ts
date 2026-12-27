import { create } from 'zustand'

/**
 * 主导航：话题（话题）、文件、发现、我的（设置）。
 * 桌面端为最左侧竖栏，移动端为底部栏；只存在内存里，刷新后回到话题。
 */
export type Tab = 'home' | 'files' | 'discover' | 'mine'

const store = create<{ tab: Tab }>(() => ({ tab: 'home' }))

export const useTab = () => store((state) => state.tab)

export const getTab = () => store.getState().tab

export const setTab = (tab: Tab) => store.setState({ tab })

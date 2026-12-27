import { create } from 'zustand'

/** 移动端文件页话题抽屉的打开状态；提到全局以便添加输入框上下文后自动打开抽屉显示输入框 */
const store = create<{ open: boolean }>(() => ({ open: false }))

export const useFileTopicDrawerOpen = () => store((state) => state.open)
export const openFileTopicDrawer = () => store.setState({ open: true })
export const closeFileTopicDrawer = () => store.setState({ open: false })

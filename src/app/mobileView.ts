import { create } from 'zustand'

/**
 * 移动端页面：首页是会话清单，点会话或新对话才进入聊天页。
 * 桌面端不使用，侧栏与聊天页同时可见。
 */
type MobileView = 'list' | 'chat'

const store = create<{ view: MobileView }>(() => ({ view: 'list' }))

export const useMobileView = () => store((state) => state.view)

export const showMobileChat = () => store.setState({ view: 'chat' })

export const showMobileList = () => store.setState({ view: 'list' })

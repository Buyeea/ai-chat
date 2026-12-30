import { create } from 'zustand'

/**
 * 移动端页面：首页是话题清单，点话题或新话题才进入话题页。
 * 桌面端不使用，侧栏与话题页同时可见。
 */
type MobileView = 'list' | 'topic'

const store = create<{ view: MobileView }>(() => ({ view: 'list' }))

export const useMobileView = () => store((state) => state.view)

/** 同步读取当前移动端页面（事件回调中使用） */
export const getMobileView = () => store.getState().view

export const showMobileTopic = () => store.setState({ view: 'topic' })

export const showMobileList = () => store.setState({ view: 'list' })

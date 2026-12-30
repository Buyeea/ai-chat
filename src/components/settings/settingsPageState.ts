import { create } from 'zustand'
import { setTab } from '../../app/tabState.js'
import { getTopicModel, getModelBackend } from '../../services/settings.js'

/** 「我的」页的分组：通用设置 / 数据管理 */
export type MineSection = 'general' | 'data'

/** 智能助理设置页的分组：智能助理模板 / 自定义模型（服务商与模型合并在一页） */
export type AssistantSection = 'template' | 'models'

/** 设置入口接受的任意分组 */
export type SettingsSection = MineSection | AssistantSection

/**
 * mine / assistant 为各自页面当前打开的分组，null 表示停在该页的卡片入口。
 * assistantOpen 控制智能助理设置整页是否显示，它不是主导航的一个 tab。
 */
const store = create<{
  mine: MineSection | null
  assistant: AssistantSection | null
  assistantOpen: boolean
}>(() => ({ mine: null, assistant: null, assistantOpen: false }))

export const useMineSection = () => store((state) => state.mine)

export const useAssistantSection = () => store((state) => state.assistant)

export const useAssistantSettingsOpen = () => store((state) => state.assistantOpen)

/** 同步读取「我的」当前分组（返回键等事件回调中使用） */
export const getMineSection = () => store.getState().mine

/** 同步读取智能助理设置页是否打开（返回键等事件回调中使用） */
export const getAssistantSettingsOpen = () => store.getState().assistantOpen

export const setMineSection = (section: MineSection | null) => store.setState({ mine: section })

export const setAssistantSection = (section: AssistantSection | null) =>
  store.setState({ assistant: section })

/** 判断是否为智能助理设置页的合法分组，避免把事件对象等无关值存进来 */
const isAssistantSection = (value: unknown): value is AssistantSection =>
  value === 'template' || value === 'models'

/** 打开智能助理设置整页；不传分组时停在卡片入口 */
export const openAssistantSettings = (section: AssistantSection | null = null) => {
  store.setState({ assistant: isAssistantSection(section) ? section : null, assistantOpen: true })
}

/** 关闭智能助理设置页，回到打开前的页面 */
export const closeAssistantSettings = () =>
  store.setState({ assistantOpen: false, assistant: null })

/** 打开设置分组：通用与数据在「我的」，模板与自定义模型在智能助理设置 */
export const openSettings = (section: SettingsSection) => {
  if (section === 'general' || section === 'data') {
    store.setState({ mine: section })
    setTab('mine')
    return
  }
  openAssistantSettings(section)
}

/**
 * 话题当前可用的模型后端：没有可用模型时打开「自定义模型」分组，返回 null 表示不能发起请求。
 */
export const ensureTopicBackend = (topicId: string | null) => {
  const model = getTopicModel(topicId)
  const backend = model ? getModelBackend(model.id) : null
  if (backend) {
    return backend
  }
  openSettings('models')
  return null
}

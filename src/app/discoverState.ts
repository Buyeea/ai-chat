import { create } from 'zustand'

/** 发现页当前子视图：我启用的功能、全部功能或打开的知识库小应用 */
export type DiscoverRoute = 'enabled' | 'all' | 'knowledge'

type DiscoverRouteState = {
  route: DiscoverRoute
}

export const useDiscoverRoute = create<DiscoverRouteState>(() => ({ route: 'enabled' }))

export const getDiscoverRoute = (): DiscoverRoute => useDiscoverRoute.getState().route

export const setDiscoverRoute = (route: DiscoverRoute) => {
  useDiscoverRoute.setState({ route })
}

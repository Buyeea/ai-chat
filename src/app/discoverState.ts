import { create } from 'zustand'

/** 发现页当前子视图：我启用的功能或全部功能 */
export type DiscoverRoute = 'enabled' | 'all'

type DiscoverRouteState = {
  route: DiscoverRoute
}

export const useDiscoverRoute = create<DiscoverRouteState>(() => ({ route: 'enabled' }))

export const getDiscoverRoute = (): DiscoverRoute => useDiscoverRoute.getState().route

export const setDiscoverRoute = (route: DiscoverRoute) => {
  useDiscoverRoute.setState({ route })
}

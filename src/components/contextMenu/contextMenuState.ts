import type { ReactNode } from 'react'
import { create } from 'zustand'

export type ContextMenuItem = {
  key: string
  label: string
  icon?: ReactNode
  danger?: boolean
  onSelect: () => void
}

export type ContextMenuState = {
  x: number
  y: number
  items: ContextMenuItem[]
} | null

export const useContextMenuStore = create<{
  menu: ContextMenuState
  show: (x: number, y: number, items: ContextMenuItem[]) => void
  close: () => void
}>((set) => ({
  menu: null,
  show: (x, y, items) => set({ menu: { x, y, items } }),
  close: () => set({ menu: null }),
}))

export const openContextMenu = (x: number, y: number, items: ContextMenuItem[]) =>
  useContextMenuStore.getState().show(x, y, items)

export const closeContextMenu = () => useContextMenuStore.setState({ menu: null })

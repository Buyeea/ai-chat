/** 话题附件原件：所有引用同一 id 的消息共用一份 */
export type StoredFile = {
  id: string
  blob: Blob
}

/** 本地存储失败不打断话题，只在控制台留痕 */
export const reportStorageError = (action: string) => (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error(`[storage] ${action} failed`, error)
}

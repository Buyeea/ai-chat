/** 编辑态标题栏展示的保存状态 */
export type EditSaveStatus = 'saving' | 'unsaved' | 'saved'

/** 停止输入后自动保存的延迟（毫秒） */
export const AUTO_SAVE_DELAY_MS = 1000

/** 根据草稿、文件中已保存的内容与是否正在保存推导保存状态 */
export const editSaveStatus = (draft: string, base: string, saving: boolean): EditSaveStatus =>
  saving ? 'saving' : draft === base ? 'saved' : 'unsaved'

/** 保存队列：同一时间只执行一个保存任务，执行期间的新任务按目标合并并保留最新一份 */
export type SaveQueue<Job> = {
  running: boolean
  pending: Job[]
}

export const createSaveQueue = <Job>(): SaveQueue<Job> => ({ running: false, pending: [] })

/**
 * 提交保存任务：队列空闲时返回应立即执行的任务；
 * 队列忙碌时暂存为待执行任务（同一目标只保留最新一份）并返回 null。
 */
export const enqueueSave = <Job>(
  queue: SaveQueue<Job>,
  job: Job,
  isSameTarget: (left: Job, right: Job) => boolean
): Job | null => {
  if (queue.running) {
    const index = queue.pending.findIndex((item) => isSameTarget(item, job))
    if (index >= 0) {
      queue.pending.splice(index, 1)
    }
    queue.pending.push(job)
    return null
  }
  queue.running = true
  return job
}

/** 当前保存任务结束：有待执行任务时返回下一个任务继续执行，否则结束运行并返回 null */
export const finishSave = <Job>(queue: SaveQueue<Job>): Job | null => {
  const next = queue.pending.shift() ?? null
  if (!next) {
    queue.running = false
  }
  return next
}

/** 保存失败：清空待执行任务并结束运行，避免对同一错误反复重试 */
export const abortSaveQueue = <Job>(queue: SaveQueue<Job>): void => {
  queue.pending.length = 0
  queue.running = false
}

import { translate } from '../../i18n/index.js'
import { monthKey } from '../../utils/format.js'
import type { TopicSummary } from './types.js'

const DAY = 86_400_000

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0)

/** 分组：今天 / 昨天 / 7 天内 / 30 天内 / 按月 */
export const groupTopics = (topics: TopicSummary[], now: number, t = translate) => {
  const groups: { key: string; label: string; topics: TopicSummary[] }[] = []
  for (const topic of topics) {
    const diff = Math.floor((now - startOfDay(topic.updatedAt)) / DAY)
    const key =
      diff <= 0
        ? 'topicHistoryTimelineLabelToday'
        : diff <= 1
          ? 'topicHistoryTimelineLabelYesterday'
          : diff < 7
            ? 'topicHistoryTimelineLabel7days'
            : diff < 30
              ? 'topicHistoryTimelineLabel30days'
              : null
    const groupKey = key ?? monthKey(topic.updatedAt) ?? ''
    const last = groups.at(-1)
    if (last?.key === groupKey) {
      last.topics.push(topic)
    } else {
      groups.push({ key: groupKey, label: key ? t(key) : groupKey, topics: [topic] })
    }
  }
  return groups
}

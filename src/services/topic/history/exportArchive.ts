import * as db from '../db.js'
import type { Topic } from '../types.js'
import { EXPORT_FORMAT_VERSION, type Manifest, type TopicIndexEntry } from './format.js'
import { INDEX_PATH, MANIFEST_PATH, imagePath, topicPath } from './paths.js'
import { toIndexEntry, toTopicFile } from './toArchive.js'
import { writeArchive } from './zipWriter.js'

const json = (value: unknown) => new Blob([JSON.stringify(value)], { type: 'application/json' })

/**
 * 按导出格式生成 ZIP：manifest → 全部话题 JSON → index → 全部图片。没有账号信息，不写 user.json。
 * 只写出本地有原件的图片，每个话题目录各写一份；其他附件只有元数据。
 */
export const exportArchive = async (
  topics: Iterable<Topic> | AsyncIterable<Topic>
): Promise<Blob> => {
  const manifest: Manifest = { export_format_version: EXPORT_FORMAT_VERSION }
  const entries = [{ name: MANIFEST_PATH, blob: json(manifest) }]
  const imageEntries: { name: string; blob: Blob }[] = []
  const index: TopicIndexEntry[] = []
  const originals = new Map<string, Blob | undefined>()
  for await (const topic of topics) {
    for (const message of topic.messages) {
      if (message.role === 'user') {
        for (const file of message.files) {
          if (file.isImage && !originals.has(file.id)) {
            originals.set(file.id, await db.loadFile(file.id))
          }
        }
      }
    }
    const images = new Map<string, Blob>()
    const data = toTopicFile(topic, ({ id, name, isImage }) => {
      const blob = originals.get(id)
      if (!blob || !isImage) {
        return null
      }
      const path = imagePath(topic.id, id, name)
      images.set(path, blob)
      return path
    })
    entries.push({ name: topicPath(topic.id), blob: json(data) })
    for (const [name, blob] of images) {
      imageEntries.push({ name, blob })
    }
    index.push(toIndexEntry(data))
  }
  entries.push({ name: INDEX_PATH, blob: json(index) })
  return writeArchive(entries.concat(imageEntries))
}

import type { Message } from './types.js'

/** 话题目录条目：对应用户提问消息，id 为消息 id */
export type MessageTocItem = {
  id: string
  text: string
}

const firstLine = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) ?? ''

/** 话题目录：按当前分支显示顺序收录用户提问，取首行文字，无文字时取首个附件名 */
export const getMessageTocItems = (messages: Message[]): MessageTocItem[] =>
  messages.flatMap((message): MessageTocItem[] =>
    message.role !== 'user'
      ? []
      : [
          {
            id: message.id,
            text:
              firstLine(message.content) ||
              message.files[0]?.name ||
              message.contexts?.[0]?.title ||
              '',
          },
        ]
  )

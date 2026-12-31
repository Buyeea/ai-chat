import type { TranslationMessage } from '../../i18n/index.js'
import type { ApiErrorKind } from '../api/client.js'
import type { FilesScope } from '../files/scope.js'
import type {
  MessageUsage,
  ServerToolBlock,
  StopDetails,
  StopReason,
  TextCitation,
} from '../api/types.js'

/**
 * 消息附件。id 是本地标识（IndexedDB files 表的主键，原件按它存储，所有引用同一 id 的消息共用一份），
 * 导入的附件沿用导出产物里的文件 ID；本地没有原件的附件只展示文件名，不进入请求。
 * serverId 是 Files API 返回的 file_id，导入的数据或尚未上传成功的文件为 null，发送前补传。
 */
export type FileAttachment = {
  id: string
  serverId: string | null
  /** 当前 serverId 对应的上传图片已确认符合长边限制。旧记录缺少此字段。 */
  imageSizeChecked?: boolean
  name: string
  size: number
  /** 附件类别；导入时沿用归档的 is_image，不由 MIME 识别结果决定。 */
  isImage: boolean
  /** 具体 MIME；导入时没有原件或无法识别的为空字符串，不影响图片身份。 */
  mimeType: string
}

/** 本地消息的分支关系；字段缺省时按线性消息列表处理。 */
type MessageBranch = {
  parentId?: string | null
  /** 当前选中的下一条消息；切换版本时保留每条分支原有的选择。 */
  selectedChildId?: string
}

/** 话题上下文来源类型：话题、文件、文件选中片段、文件夹、话题消息、发现页对象 */
export type MessageContextKind = 'topic' | 'file' | 'selection' | 'folder' | 'message' | 'discover'

/** 添加到输入框的上下文标签：content 在发送时随消息带给模型，id 为引用实例标识 */
export type MessageContext = {
  id: string
  /** 原对象标识：同一对象重复引用时 id 各不相同，定位等场景按此还原对象 */
  sourceId?: string
  kind: MessageContextKind
  title: string
  /** 副标题，如文件路径或消息角色 */
  detail?: string
  content: string
  /** 文件选中片段的原文，点击标签时据此在文件中定位高亮 */
  quote?: string
}

export type UserMessage = MessageBranch & {
  id: string
  role: 'user'
  content: string
  files: FileAttachment[]
  /** 发送时附带的上下文；旧消息缺省 */
  contexts?: MessageContext[]
  createdAt: number
}

/** 思考块：thinking_delta 累积，签名随 signature_delta 到达；历史轮次的思考服务端会丢弃，不回传 */
export type ThinkingPart = {
  type: 'thinking'
  thinking: string
  signature?: string
  /** content_block_start 的时间；没有事件时间的历史块缺省 */
  startedAt?: number
  /** content_block_stop（或回复结束）的时间 */
  endedAt?: number
  /** 仅有耗时、没有事件时间时保存秒数。 */
  elapsedSeconds?: number
}

/** 文本块：text_delta 累积，citations_delta 追加引用 */
export type TextPart = {
  type: 'text'
  text: string
  citations?: TextCitation[]
  /** 服务端提示文案，仅用于展示，不作为模型回答参与上下文或续写。 */
  isTemplate?: boolean
}

/** 服务端工具调用与结果块按协议原样保存；历史请求只回传 read_link 调用与结果 */
export type ReplyBlock = ThinkingPart | TextPart | ServerToolBlock

/**
 * pending：已发出请求，还没收到事件；streaming：正在接收；
 * done：收到 message_stop；stopped：用户停止或页面关闭；error：请求或流出错
 */
export type ReplyStatus = 'pending' | 'streaming' | 'done' | 'stopped' | 'error'

export type AssistantMessage = MessageBranch & {
  id: string
  role: 'assistant'
  createdAt: number
  /** 请求使用的模型 ID（模型管理里的模型 ID）；未记录时为 null */
  model: string | null
  /** 请求使用的模型卡片 id；服务商与 API Key 按它查找，卡片被删除后无法续写 */
  modelConfigId?: string
  /** 请求时是否开启深度思考 */
  thinking?: boolean
  /** 请求时是否声明 deepseek_web_search；关闭时仍声明 deepseek_read_url */
  search?: boolean
  /** 本轮请求的系统信息快照；各回答版本独立保存，续写沿用。历史消息中缺省的快照保持为空。 */
  latestReminder?: string
  /** 是否允许作为续写前缀；仍需满足回复状态与内容限制。 */
  prefix: boolean
  status: ReplyStatus
  /** 可识别的内容块按接收顺序排列；续写产生的块追加在已有块之后 */
  blocks: ReplyBlock[]
  stopReason?: StopReason
  stopDetails?: StopDetails
  /** 最近一次请求的用量，续写后更新 */
  usage?: MessageUsage
  /** 本轮请求的提示，只用于展示（如协议不支持部分附件时说明已跳过） */
  notice?: TranslationMessage
  error?: {
    /** upload：发送前补传附件失败，请求没有发出 */
    kind: ApiErrorKind | 'upload'
    message: string
    status?: number
    localMessage?: TranslationMessage
    /** 仅 upload：重新上传是否可能成功（网络、限流、服务端繁忙）；过大、格式不支持为 false */
    retryable?: boolean
  }
}

export type Message = UserMessage | AssistantMessage

/**
 * 话题关联的存储位置：在文件页（工作区）或知识库页新建话题时记录当前存储位置。
 * scope 区分知识库与工作区，旧话题缺少该字段时按知识库处理。
 */
export type TopicFileLink = {
  locationId: string
  scope?: FilesScope
}

export type Topic = {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  /** 包含所有分支的消息，按创建顺序存储。 */
  messages: Message[]
  /** undefined 表示线性消息列表；null 表示空话题。 */
  rootMessageId?: string | null
  /** 在文件页新建话题时自动记录的关联位置；普通话题缺省 */
  fileLink?: TopicFileLink
}

/** 话题列表元数据；消息只在打开话题时加载。 */
export type TopicSummary = Pick<Topic, 'id' | 'title' | 'createdAt' | 'updatedAt'> & {
  fileLink?: TopicFileLink
}

/** 显式提取字段，避免将完整话题的消息带进列表。 */
export const toTopicSummary = (topic: TopicSummary): TopicSummary => ({
  id: topic.id,
  title: topic.title,
  createdAt: topic.createdAt,
  updatedAt: topic.updatedAt,
  ...(topic.fileLink ? { fileLink: topic.fileLink } : {}),
})

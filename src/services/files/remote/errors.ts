import type { TranslationKey } from '../../../i18n/index.js'

/** 远程存储失败类型，映射到对应的提示文案 key */
export type RemoteErrorCode =
  | 'filesRemoteConnectFailed'
  | 'filesRemoteAuthFailed'
  | 'filesRemoteNotFound'
  | 'filesRemoteUnsupported'

export class RemoteError extends Error {
  constructor(
    readonly code: RemoteErrorCode,
    message?: string
  ) {
    super(message ?? code)
    this.name = 'RemoteError'
  }
}

/** 取出远程存储错误码；非远程错误返回 null */
export const remoteErrorCode = (error: unknown): TranslationKey | null =>
  error instanceof RemoteError ? error.code : null

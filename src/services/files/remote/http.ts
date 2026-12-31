import { isProxyMissingForRequest, resolveRequestUrl } from '../../api/proxyUrl.js'
import { RemoteError } from './errors.js'

/**
 * 远程存储 HTTP 请求：优先走同源/本机回环代理（避免 CORS 限制），
 * 代理不可用时回退直连；网络失败统一归为连接失败，由界面提示检查配置与网络。
 */
export const remoteFetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
  let requestUrl = url
  try {
    requestUrl = await resolveRequestUrl(url)
    return await fetch(requestUrl, init)
  } catch (error) {
    if (init.signal?.aborted) {
      throw error
    }
    if (await isProxyMissingForRequest(requestUrl)) {
      throw new RemoteError(
        'filesRemoteConnectFailed',
        'Proxy is required for cross-origin requests'
      )
    }
    throw new RemoteError(
      'filesRemoteConnectFailed',
      error instanceof Error ? error.message : String(error)
    )
  }
}

/** 把非 2xx 响应映射为远程错误类型：401/403 为认证失败，404 为路径不存在，其余为连接失败 */
export const assertResponseOk = (response: Response, allowStatuses: number[] = []): void => {
  if (response.ok || allowStatuses.includes(response.status)) {
    return
  }
  if (response.status === 401 || response.status === 403) {
    throw new RemoteError('filesRemoteAuthFailed', `HTTP ${response.status}`)
  }
  if (response.status === 404) {
    throw new RemoteError('filesRemoteNotFound', `HTTP ${response.status}`)
  }
  throw new RemoteError('filesRemoteConnectFailed', `HTTP ${response.status}`)
}

/** 编码 URI 片段：RFC 3986 非保留字符之外全部百分号编码，供 S3 签名与路径拼接使用 */
export const encodeRfc3986 = (value: string): string =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )

/** 把相对路径段拼成 POSIX 相对路径（不含首尾斜杠），各协议可在此基础上加根路径 */
export const joinRelativePath = (path: string[]): string => path.join('/')

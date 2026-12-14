import type { ProviderCapabilities } from '../settings.js'
import { ApiError, request } from './client.js'
import { toolsBaseUrl } from './speech.js'

/**
 * 保存服务商时实际探测语音接口：它挂在 BaseUrl 下，与模型无关。
 * 扩展字段不探测，保存模型时按所属服务商的 BaseUrl 估计。
 * 探测失败一律按不支持处理，不影响保存。
 */
const PROBE_TIMEOUT = 20_000

/** 4xx 里 404 表示没有该路由，401/403 表示鉴权失败，其余状态说明路由存在 */
const routeExists = (error: unknown): boolean => {
  if (!(error instanceof ApiError) || error.status === undefined) {
    return false
  }
  return error.status !== 404 && error.status !== 401 && error.status !== 403
}

/** 语音接口：用空请求体探路，参数错误（400/422）也算路由存在 */
export const probeProviderCapabilities = async ({
  baseUrl,
  apiKey,
}: {
  baseUrl: string
  apiKey: string
}): Promise<ProviderCapabilities> => {
  const signal = AbortSignal.timeout(PROBE_TIMEOUT)
  try {
    const response = await request(`${toolsBaseUrl(baseUrl)}/tts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: '{}',
      signal,
    })
    await response.body?.cancel()
    return { speech: true }
  } catch (error) {
    return { speech: routeExists(error) }
  }
}

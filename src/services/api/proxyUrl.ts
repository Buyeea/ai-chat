import { getNativeProxyBase } from '../../platform/runtime.js'

/**
 * 同源代理（见 server/proxy.js）：浏览器直连跨源地址会受 CORS 约束，页面把请求改写到
 * `/__proxy/<scheme>/<host>/<path>`，由同源服务器或原生端本机回环代理转发。
 * 目标地址就在路径里，新增目标无需配置；代理不可用时（如纯静态托管）回退为直连。
 * 原生端基地址通过 `proxy_base_url` 命令获取，Web 端基地址为空串。
 */
const PROXY_PREFIX = '/__proxy/'
const HEALTH_URL = `${PROXY_PREFIX}__health`

let proxyProbe: Promise<boolean> | undefined
let proxyBase: Promise<string> | undefined

const resolveProxyBase = (): Promise<string> => {
  proxyBase ??= getNativeProxyBase().then((base) => base ?? '')
  return proxyBase
}

/** 探测当前运行环境是否提供代理：返回 JSON `{ ok: true }` 才算可用，避免把 SPA 回退页当成代理 */
export const hasProxy = (): Promise<boolean> => {
  proxyProbe ??= (async () => {
    try {
      const response = await fetch(`${await resolveProxyBase()}${HEALTH_URL}`, {
        cache: 'no-store',
      })
      if (!response.ok) {
        return false
      }
      const body: unknown = await response.json()
      return typeof body === 'object' && body !== null && (body as { ok?: unknown }).ok === true
    } catch {
      return false
    }
  })()
  return proxyProbe
}

const proxyUrl = (target: URL, base: string): string =>
  `${base}${PROXY_PREFIX}${target.protocol.slice(0, -1)}/${target.host}${target.pathname}${target.search}`

/** 跨源 http(s) 地址改写成代理地址；同源、非 http(s) 或代理不可用时原样返回 */
export const resolveRequestUrl = async (url: string): Promise<string> => {
  if (typeof window === 'undefined') {
    return url
  }
  const { protocol, origin } = window.location
  // file:// 等非 http(s) 页面没有同源服务器，无法代理
  if (protocol !== 'http:' && protocol !== 'https:') {
    return url
  }
  try {
    const target = new URL(url, window.location.href)
    if (
      (target.protocol !== 'http:' && target.protocol !== 'https:') ||
      target.origin === origin ||
      !(await hasProxy())
    ) {
      return url
    }
    return proxyUrl(target, await resolveProxyBase())
  } catch {
    return url
  }
}

/**
 * 判断网络异常是否由缺少同源代理导致：直接打开本地 index.html，或纯静态部署跨源请求失败时，
 * 浏览器跨域限制无法在页面内绕过，给出可操作的部署提示而不是笼统的网络异常。
 */
export const isProxyMissingForRequest = async (requestUrl: string): Promise<boolean> => {
  if (typeof window === 'undefined') {
    return false
  }
  const { protocol, origin } = window.location
  if (protocol === 'file:') {
    return true
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    return false
  }
  try {
    const target = new URL(requestUrl, window.location.href)
    if ((target.protocol !== 'http:' && target.protocol !== 'https:') || target.origin === origin) {
      return false
    }
    return !(await hasProxy())
  } catch {
    return false
  }
}

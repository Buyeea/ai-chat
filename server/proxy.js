import http from 'node:http'
import https from 'node:https'

/**
 * 同源 API 代理：浏览器把跨源请求改写到 /__proxy/<scheme>/<host>/<path>，
 * 由 Node 以服务器身份转发，避免浏览器 CORS 限制。目标地址来自请求路径，
 * 因此新增服务商无需改配置或重启；仅允许 http/https，并拒绝云元数据等链路本地地址。
 */
export const PROXY_PREFIX = '/__proxy/'

const HEALTH_PATH = `${PROXY_PREFIX}__health`
const METADATA_HOSTS = new Set(['169.254.169.254', 'metadata.google.internal'])

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

/** 不转发浏览器的来源信息与协商头：服务器间请求无需它们，且避免上游返回压缩流影响 SSE */
const DROP_REQUEST_HEADERS = new Set([
  ...HOP_BY_HOP,
  'host',
  'origin',
  'referer',
  'cookie',
  'accept-encoding',
  'proxy-connection',
  'sec-fetch-dest',
  'sec-fetch-mode',
  'sec-fetch-site',
  'sec-fetch-user',
])

/** 不把上游的连接相关头、长度与 Cookie 透传给浏览器；长度交由 Node 重新分块 */
const DROP_RESPONSE_HEADERS = new Set([...HOP_BY_HOP, 'content-length', 'set-cookie'])

const isPrivateIPv4 = (address) => {
  const parts = address.split('.')
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) {
    return false
  }
  const [first, second] = parts.map(Number)
  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168)
  )
}

/** 本机或局域网来源：开发与预览服务器默认供本机、同一局域网设备（如手机）访问 */
const isLocalNetwork = (address) => {
  if (!address) {
    return false
  }
  const value = address.toLowerCase()
  if (value === '::1' || value.startsWith('127.')) {
    return true
  }
  if (value.startsWith('::ffff:')) {
    const mapped = value.slice('::ffff:'.length)
    return mapped.startsWith('127.') || isPrivateIPv4(mapped)
  }
  if (value.startsWith('fc') || value.startsWith('fd') || value.startsWith('fe80:')) {
    return true
  }
  return isPrivateIPv4(value)
}

/** 解析 /__proxy/<scheme>/<host>/<path>?<query>；非法或不允许的目标返回 null */
const parseTarget = (rawUrl) => {
  const queryIndex = rawUrl.indexOf('?')
  const pathname = queryIndex === -1 ? rawUrl : rawUrl.slice(0, queryIndex)
  const search = queryIndex === -1 ? '' : rawUrl.slice(queryIndex)
  if (!pathname.startsWith(PROXY_PREFIX)) {
    return null
  }
  const segments = pathname.slice(PROXY_PREFIX.length).split('/')
  const [scheme, host, ...rest] = segments
  if ((scheme !== 'http' && scheme !== 'https') || !host) {
    return null
  }
  if (!/^[a-zA-Z0-9.\-:[\]]+$/.test(host) || host.includes('..') || host.includes('@')) {
    return null
  }
  if (METADATA_HOSTS.has(host.toLowerCase())) {
    return null
  }
  try {
    const target = new URL(`${scheme}://${host}/${rest.join('/')}`)
    target.search = search
    return target
  } catch {
    return null
  }
}

const forwardRequestHeaders = (headers) => {
  const result = {}
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || DROP_REQUEST_HEADERS.has(name.toLowerCase())) {
      continue
    }
    result[name] = value
  }
  return result
}

/** 把目标 URL 转成浏览器访问的代理地址（见 parseTarget） */
const proxyPath = (url) =>
  `${PROXY_PREFIX}${url.protocol.slice(0, -1)}/${url.host}${url.pathname}${url.search}`

/**
 * 转发响应头；重定向的 Location 改写成代理地址，
 * 否则浏览器会直接跳转到跨源地址，重新受 CORS 约束。
 */
const forwardResponseHeaders = (headers, target) => {
  const result = {}
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || DROP_RESPONSE_HEADERS.has(name.toLowerCase())) {
      continue
    }
    result[name] = value
  }
  if (result.location) {
    try {
      const redirect = new URL(result.location, target)
      if (redirect.protocol === 'http:' || redirect.protocol === 'https:') {
        result.location = proxyPath(redirect)
      }
    } catch {
      // 非法 Location 保持原样，由浏览器处理
    }
  }
  return result
}

export const isProxyRequest = (url) => typeof url === 'string' && url.startsWith(PROXY_PREFIX)

/**
 * 转发一次请求；供开发服务器中间件与 `pnpm start` 的静态服务器共用。
 * 默认接受本机与局域网设备（如手机）的连接，公网来源需设置 PROXY_ALLOW_REMOTE=1，
 * 避免开发服务器暴露到公网后成为开放代理。
 */
export const proxyRequest = (req, res) => {
  if (process.env.PROXY_ALLOW_REMOTE !== '1' && !isLocalNetwork(req.socket.remoteAddress)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Proxy is limited to local network connections')
    return
  }
  if (req.url === HEALTH_PATH) {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end('{"ok":true}')
    return
  }
  const target = parseTarget(req.url ?? '')
  if (!target) {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' })
    res.end('Invalid proxy target')
    return
  }
  const transport = target.protocol === 'https:' ? https : http
  const upstream = transport.request(
    target,
    { method: req.method, headers: forwardRequestHeaders(req.headers) },
    (response) => {
      res.writeHead(
        response.statusCode ?? 502,
        response.statusMessage,
        forwardResponseHeaders(response.headers, target)
      )
      res.flushHeaders?.()
      response.pipe(res)
    }
  )
  upstream.on('error', () => {
    if (res.headersSent || res.destroyed) {
      res.destroy()
    } else {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Upstream request failed')
    }
  })
  res.on('close', () => upstream.destroy())
  req.on('aborted', () => upstream.destroy())
  if (req.method === 'GET' || req.method === 'HEAD') {
    upstream.end()
  } else {
    req.pipe(upstream)
  }
}

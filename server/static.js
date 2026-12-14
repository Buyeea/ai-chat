import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isProxyRequest, proxyRequest } from './proxy.js'

/**
 * 本地预览 `dist/` 的静态服务器，与开发服务器共用同源代理：
 * 浏览器请求被 CORS 拦截的服务商时经 `/__proxy/<scheme>/<host>/...` 转发，
 * 因此构建产物在本地也能正常调用，无需额外配置。
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist')
const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 8091)

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

const send = (res, status, headers, body) => {
  res.writeHead(status, headers)
  res.end(body)
}

const notFound = (res) => {
  send(res, 404, { 'content-type': 'text/plain; charset=utf-8' }, 'Not found')
}

const fileInfo = async (filePath) => {
  try {
    const info = await stat(filePath)
    return info.isFile() ? { filePath, info } : null
  } catch {
    return null
  }
}

/** 只接受 dist 内的文件，目录按 index.html 处理 */
const resolveFile = async (pathname) => {
  if (pathname.includes('\0')) {
    return null
  }
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  const filePath = path.resolve(root, relative)
  if (filePath !== root && !filePath.startsWith(root + path.sep)) {
    return null
  }
  return (await fileInfo(filePath)) ?? (await fileInfo(path.join(filePath, 'index.html')))
}

const serveFile = (req, res, { filePath, info }) => {
  const extension = path.extname(filePath).toLowerCase()
  const isHashedAsset = filePath.startsWith(path.join(root, 'static') + path.sep)
  res.writeHead(200, {
    'content-type': MIME_TYPES[extension] ?? 'application/octet-stream',
    'content-length': info.size,
    'cache-control': isHashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  createReadStream(filePath)
    .on('error', () => res.destroy())
    .pipe(res)
}

const serveStatic = async (req, res) => {
  let pathname
  try {
    pathname = decodeURIComponent((req.url ?? '/').split('?')[0])
  } catch {
    notFound(res)
    return
  }
  const file = await resolveFile(pathname)
  if (!file) {
    notFound(res)
    return
  }
  serveFile(req, res, file)
}

const server = http.createServer((req, res) => {
  if (isProxyRequest(req.url)) {
    proxyRequest(req, res)
    return
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(
      res,
      405,
      { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' },
      'Method not allowed'
    )
    return
  }
  void serveStatic(req, res).catch(() => {
    if (!res.headersSent) {
      send(res, 500, { 'content-type': 'text/plain; charset=utf-8' }, 'Internal error')
    } else {
      res.destroy()
    }
  })
})

try {
  await stat(path.join(root, 'index.html'))
} catch {
  process.stderr.write(`未找到 ${path.join(root, 'index.html')}，请先运行 pnpm build。\n`)
  process.exit(1)
}

server.on('error', (error) => {
  process.stderr.write(`静态服务器启动失败：${error.message}\n`)
  process.exit(1)
})

server.listen(port, host, () => {
  process.stdout.write(`静态服务器已启动：http://${host}:${port}\n`)
})

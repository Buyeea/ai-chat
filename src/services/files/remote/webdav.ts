import { bytesToBase64 } from '../../../platform/bytes.js'
import type { WebDavLocationConfig } from '../remoteLocations.js'
import type { RemoteDriver, RemoteEntry } from './driver.js'
import { RemoteError } from './errors.js'
import { assertResponseOk, remoteFetch } from './http.js'

/**
 * WebDAV 驱动：PROPFIND 读取目录与元信息，GET/PUT 读写文件，
 * MKCOL 建目录，DELETE 删除（集合递归删除由服务端处理），支持 Basic 鉴权。
 */

const PROPFIND_BODY =
  '<?xml version="1.0" encoding="utf-8"?>' +
  '<d:propfind xmlns:d="DAV:"><d:prop>' +
  '<d:resourcetype/><d:getcontentlength/><d:getlastmodified/>' +
  '</d:prop></d:propfind>'

const encodeBasic = (username: string, password: string): string =>
  bytesToBase64(new TextEncoder().encode(`${username}:${password}`))

const xmlElements = (root: Document | Element, localName: string): Element[] => {
  const list = root.getElementsByTagName('*')
  const result: Element[] = []
  for (let index = 0; index < list.length; index += 1) {
    const element = list[index]
    if (element?.localName === localName) {
      result.push(element)
    }
  }
  return result
}

const childText = (element: Element, localName: string): string => {
  for (const child of Array.from(element.children)) {
    if (child.localName === localName) {
      return child.textContent ?? ''
    }
  }
  return ''
}

const splitResourcePath = (value: string): string[] =>
  value
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    })

type DavResource = {
  name: string
  kind: 'file' | 'directory'
  size?: number
  modifiedAt?: number
}

const parsePropAttributes = (
  response: Element
): { kind: 'file' | 'directory'; size?: number; modifiedAt?: number } => {
  let kind: 'file' | 'directory' = 'file'
  let size: number | undefined
  let modifiedAt: number | undefined
  const propstats = xmlElements(response, 'propstat')
  for (const propstat of propstats.length > 0 ? propstats : [response]) {
    const statusText = childText(propstat, 'status')
    if (statusText && !/\s200\b/.test(statusText)) {
      continue
    }
    const resourceType = xmlElements(propstat, 'resourcetype')[0]
    if (resourceType && xmlElements(resourceType, 'collection').length > 0) {
      kind = 'directory'
    }
    const lengthText = (xmlElements(propstat, 'getcontentlength')[0]?.textContent ?? '').trim()
    const length = Number(lengthText)
    if (lengthText && Number.isFinite(length) && length >= 0) {
      size = length
    }
    const modified = Date.parse(
      (xmlElements(propstat, 'getlastmodified')[0]?.textContent ?? '').trim()
    )
    if (Number.isFinite(modified)) {
      modifiedAt = modified
    }
  }
  return { kind, size, modifiedAt }
}

const parseXml = (text: string): Document => {
  const document = new DOMParser().parseFromString(text, 'application/xml')
  if (xmlElements(document, 'parsererror').length > 0) {
    throw new RemoteError('filesRemoteConnectFailed', 'Invalid WebDAV response')
  }
  return document
}

/** 解析 Depth 1 多状态响应；跳过与请求路径相同的目录自身 */
const parseMultiStatus = (text: string, selfPath: string[]): DavResource[] => {
  const document = parseXml(text)
  const selfKey = selfPath.join('/')
  const resources: DavResource[] = []
  for (const response of xmlElements(document, 'response')) {
    const href = childText(response, 'href').trim()
    if (!href) {
      continue
    }
    let pathname = href
    try {
      pathname = new URL(href, 'http://localhost').pathname
    } catch {
      // 无法解析时按原始路径处理
    }
    const segments = splitResourcePath(pathname)
    const name = segments[segments.length - 1] ?? ''
    if (!name || segments.join('/') === selfKey) {
      continue
    }
    resources.push({ name, ...parsePropAttributes(response) })
  }
  return resources
}

export const createWebDavDriver = (config: WebDavLocationConfig): RemoteDriver => {
  const endpoint = new URL(config.url)
  const baseSegments = splitResourcePath(endpoint.pathname)
  const rootSegments = splitResourcePath(config.rootPath)
  const auth = config.username ? encodeBasic(config.username, config.password) : ''

  /** 生成目标地址：逐段编码路径，集合可附加结尾斜杠 */
  const resourceUrl = (path: string[], trailingSlash: boolean): string => {
    const segments = [...baseSegments, ...rootSegments, ...path].map((segment) =>
      encodeURIComponent(segment)
    )
    const joined = segments.join('/')
    const url = new URL(endpoint.origin)
    url.pathname = `/${joined}${trailingSlash && joined ? '/' : ''}`
    return url.toString()
  }

  const headers = (extra: Record<string, string>): Record<string, string> => ({
    ...(auth ? { authorization: `Basic ${auth}` } : {}),
    ...extra,
  })

  const propfind = (path: string[], depth: '0' | '1'): Promise<Response> =>
    remoteFetch(resourceUrl(path, depth === '1'), {
      method: 'PROPFIND',
      headers: headers({
        depth,
        'content-type': 'application/xml; charset=utf-8',
      }),
      body: PROPFIND_BODY,
    })

  return {
    async list(path): Promise<RemoteEntry[]> {
      const response = await propfind(path, '1')
      assertResponseOk(response)
      return parseMultiStatus(await response.text(), [...baseSegments, ...rootSegments, ...path])
    },

    async readFile(path) {
      const response = await remoteFetch(resourceUrl(path, false), {
        method: 'GET',
        headers: headers({}),
      })
      assertResponseOk(response)
      const blob = await response.blob()
      const modified = Date.parse(response.headers.get('last-modified') ?? '')
      return {
        blob,
        size: blob.size,
        lastModified: Number.isFinite(modified) ? modified : Date.now(),
      }
    },

    async writeFile(path, data) {
      const response = await remoteFetch(resourceUrl(path, false), {
        method: 'PUT',
        headers: headers({ 'content-type': data.type || 'application/octet-stream' }),
        body: data,
      })
      assertResponseOk(response)
    },

    async createDirectory(path) {
      const response = await remoteFetch(resourceUrl(path, true), {
        method: 'MKCOL',
        headers: headers({}),
      })
      // 405/301 表示目录已存在，按成功处理
      assertResponseOk(response, [405, 301])
    },

    async remove(path, isDirectory) {
      // 集合与文件的 URL 斜杠要求因服务端而异：先按已知类型尝试，遇 404/重定向再试另一种形式
      const attempts = isDirectory ? [true, false] : [false, true]
      let failure: Response | null = null
      let notFound = false
      for (const trailingSlash of attempts) {
        const response = await remoteFetch(resourceUrl(path, trailingSlash), {
          method: 'DELETE',
          headers: headers({}),
          redirect: 'manual',
        })
        if (response.ok) {
          return
        }
        failure = response
        if (response.status === 404) {
          notFound = true
          continue
        }
        if (
          response.status === 301 ||
          response.status === 302 ||
          response.status === 307 ||
          response.status === 308
        ) {
          continue
        }
        break
      }
      if (notFound) {
        return
      }
      assertResponseOk(failure ?? new Response(null, { status: 500 }))
    },

    async statFile(path) {
      if (path.length === 0) {
        return null
      }
      const response = await propfind(path, '0')
      if (response.status === 404) {
        return null
      }
      assertResponseOk(response)
      const document = parseXml(await response.text())
      const resource = xmlElements(document, 'response')[0]
      if (!resource) {
        return null
      }
      const props = parsePropAttributes(resource)
      if (props.kind !== 'file') {
        return null
      }
      return { size: props.size ?? 0, lastModified: props.modifiedAt ?? Date.now() }
    },
  }
}

import type { S3LocationConfig } from '../remoteLocations.js'
import type { RemoteDriver, RemoteEntry } from './driver.js'
import { RemoteError } from './errors.js'
import { assertResponseOk, encodeRfc3986, remoteFetch } from './http.js'
import { hmacSha256 as jsHmacSha256, sha256 as jsSha256 } from './sha256.js'

/**
 * S3 对象存储驱动：对象键以 `/` 模拟目录层级，列表使用 ListObjectsV2 + delimiter，
 * 请求按 AWS Signature Version 4 签名（仅使用 Web Crypto 的标准原语）。
 */

type QueryPair = [string, string]

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
const encoder = new TextEncoder()

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

const getSubtle = (): SubtleCrypto | undefined =>
  typeof crypto !== 'undefined' ? crypto.subtle : undefined

const sha256Bytes = async (data: Uint8Array): Promise<Uint8Array> => {
  const subtle = getSubtle()
  if (!subtle) {
    return jsSha256(data)
  }
  return new Uint8Array(await subtle.digest('SHA-256', data as BufferSource))
}

const sha256Hex = async (data: Uint8Array): Promise<string> => toHex(await sha256Bytes(data))

const hmacSha256 = async (key: Uint8Array, data: string): Promise<Uint8Array> => {
  const subtle = getSubtle()
  const message = encoder.encode(data)
  if (!subtle) {
    return jsHmacSha256(key, message)
  }
  const cryptoKey = await subtle.importKey(
    'raw',
    key as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  return new Uint8Array(await subtle.sign('HMAC', cryptoKey, message as BufferSource))
}

export type SigV4Input = {
  method: string
  host: string
  /** 已按 RFC 3986 编码的绝对路径（以 / 开头） */
  canonicalUri: string
  query: QueryPair[]
  payloadHash: string
  extraHeaders?: Record<string, string>
  region: string
  service: string
  accessKeyId: string
  secretAccessKey: string
  sessionToken: string
  /** 形如 20130524T000000Z */
  amzDate: string
}

/** 构造 SigV4 签名头；独立导出便于与签名算法测试用例对齐 */
export const signAwsV4 = async (input: SigV4Input): Promise<Record<string, string>> => {
  const dateStamp = input.amzDate.slice(0, 8)
  const headers: Record<string, string> = {
    host: input.host,
    'x-amz-content-sha256': input.payloadHash,
    'x-amz-date': input.amzDate,
  }
  if (input.sessionToken) {
    headers['x-amz-security-token'] = input.sessionToken
  }
  for (const [name, value] of Object.entries(input.extraHeaders ?? {})) {
    headers[name.toLowerCase()] = value.trim()
  }
  const headerNames = Object.keys(headers).sort()
  const canonicalHeaders = headerNames.map((name) => `${name}:${headers[name]}\n`).join('')
  const signedHeaders = headerNames.join(';')
  const canonicalQuery = input.query
    .map(([key, value]): QueryPair => [encodeRfc3986(key), encodeRfc3986(value)])
    .sort(([keyA, valueA], [keyB, valueB]) =>
      keyA === keyB ? (valueA < valueB ? -1 : valueA > valueB ? 1 : 0) : keyA < keyB ? -1 : 1
    )
    .map(([key, value]) => `${key}=${value}`)
    .join('&')
  const canonicalRequest = [
    input.method,
    input.canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    input.payloadHash,
  ].join('\n')
  const scope = `${dateStamp}/${input.region}/${input.service}/aws4_request`
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    input.amzDate,
    scope,
    toHex(await sha256Bytes(encoder.encode(canonicalRequest))),
  ].join('\n')
  const dateKey = await hmacSha256(encoder.encode(`AWS4${input.secretAccessKey}`), dateStamp)
  const regionKey = await hmacSha256(dateKey, input.region)
  const serviceKey = await hmacSha256(regionKey, input.service)
  const signingKey = await hmacSha256(serviceKey, 'aws4_request')
  const signature = toHex(await hmacSha256(signingKey, stringToSign))
  const result: Record<string, string> = {
    authorization: `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'x-amz-content-sha256': input.payloadHash,
    'x-amz-date': input.amzDate,
  }
  if (input.sessionToken) {
    result['x-amz-security-token'] = input.sessionToken
  }
  return result
}

const formatAmzDate = (date: Date): string =>
  date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')

const xmlElements = (root: Document, localName: string): Element[] => {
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

type S3Object = { key: string; size: number; modifiedAt: number | undefined }

const parseModified = (value: string): number | undefined => {
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

const normalizePrefix = (prefix: string): string[] =>
  prefix
    .trim()
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean)

export const createS3Driver = (config: S3LocationConfig): RemoteDriver => {
  const endpoint = new URL(config.endpoint)
  const basePath = endpoint.pathname.replace(/\/+$/, '')
  const region = config.region.trim() || 'us-east-1'
  const rootParts = normalizePrefix(config.prefix)
  const bucket = config.bucket.trim()

  const objectKey = (path: string[]): string => [...rootParts, ...path].join('/')

  const send = async (
    method: string,
    key: string,
    query: QueryPair[],
    body?: Uint8Array,
    extraHeaders?: Record<string, string>
  ): Promise<Response> => {
    const encodedKey = key
      .split('/')
      .map((segment) => encodeRfc3986(segment))
      .join('/')
    const encodedBucket = encodeRfc3986(bucket)
    const host = config.pathStyle ? endpoint.host : `${bucket}.${endpoint.host}`
    const canonicalUri = config.pathStyle
      ? `${basePath}/${encodedBucket}${key ? `/${encodedKey}` : ''}`
      : `${basePath}/${encodedKey}`
    const search = query
      .map(([name, value]) => `${encodeRfc3986(name)}=${encodeRfc3986(value)}`)
      .join('&')
    const url = `${endpoint.protocol}//${host}${canonicalUri}${search ? `?${search}` : ''}`
    const payloadHash = body && body.length > 0 ? await sha256Hex(body) : EMPTY_SHA256
    const signedHeaders = await signAwsV4({
      method,
      host,
      canonicalUri,
      query,
      payloadHash,
      region,
      service: 's3',
      accessKeyId: config.accessKeyId.trim(),
      secretAccessKey: config.secretAccessKey,
      sessionToken: config.sessionToken.trim(),
      amzDate: formatAmzDate(new Date()),
    })
    const headers: Record<string, string> = { ...signedHeaders }
    if (body) {
      headers['content-type'] = 'application/octet-stream'
    }
    return remoteFetch(url, {
      method,
      headers: extraHeaders ? { ...headers, ...extraHeaders } : headers,
      body: body && method !== 'GET' && method !== 'HEAD' ? (body as BodyInit) : undefined,
    })
  }

  /** 分页读取指定前缀的对象与公共前缀；delimiter 为空时仅返回对象键 */
  const listPrefix = async (
    prefix: string,
    delimiter: string
  ): Promise<{ objects: S3Object[]; prefixes: string[] }> => {
    const objects: S3Object[] = []
    const prefixes: string[] = []
    let token = ''
    do {
      const query: QueryPair[] = [
        ['list-type', '2'],
        ['prefix', prefix],
      ]
      if (delimiter) {
        query.push(['delimiter', delimiter])
      }
      if (token) {
        query.push(['continuation-token', token])
      }
      const response = await send('GET', '', query)
      assertResponseOk(response)
      const document = new DOMParser().parseFromString(await response.text(), 'application/xml')
      if (xmlElements(document, 'parsererror').length > 0) {
        throw new RemoteError('filesRemoteConnectFailed', 'Invalid S3 response')
      }
      for (const item of xmlElements(document, 'Contents')) {
        const key = childText(item, 'Key')
        if (!key) {
          continue
        }
        objects.push({
          key,
          size: Number(childText(item, 'Size')) || 0,
          modifiedAt: parseModified(childText(item, 'LastModified')),
        })
      }
      for (const item of xmlElements(document, 'CommonPrefixes')) {
        const value = childText(item, 'Prefix')
        if (value) {
          prefixes.push(value)
        }
      }
      const truncated = (xmlElements(document, 'IsTruncated')[0]?.textContent ?? '')
        .trim()
        .toLowerCase()
      const nextToken = (
        xmlElements(document, 'NextContinuationToken')[0]?.textContent ?? ''
      ).trim()
      token = truncated === 'true' && nextToken ? nextToken : ''
    } while (token)
    return { objects, prefixes }
  }

  const getFileMeta = async (
    path: string[]
  ): Promise<{ size: number; lastModified: number } | null> => {
    const key = objectKey(path)
    if (!key) {
      return null
    }
    const { objects } = await listPrefix(key, '')
    const item = objects.find((object) => object.key === key)
    if (!item) {
      return null
    }
    return { size: item.size, lastModified: item.modifiedAt ?? Date.now() }
  }

  return {
    async list(path) {
      const key = objectKey(path)
      const prefix = key ? `${key}/` : ''
      const { objects, prefixes } = await listPrefix(prefix, '/')
      const entries: RemoteEntry[] = []
      const seen = new Set<string>()
      for (const object of objects) {
        if (!object.key.startsWith(prefix)) {
          continue
        }
        const rest = object.key.slice(prefix.length)
        if (!rest || rest.endsWith('/') || rest.includes('/')) {
          continue
        }
        entries.push({
          name: rest,
          kind: 'file',
          size: object.size,
          modifiedAt: object.modifiedAt,
        })
      }
      for (const value of prefixes) {
        if (!value.startsWith(prefix)) {
          continue
        }
        const rest = value.slice(prefix.length).replace(/\/+$/, '')
        if (!rest || rest.includes('/') || seen.has(rest)) {
          continue
        }
        seen.add(rest)
        entries.push({ name: rest, kind: 'directory' })
      }
      return entries
    },

    async readFile(path) {
      const key = objectKey(path)
      const response = await send('GET', key, [])
      assertResponseOk(response)
      const blob = await response.blob()
      const modified = parseModified(response.headers.get('last-modified') ?? '')
      return { blob, size: blob.size, lastModified: modified ?? Date.now() }
    },

    async writeFile(path, data) {
      const key = objectKey(path)
      const bytes = new Uint8Array(await data.arrayBuffer())
      const response = await send('PUT', key, [], bytes, {
        'content-type': data.type || 'application/octet-stream',
      })
      assertResponseOk(response)
    },

    async createDirectory(path) {
      const key = objectKey(path)
      if (!key) {
        return
      }
      const response = await send('PUT', `${key}/`, [], new Uint8Array(0))
      assertResponseOk(response)
    },

    async remove(path) {
      // S3 没有真正的目录：按键是否存在与 `/` 前缀自动区分文件与目录
      const key = objectKey(path)
      if (!key) {
        return
      }
      const { objects } = await listPrefix(key, '')
      const exact = objects.some((object) => object.key === key)
      const prefix = `${key}/`
      const targets = exact
        ? [key]
        : objects.filter((object) => object.key.startsWith(prefix)).map((object) => object.key)
      if (targets.length === 0) {
        targets.push(key)
      }
      const queue = targets.slice()
      const workerCount = Math.min(4, queue.length)
      const worker = async () => {
        while (queue.length > 0) {
          const target = queue.shift()
          if (!target) {
            return
          }
          const response = await send('DELETE', target, [])
          assertResponseOk(response, [404])
        }
      }
      await Promise.all(Array.from({ length: workerCount }, () => worker()))
    },

    statFile: getFileMeta,
  }
}

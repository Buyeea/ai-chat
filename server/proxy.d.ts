import type { IncomingMessage, ServerResponse } from 'node:http'

/** 同源代理前缀，见 server/proxy.js */
export declare const PROXY_PREFIX: string

export declare const isProxyRequest: (url: string | undefined) => boolean

export declare const proxyRequest: (req: IncomingMessage, res: ServerResponse) => void

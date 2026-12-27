import { getFileExt } from '../attachments.js'

/** 右侧预览方式：图片、PDF、Markdown、文本/代码、音频、视频，其余走兜底信息 */
export type PreviewKind = 'image' | 'pdf' | 'markdown' | 'text' | 'audio' | 'video' | 'unsupported'

const IMAGE_EXTS = new Set([
  'png',
  'apng',
  'jpg',
  'jpeg',
  'jfif',
  'gif',
  'webp',
  'bmp',
  'dib',
  'svg',
  'ico',
  'cur',
  'avif',
  'avifs',
])

const MARKDOWN_EXTS = new Set(['md', 'markdown', 'mdown', 'mkd'])

/** 纯文本与常见代码/配置/日志格式，按纯文本安全展示 */
const TEXT_EXTS = new Set([
  'txt',
  'text',
  'log',
  'csv',
  'tsv',
  'json',
  'jsonc',
  'json5',
  'xml',
  'yaml',
  'yml',
  'toml',
  'ini',
  'conf',
  'cfg',
  'properties',
  'env',
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'mts',
  'cts',
  'tsx',
  'css',
  'scss',
  'sass',
  'less',
  'html',
  'htm',
  'xhtml',
  'vue',
  'svelte',
  'py',
  'pyw',
  'java',
  'kt',
  'kts',
  'scala',
  'groovy',
  'c',
  'h',
  'cc',
  'cpp',
  'cxx',
  'hpp',
  'hh',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'pl',
  'lua',
  'r',
  'dart',
  'swift',
  'sh',
  'bash',
  'zsh',
  'fish',
  'bat',
  'cmd',
  'ps1',
  'sql',
  'graphql',
  'gql',
  'proto',
  'diff',
  'patch',
  'tex',
  'rst',
  'adoc',
  'srt',
  'vtt',
  'gitignore',
  'gitattributes',
  'editorconfig',
])

const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus'])

const VIDEO_EXTS = new Set(['mp4', 'm4v', 'webm', 'ogv', 'mov'])

/** 没有扩展名的常见纯文本文件名 */
const TEXT_NAMES = new Set([
  'readme',
  'license',
  'changelog',
  'makefile',
  'dockerfile',
  'authors',
  'notice',
])

/** 预览时用来补齐 Blob 的 MIME（本机文件可能拿不到 file.type） */
const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  apng: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  dib: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  cur: 'image/x-icon',
  avif: 'image/avif',
  avifs: 'image/avif',
  pdf: 'application/pdf',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  opus: 'audio/ogg',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
}

/** 按文件名推断预览方式 */
export const getPreviewKind = (name: string): PreviewKind => {
  const ext = getFileExt(name)
  if (IMAGE_EXTS.has(ext)) {
    return 'image'
  }
  if (ext === 'pdf') {
    return 'pdf'
  }
  if (MARKDOWN_EXTS.has(ext)) {
    return 'markdown'
  }
  if (AUDIO_EXTS.has(ext)) {
    return 'audio'
  }
  if (VIDEO_EXTS.has(ext)) {
    return 'video'
  }
  if (TEXT_EXTS.has(ext) || (!ext && TEXT_NAMES.has(name.toLowerCase()))) {
    return 'text'
  }
  return 'unsupported'
}

/** 预览 Blob 使用的 MIME：优先按扩展名补齐，缺失时用浏览器给出的类型 */
export const getPreviewMime = (name: string, fallback = ''): string =>
  MIME_BY_EXT[getFileExt(name)] || fallback || 'application/octet-stream'

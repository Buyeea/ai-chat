import { createContext, memo, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Image, Link as LinkNode } from 'mdast'
import { getExtension } from '../../services/attachments.js'
import {
  openLocalFileAtPath,
  readLocalFileAtPath,
  useLocalFiles,
} from '../../services/files/localFiles.js'
import { getPreviewKind, getPreviewMime } from '../../services/files/preview.js'
import { decodeLocalPath, resolveRelativePath } from '../../services/files/relativePath.js'
import { useTranslate } from '../../i18n/index.js'
import { showToast } from '../base/toastState.js'
import { FileIcon } from '../files/FileIcon.js'
import { ImageAsLink, Link } from './Link.js'

/** 文件预览页解析到的本地文件资源 */
export type LocalMarkdownAsset =
  | { kind: 'image'; name: string; path: string[]; file: File }
  | { kind: 'file'; name: string; path: string[] }

/**
 * 文件预览页提供的本地资源解析器：
 * 只有显式提供时才把相对路径解析为存储位置内的图片或文件对象标签；
 * 聊天消息等其它 Markdown 场景没有该上下文，保持原有渲染。
 */
export type LocalMarkdownResolver = {
  /** 把相对地址解析为本地文件；非本地地址、越界或不存在返回 null */
  resolve: (url: string) => Promise<LocalMarkdownAsset | null>
  /** 点击文件对象标签时在文件页定位并打开；编辑态点击会先保存当前草稿再切换 */
  openFile?: (path: string[]) => void
}

export const LocalMarkdownContext = createContext<LocalMarkdownResolver | null>(null)

/** 由当前文档所在目录与存储位置创建解析器，并按地址缓存解析结果 */
export const createLocalMarkdownResolver = (
  documentDir: string[],
  locationId: string
): LocalMarkdownResolver => {
  const baseDir = documentDir.slice()
  const cache = new Map<string, Promise<LocalMarkdownAsset | null>>()
  const loadLocalAsset = async (url: string): Promise<LocalMarkdownAsset | null> => {
    const state = useLocalFiles.getState()
    if (state.locationId !== locationId || state.permission !== 'granted') {
      return null
    }
    const rawPath = resolveRelativePath(baseDir, url)
    if (!rawPath) {
      return null
    }
    let attempt = rawPath
    let file = await readLocalFileAtPath(attempt)
    if (!file) {
      const decoded = decodeLocalPath(rawPath)
      if (decoded && decoded.join('\u0000') !== attempt.join('\u0000')) {
        attempt = decoded
        file = await readLocalFileAtPath(attempt)
      }
    }
    if (!file) {
      return null
    }
    const path = [...attempt.slice(0, -1), file.name]
    if (getPreviewKind(file.name) === 'image') {
      try {
        const data = await file.handle.getFile()
        return { kind: 'image', name: file.name, path, file: data }
      } catch {
        return null
      }
    }
    return { kind: 'file', name: file.name, path }
  }
  const resolve = (url: string) => {
    let pending = cache.get(url)
    if (!pending) {
      pending = loadLocalAsset(url)
      cache.set(url, pending)
    }
    return pending
  }
  return {
    resolve,
    openFile: (path) => {
      void openLocalFileAtPath(path).then((opened) => {
        if (!opened) {
          showToast({ key: 'filesOperationFailed', type: 'error' })
        }
      })
    },
  }
}

/** 编辑状态下图片与文件岛右上角的删除按钮，点击由编辑区委托处理 */
const AssetDeleteButton = memo(function AssetDeleteButton() {
  const t = useTranslate()
  return (
    <button
      type="button"
      className="ds-markdown-asset-delete"
      data-island-delete="true"
      contentEditable={false}
      aria-label={t('delete')}
      title={t('delete')}
      onClick={(event) => event.stopPropagation()}
    />
  )
})

const FileTag = memo(function FileTag({
  name,
  title,
  onClick,
  deletable,
}: {
  name: string
  title?: string
  onClick?: () => void
  deletable?: boolean
}) {
  const content = (
    <>
      <span className="ds-markdown-file-tag-icon">
        <FileIcon ext={getExtension(name)} />
      </span>
      <span className="ds-markdown-file-tag-name">{name}</span>
      {deletable ? <AssetDeleteButton /> : null}
    </>
  )
  if (!onClick) {
    return (
      <span className="ds-markdown-file-tag" title={title}>
        {content}
      </span>
    )
  }
  return (
    <span
      role="button"
      tabIndex={0}
      className="ds-markdown-file-tag ds-markdown-file-tag-button"
      title={title}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onClick()
        }
      }}
    >
      {content}
    </span>
  )
})

/** Markdown 图片节点：本地相对路径图片真实显示，未解析或不支持时降级为普通链接 */
export const LocalMarkdownImage = memo(function LocalMarkdownImage({
  node,
  editable,
}: {
  node: Image
  /** 可编辑预览下在图片右上角显示删除按钮 */
  editable?: boolean
}) {
  const resolver = useContext(LocalMarkdownContext)
  const [asset, setAsset] = useState<Extract<LocalMarkdownAsset, { kind: 'image' }> | null>(null)
  const [failed, setFailed] = useState(false)
  const [src, setSrc] = useState<string | null>(null)
  useEffect(() => {
    if (!resolver) {
      return
    }
    let active = true
    setFailed(false)
    resolver
      .resolve(node.url)
      .then((result) => {
        if (active) {
          setAsset(result && result.kind === 'image' ? result : null)
        }
      })
      .catch(() => {
        if (active) {
          setAsset(null)
        }
      })
    return () => {
      active = false
    }
  }, [resolver, node.url])
  useEffect(() => {
    if (!asset || failed) {
      setSrc(null)
      return
    }
    const blob = new Blob([asset.file], { type: getPreviewMime(asset.name, asset.file.type) })
    const objectUrl = URL.createObjectURL(blob)
    setSrc(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [asset, failed])
  if (!resolver || !asset || failed || !src) {
    return <ImageAsLink node={node} />
  }
  const image = (
    <img
      className="ds-markdown-local-image"
      src={src}
      alt={node.alt || asset.name}
      title={node.title || undefined}
      draggable={false}
      onError={() => setFailed(true)}
    />
  )
  if (!editable) {
    return image
  }
  return (
    <span className="ds-markdown-image-wrap">
      {image}
      <AssetDeleteButton />
    </span>
  )
})

/** Markdown 链接节点：解析到本地文件时显示对象标签，点击定位并打开文件预览 */
export const LocalMarkdownLink = memo(function LocalMarkdownLink({
  node,
  children,
  editable,
}: {
  node: LinkNode
  children: ReactNode
  /** 可编辑预览下在本地文件标签右上角显示删除按钮 */
  editable?: boolean
}) {
  const resolver = useContext(LocalMarkdownContext)
  const [asset, setAsset] = useState<LocalMarkdownAsset | null>(null)
  useEffect(() => {
    if (!resolver) {
      return
    }
    let active = true
    resolver
      .resolve(node.url)
      .then((result) => {
        if (active) {
          setAsset(result)
        }
      })
      .catch(() => {
        if (active) {
          setAsset(null)
        }
      })
    return () => {
      active = false
    }
  }, [resolver, node.url])
  if (!resolver || !asset) {
    return <Link node={node}>{children}</Link>
  }
  const openFile = resolver.openFile
  return (
    <FileTag
      name={asset.name}
      title={node.title || asset.path.join('/')}
      onClick={openFile ? () => openFile(asset.path) : undefined}
      deletable={editable}
    />
  )
})

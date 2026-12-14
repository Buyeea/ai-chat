import { CSSProperties, ReactNode, memo, useEffect, useState } from 'react'
import { isWebUrl } from '../../utils/url.js'

/**
 * 本次页面会话中已加载失败的图片地址，之后直接显示兜底内容，不再重复发起请求。
 * 外部站点图标可能已失效（404），重复渲染时避免反复触发资源加载错误。
 */
const failedSrcs = new Set<string>()

const initialResult = (src: string): 'loading' | 'error' | 'loaded' =>
  src && isWebUrl(src) && !failedSrcs.has(src) ? 'loading' : 'error'

/**
 * 带加载兜底的图片：loading 骨架占位 → 成功显示 → 失败展示 fallback 内容。
 * 先离屏预加载，成功后才挂载 DOM 图片，避免失效外链在页面中产生图片加载错误；
 * 只负责三态行为，视觉全部由调用方类名决定。
 */
export const FallbackImage = memo(function FallbackImage({
  src,
  fallback,
  className,
  imgClassName,
  skeletonClassName,
  fallbackClassName,
  style,
}: {
  src: string
  /** 加载失败（或 src 为空）时展示的兜底内容 */
  fallback: ReactNode
  /** 容器类名，尺寸 / 圆角 / 背景由调用方定义 */
  className: string
  imgClassName: string
  /** loading 骨架占位层类名 */
  skeletonClassName: string
  /** 兜底内容包裹层类名 */
  fallbackClassName: string
  style: CSSProperties | undefined
}) {
  const [loadResult, setLoadResult] = useState<'loading' | 'error' | 'loaded'>(() =>
    initialResult(src)
  )

  useEffect(() => {
    if (loadResult !== 'loading') {
      return
    }
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      if (!cancelled) {
        setLoadResult('loaded')
      }
    }
    image.onerror = () => {
      if (!cancelled) {
        failedSrcs.add(src)
        setLoadResult('error')
      }
    }
    image.src = src
    return () => {
      cancelled = true
      image.onload = null
      image.onerror = null
    }
  }, [loadResult, src])

  return (
    <div className={className} style={style}>
      {loadResult === 'loaded' ? (
        <img
          src={src}
          alt=""
          onError={() => {
            failedSrcs.add(src)
            setLoadResult('error')
          }}
          className={imgClassName}
        />
      ) : null}
      {loadResult === 'error' ? <div className={fallbackClassName}>{fallback}</div> : null}
      {loadResult === 'loading' ? <div className={skeletonClassName} /> : null}
    </div>
  )
})

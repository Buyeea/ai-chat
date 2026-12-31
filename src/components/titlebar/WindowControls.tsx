import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useIsMobile } from '../../app/viewport.js'
import { useTranslate } from '../../i18n/index.js'
import { isDesktopTauriRuntime } from '../../platform/runtime.js'
import styles from './WindowControls.module.css'

const reportWindowError = (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error('[titlebar] 窗口操作失败', error)
}

/** 桌面原生窗口操作：最小化 / 最大化或还原 / 关闭，并同步最大化状态 */
export const useWindowControls = () => {
  const [maximized, setMaximized] = useState(false)
  const appWindow = useMemo(() => getCurrentWindow(), [])

  useEffect(() => {
    let disposed = false
    let unlisten: (() => void) | undefined
    const syncMaximized = () => {
      void appWindow
        .isMaximized()
        .then((value) => {
          if (!disposed) {
            setMaximized(value)
          }
        })
        .catch(reportWindowError)
    }
    syncMaximized()
    void appWindow
      .onResized(syncMaximized)
      .then((off) => {
        if (disposed) {
          off()
        } else {
          unlisten = off
        }
      })
      .catch(reportWindowError)
    return () => {
      disposed = true
      unlisten?.()
    }
  }, [appWindow])

  return {
    maximized,
    minimize: () => {
      void appWindow.minimize().catch(reportWindowError)
    },
    toggleMaximize: () => {
      void appWindow.toggleMaximize().catch(reportWindowError)
    },
    close: () => {
      void appWindow.close().catch(reportWindowError)
    },
  }
}

/** 最小化 / 最大化或还原 / 关闭按钮组：桌面自绘标题栏与窄屏桌面端页面顶栏共用 */
export const WindowControlButtons = ({ className }: { className?: string } = {}) => {
  const t = useTranslate()
  const { maximized, minimize, toggleMaximize, close } = useWindowControls()
  const maximizeLabel = maximized ? t('windowRestore') : t('windowMaximize')

  return (
    <div className={clsx(styles.controls, className)}>
      <button
        type="button"
        className={styles.control}
        aria-label={t('windowMinimize')}
        title={t('windowMinimize')}
        onClick={minimize}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 5.5h10" stroke="currentColor" strokeWidth="1" />
        </svg>
      </button>
      <button
        type="button"
        className={styles.control}
        aria-label={maximizeLabel}
        title={maximizeLabel}
        onClick={toggleMaximize}
      >
        {maximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2.5 2.5v-2h7v7h-2" fill="none" stroke="currentColor" strokeWidth="1" />
            <rect
              x="0.5"
              y="2.5"
              width="7"
              height="7"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <rect
              x="0.5"
              y="0.5"
              width="9"
              height="9"
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
            />
          </svg>
        )}
      </button>
      <button
        type="button"
        className={clsx(styles.control, styles.close)}
        aria-label={t('windowClose')}
        title={t('windowClose')}
        onClick={close}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" stroke="currentColor" strokeWidth="1.1" />
        </svg>
      </button>
    </div>
  )
}

/**
 * 桌面原生端窄于 768px 时自绘标题栏隐藏，改由内容页面顶栏承担窗口拖动区域：
 * 顶栏根元素设置该属性（deep 让标题与空白等子元素都可拖动，按钮仍可点击），
 * Web 端与 Android 端为 undefined，不启用拖动。
 */
export const pageTitleBarDragRegion = isDesktopTauriRuntime() ? 'deep' : undefined

/** 窄屏桌面原生端页面顶栏的窗口控制按钮；宽屏已有自绘标题栏，Web 端与 Android 端不渲染 */
export const PageWindowControls = ({ className }: { className?: string } = {}) => {
  const isMobile = useIsMobile()
  return isMobile && isDesktopTauriRuntime() ? <WindowControlButtons className={className} /> : null
}

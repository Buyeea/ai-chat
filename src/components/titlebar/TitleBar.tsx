import clsx from 'clsx'
import { useEffect, useMemo, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useTranslate } from '../../i18n/index.js'
import logo from '../../assets/assistant-avatar.png'
import { isTauriRuntime } from '../../platform/runtime.js'
import styles from './TitleBar.module.css'

const reportWindowError = (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error('[titlebar] 窗口操作失败', error)
}

/** 是否显示自绘标题栏：仅原生桌面端（移动端为原生顶栏与底栏） */
export const showNativeTitleBar = (isMobile: boolean) => isTauriRuntime() && !isMobile

/**
 * 桌面端自绘标题栏：无边框窗口下提供拖动区域与最小化 / 最大化 / 关闭按钮；
 * 拖动区域内双击最大化或还原由 Tauri 拖拽脚本处理。
 */
export const TitleBar = () => {
  const t = useTranslate()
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

  const minimize = () => {
    void appWindow.minimize().catch(reportWindowError)
  }
  const toggleMaximize = () => {
    void appWindow.toggleMaximize().catch(reportWindowError)
  }
  const close = () => {
    void appWindow.close().catch(reportWindowError)
  }
  const maximizeLabel = maximized ? t('windowRestore') : t('windowMaximize')

  return (
    <header className={styles.bar} data-tauri-drag-region="deep">
      <div className={styles.dragArea}>
        <img className={styles.logo} src={logo} alt="" draggable={false} />
        <span className={styles.title}>ais</span>
      </div>
      <div className={styles.controls}>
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
    </header>
  )
}

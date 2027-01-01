import { useTranslate } from '../../i18n/index.js'
import { isTauriRuntime } from '../../platform/runtime.js'
import { WindowControlButtons } from './WindowControls.js'
import styles from './TitleBar.module.css'

/** 是否显示自绘标题栏：仅原生桌面端（移动端为原生顶栏与底栏） */
export const showNativeTitleBar = (isMobile: boolean) => isTauriRuntime() && !isMobile

/**
 * 桌面端自绘标题栏：无边框窗口下提供拖动区域与最小化 / 最大化 / 关闭按钮；
 * 窄屏隐藏后由内容页面顶栏承担同样功能（拖动区域与 PageWindowControls）。
 * 拖动区域内双击最大化或还原由 Tauri 拖拽脚本处理。
 */
/** 桌面端自绘标题栏：显示当前窗口标题并提供拖动区域与最小化 / 最大化 / 关闭按钮，默认显示应用名 */
export const TitleBar = ({ title }: { title?: string } = {}) => {
  const t = useTranslate()
  return (
    <header className={styles.bar} data-tauri-drag-region="deep">
      <div className={styles.dragArea}>
        <span className={styles.title}>{title ?? t('appName')}</span>
      </div>
      <WindowControlButtons />
    </header>
  )
}

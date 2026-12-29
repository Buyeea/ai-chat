import { createRoot } from 'react-dom/client'
import { App } from './app/App.js'
import { setupTheme } from './app/theme.js'
import { bootstrapPlatform } from './platform/bootstrap.js'
import { ensureKatex } from './services/markdown/katex.js'
import './app/theme.css'
import './app/global.css'

// 原生端先完成 SQLite 设置与凭据库的预加载并回填设置，再首屏渲染；Web 端直接继续
void bootstrapPlatform().finally(() => {
  ensureKatex()
  setupTheme()
  createRoot(document.getElementById('root') as HTMLElement).render(<App />)
})

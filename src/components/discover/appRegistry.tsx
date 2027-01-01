import type { ComponentType } from 'react'
import { FilesPage } from '../files/FilesPage.js'

/** 知识库小应用：独立窗口内直接复用文件页的知识库范围 */
const KnowledgeBaseApp = () => <FilesPage scope="knowledge" />

/** 发现模块可独立开窗的应用：featureId → 渲染组件；新增小应用时在此登记 */
export const DISCOVER_APP_COMPONENTS: Record<string, ComponentType> = {
  'knowledge-base': KnowledgeBaseApp,
}

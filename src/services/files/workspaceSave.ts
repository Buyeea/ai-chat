import type { TranslationMessage } from '../../i18n/index.js'
import type { TopicFileLink } from '../topic/types.js'
import {
  getDirectoryByPath,
  listChildDirectories,
  listChildNames,
  uniqueName,
  writeFileToDirectory,
} from './fileOps.js'
import { fileLinkScope } from './fileLink.js'
import { resolveLinkedFileSource } from './linkedSource.js'
import { refreshFileDirectoryForScope } from './localFiles.js'

/** 手动保存到工作区的结果：成功时返回实际写入的文件名（同名时自动追加序号） */
export type SaveToWorkspaceResult =
  | { ok: true; name: string }
  | { ok: false; message: TranslationMessage }

/** 列出工作区指定目录下的子文件夹名称，供保存产物弹窗选择目录；失败返回空列表 */
export const listWorkspaceSubdirectories = async (
  link: TopicFileLink,
  path: string[]
): Promise<string[]> => {
  try {
    const root = await resolveLinkedFileSource(link)
    if (!root) {
      return []
    }
    const directory = await getDirectoryByPath(root, path)
    const directories = await listChildDirectories(directory)
    return directories.map((child) => child.name)
  } catch {
    return []
  }
}

/** 把助手回复的文本内容保存为工作区指定目录下的文件，同名时自动追加序号 */
export const saveReplyToWorkspace = async (
  link: TopicFileLink,
  directoryPath: string[],
  fileName: string,
  content: string
): Promise<SaveToWorkspaceResult> => {
  try {
    const root = await resolveLinkedFileSource(link)
    if (!root) {
      return { ok: false, message: { key: 'saveToWorkspaceUnavailable' } }
    }
    const directory = await getDirectoryByPath(root, directoryPath)
    const names = await listChildNames(directory)
    const targetName = uniqueName(names, fileName, 'file')
    await writeFileToDirectory(
      directory,
      targetName,
      new Blob([content], { type: 'text/markdown;charset=utf-8' })
    )
    await refreshFileDirectoryForScope(fileLinkScope(link), directoryPath)
    return { ok: true, name: targetName }
  } catch {
    return { ok: false, message: { key: 'filesOperationFailed' } }
  }
}

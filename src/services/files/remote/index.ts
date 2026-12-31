import type { FileLocationConfig } from '../remoteLocations.js'
import type { RemoteDriver } from './driver.js'
import { RemoteError } from './errors.js'
import { createS3Driver } from './s3.js'
import { createSshDriver } from './ssh.js'
import { createWebDavDriver } from './webdav.js'

export { createRemoteRootHandle } from './handles.js'
export { remoteErrorCode, RemoteError } from './errors.js'
export type { RemoteDriver } from './driver.js'

/** 把驱动抛出的非远程错误统一包装为连接失败，由界面给出远程存储相关提示 */
const wrapDriver = (driver: RemoteDriver): RemoteDriver => {
  const run = async <T>(task: () => Promise<T>): Promise<T> => {
    try {
      return await task()
    } catch (error) {
      if (error instanceof RemoteError) {
        throw error
      }
      throw new RemoteError(
        'filesRemoteConnectFailed',
        error instanceof Error ? error.message : String(error)
      )
    }
  }
  return {
    list: (path) => run(() => driver.list(path)),
    readFile: (path) => run(() => driver.readFile(path)),
    writeFile: (path, data) => run(() => driver.writeFile(path, data)),
    createDirectory: (path) => run(() => driver.createDirectory(path)),
    remove: (path, isDirectory) => run(() => driver.remove(path, isDirectory)),
    statFile: (path) => run(() => driver.statFile(path)),
  }
}

/** 按存储类型创建远程驱动；SSH 在 Web 端直接抛出“不支持”的远程错误 */
export const createRemoteDriver = (config: FileLocationConfig): RemoteDriver => {
  if (config.kind === 's3') {
    return wrapDriver(createS3Driver(config))
  }
  if (config.kind === 'webdav') {
    return wrapDriver(createWebDavDriver(config))
  }
  return wrapDriver(createSshDriver(config))
}

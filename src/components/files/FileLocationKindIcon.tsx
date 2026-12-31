import type { RemoteLocationKind } from '../../services/files/remoteLocations.js'
import { IconDataOutline16, IconLinkOutline16, IconServerOutline16 } from '../base/icons.js'

/** 远程存储类型图标：S3 对象存储、SSH 服务器、WebDAV */
export const FileLocationKindIcon = ({ kind }: { kind: RemoteLocationKind }) => {
  if (kind === 's3') {
    return <IconDataOutline16 />
  }
  if (kind === 'ssh') {
    return <IconServerOutline16 />
  }
  return <IconLinkOutline16 />
}

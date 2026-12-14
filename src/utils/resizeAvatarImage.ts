// 助理头像保存到设置里的边长，单位为像素；正方形裁剪后足够清晰又不会撑大 localStorage。
const AVATAR_EDGE = 256

/**
 * 把本地图片居中裁成正方形并缩放到固定边长，返回 data URL 供设置保存。
 * 使用 WebP 编码保留透明度，浏览器不支持时自动回退为 PNG。
 */
export const resizeAvatarImage = async (file: File): Promise<string> => {
  const image = new Image()
  const url = URL.createObjectURL(file)
  try {
    image.src = url
    await image.decode()
  } finally {
    URL.revokeObjectURL(url)
  }

  // 取短边作为正方形边长，多出的部分左右或上下各裁掉一半。
  const edge = Math.min(image.naturalWidth, image.naturalHeight)
  const sourceX = (image.naturalWidth - edge) / 2
  const sourceY = (image.naturalHeight - edge) / 2
  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_EDGE
  canvas.height = AVATAR_EDGE
  try {
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('Cannot resize image')
    }
    context.drawImage(image, sourceX, sourceY, edge, edge, 0, 0, AVATAR_EDGE, AVATAR_EDGE)
    return canvas.toDataURL('image/webp', 0.9)
  } finally {
    canvas.width = canvas.height = 0
  }
}

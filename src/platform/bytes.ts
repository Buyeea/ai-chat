/** 二进制与 base64 转换：原生 invoke 的文本参数用 base64 传递，避免 JSON 数字数组过大 */

export const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = ''
  const chunk = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk))
  }
  return btoa(binary)
}

export const blobToBase64 = async (blob: Blob): Promise<string> =>
  bytesToBase64(new Uint8Array(await blob.arrayBuffer()))

export const toBytes = async (data: Blob | BufferSource | string): Promise<Uint8Array> => {
  if (typeof data === 'string') {
    return new TextEncoder().encode(data)
  }
  if (data instanceof Blob) {
    return new Uint8Array(await data.arrayBuffer())
  }
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data)
  }
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

/** Tauri 原始字节响应可能是 ArrayBuffer、TypedArray 或数字数组 */
export const bytesFromInvoke = (value: unknown): Uint8Array => {
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value)
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  if (Array.isArray(value)) {
    return Uint8Array.from(value as number[])
  }
  return new Uint8Array()
}

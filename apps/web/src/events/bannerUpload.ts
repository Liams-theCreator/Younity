const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
const maxSize = 5 * 1024 * 1024

export function validBannerSelection(file: File) {
  return imageTypes.includes(file.type) && file.size > 0 && file.size <= maxSize
}

export async function hasBannerSignature(file: File): Promise<boolean> {
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file.slice(0, 12))
  })
  const bytes = new Uint8Array(buffer)
  const startsWith = (signature: number[]) => signature.every((byte, index) => bytes[index] === byte)
  if (file.type === 'image/png') return startsWith([137, 80, 78, 71, 13, 10, 26, 10])
  if (file.type === 'image/jpeg') return startsWith([255, 216, 255])
  return startsWith([82, 73, 70, 70]) && [87, 69, 66, 80].every((byte, index) => bytes[8 + index] === byte)
}

export function bannerUploadRequest(onProgress: (percent: number) => void): typeof fetch {
  return async (input, options) => {
    const signal = options?.signal
    signal?.throwIfAborted()
    if (typeof input !== 'string' || !(options?.body instanceof FormData)) throw new TypeError('Expected a banner upload')
    const body = options.body
    return new Promise<Response>((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      const abort = () => xhr.abort()
      xhr.open('POST', input)
      xhr.withCredentials = true
      xhr.timeout = 60_000
      xhr.upload.onprogress = event => {
        if (event.lengthComputable && event.total > 0) onProgress(Math.round(100 * event.loaded / event.total))
      }
      xhr.onload = () => resolve(new Response(xhr.responseText, { status: xhr.status }))
      xhr.onerror = () => reject(new TypeError('Banner upload failed'))
      xhr.ontimeout = () => reject(new TypeError('Banner upload timed out'))
      xhr.onabort = () => reject(signal?.reason ?? new DOMException('Upload aborted', 'AbortError'))
      xhr.onloadend = () => signal?.removeEventListener('abort', abort)
      signal?.addEventListener('abort', abort, { once: true })
      xhr.send(body)
    })
  }
}

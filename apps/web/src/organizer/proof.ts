export const proofAccept = '.pdf,.png,.jpg,.jpeg'
export const proofSizeError = 'The proof document must be 10 MB or smaller.'

export type ProofDocument = { id: string; name: string; mediaType: string }

export function isProofDocument(value: unknown): value is ProofDocument {
  return !!value && typeof value === 'object' &&
    'id' in value && typeof value.id === 'string' &&
    /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value.id) &&
    'name' in value && typeof value.name === 'string' && Boolean(value.name.trim()) &&
    'mediaType' in value && typeof value.mediaType === 'string' &&
    ['application/pdf', 'image/png', 'image/jpeg'].includes(value.mediaType)
}

export function proofSelectionError(file: File | null) {
  if (!file) return ''
  if (file.size > 10 * 1024 * 1024) return proofSizeError
  const extension = file.name.match(/\.(pdf|png|jpe?g)$/i)?.[1].toLowerCase()
  const expectedType = extension === 'pdf' ? 'application/pdf' : extension === 'png' ? 'image/png' : 'image/jpeg'
  if (file.size === 0 || !extension || (file.type && file.type !== expectedType)) {
    return 'Choose a PDF, PNG, or JPEG proof document.'
  }
  return ''
}

export async function proofContentError(file: File) {
  const invalid = 'The file content must match PDF, PNG, or JPEG.'
  try {
    const header = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as ArrayBuffer)
      reader.onerror = () => reject(reader.error)
      reader.readAsArrayBuffer(file.slice(0, 8))
    })
    const signature = /\.pdf$/i.test(file.name) ? [37, 80, 68, 70, 45]
      : /\.png$/i.test(file.name) ? [137, 80, 78, 71, 13, 10, 26, 10]
      : [255, 216, 255]
    const bytes = new Uint8Array(header)
    return file.size > signature.length && signature.every((byte, index) => bytes[index] === byte)
      ? ''
      : invalid
  } catch {
    return 'The proof file could not be read. Choose it again.'
  }
}

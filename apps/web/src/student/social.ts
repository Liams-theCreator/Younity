export const studentAvatarChanged = 'younity:student-avatar-changed'

export const socialPath = '/api/student/social'

export type StudentPerson = { id: string; name: string }
export type StudentConnection = {
  requestId: string
  state: 'incoming' | 'outgoing' | 'friend'
  person: StudentPerson & { avatarUrl: string | null }
}

export async function socialRequest<T>(request: typeof fetch, path: string, options?: RequestInit): Promise<T> {
  const response = await request(socialPath + path, { cache: 'no-store', ...options })
  if (!response.ok) {
    const error: unknown = await response.json().catch(() => null)
    if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
      throw new Error(error.message)
    }
    throw new Error('This request could not be completed. Please try again.')
  }
  return (response.status === 204 ? undefined : await response.json()) as T
}

export async function avatarSelectionError(file: File) {
  const signature = file.type === 'image/png' ? [137, 80, 78, 71, 13, 10, 26, 10]
    : file.type === 'image/jpeg' ? [255, 216, 255] : null
  const message = 'Choose a valid PNG or JPEG avatar up to 2 MB.'
  if (!signature || file.size <= signature.length || file.size > 2 * 1024 * 1024) return message
  const bytes = new Uint8Array(await file.slice(0, signature.length).arrayBuffer())
  return signature.every((value, index) => bytes[index] === value) ? '' : message
}

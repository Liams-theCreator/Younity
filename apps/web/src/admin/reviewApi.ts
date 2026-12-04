import { ReviewError, type ReviewRequestContext } from './model'

export function object(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ReviewError('unavailable')
  return value as Record<string, unknown>
}

export function text(value: unknown, nonempty = true): string {
  if (typeof value !== 'string' || (nonempty && !value.trim())) throw new ReviewError('unavailable')
  return value
}

export function date(value: unknown): string {
  const result = text(value)
  if (!Number.isFinite(Date.parse(result))) throw new ReviewError('unavailable')
  return result
}

export function uuid(value: unknown): string {
  const result = text(value)
  if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(result)) throw new ReviewError('unavailable')
  return result
}

export async function response(path: string, context: ReviewRequestContext, kind: 'list' | 'detail' | 'mutation', options?: RequestInit) {
  context.signal.throwIfAborted()
  const result = await context.request(path, { ...options, credentials: 'include', cache: 'no-store', signal: context.signal })
  if (result.ok) return result
  if (result.status === 403) throw new ReviewError('forbidden')
  if (result.status === 404 && kind !== 'list') throw new ReviewError('not-found')
  if (result.status === 409 || result.status === 412) throw new ReviewError('conflict')
  if (result.status === 400 || result.status === 422) throw new ReviewError('validation')
  // requestProtected handles session expiry on 401. Never retry a decision here.
  throw new ReviewError('unavailable')
}

export async function json(result: Response): Promise<unknown> {
  try { return await result.json() } catch { throw new ReviewError('unavailable') }
}

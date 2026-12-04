import { ReviewError, type ReviewRequestContext } from './model'

export type ManagedRole = 'STUDENT' | 'ORGANIZER'
export type AdminAccount = {
  id: string
  firstName: string
  lastName: string
  email: string
  role: ManagedRole | 'ADMIN'
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED'
  emailVerifiedAt: string | null
  createdAt: string
}

export const adminUserRoleLabels = { STUDENT: 'Student', ORGANIZER: 'Organizer', ADMIN: 'Administrator' }
export const adminUserStatusLabels = { PENDING: 'Pending', ACTIVE: 'Active', SUSPENDED: 'Suspended' }

class AdminUsersError extends ReviewError {
  constructor(kind: ReviewError['kind'], message: string) {
    super(kind)
    this.message = message
  }
}

const base = '/api/admin/users'
const unavailable = 'The account request could not be completed. Try again.'

async function requestUsers(path: string, { request, signal }: ReviewRequestContext, options?: RequestInit) {
  const response = await request(path, { ...options, signal, cache: 'no-store' }).catch(() => {
    throw new AdminUsersError('unavailable', unavailable)
  })
  if (response.ok) return response
  if (response.status === 401 || response.status === 403) {
    throw new AdminUsersError('forbidden', 'Administrator access is required.')
  }
  if (response.status === 404) throw new AdminUsersError('not-found', 'Account not found.')
  if (response.status === 400 || response.status === 409) {
    const payload = await response.json().catch(() => null) as { message?: unknown } | null
    const message = payload?.message
    const details = typeof message === 'string' ? message : Array.isArray(message)
      ? message.filter(value => typeof value === 'string').join(' ')
      : ''
    throw new AdminUsersError(response.status === 409 ? 'conflict' : 'validation', details || unavailable)
  }
  throw new AdminUsersError('unavailable', unavailable)
}

async function read<T>(response: Response): Promise<T> {
  return await response.json().catch(() => {
    throw new AdminUsersError('unavailable', unavailable)
  }) as T
}

function accountPath(id: string) {
  return `${base}/${encodeURIComponent(id)}`
}

export const adminUsers = {
  async list(query: string, page: number, context: ReviewRequestContext) {
    const params = new URLSearchParams({ q: query, page: String(page) })
    return read<{ items: AdminAccount[]; page: number; hasNextPage: boolean }>(
      await requestUsers(`${base}?${params}`, context),
    )
  },
  async get(id: string, context: ReviewRequestContext) {
    return read<AdminAccount>(await requestUsers(accountPath(id), context))
  },
  async edit(id: string, input: Pick<AdminAccount, 'firstName' | 'lastName'>, context: ReviewRequestContext) {
    return read<AdminAccount>(await requestUsers(accountPath(id), context, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    }))
  },
  async changeRole(id: string, role: ManagedRole, context: ReviewRequestContext) {
    return read<AdminAccount>(await requestUsers(`${accountPath(id)}/role`, context, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role }),
    }))
  },
  async deactivate(id: string, context: ReviewRequestContext) {
    return read<AdminAccount>(await requestUsers(`${accountPath(id)}/deactivation`, context, { method: 'PATCH' }))
  },
  async reactivate(id: string, context: ReviewRequestContext) {
    return read<AdminAccount>(await requestUsers(`${accountPath(id)}/reactivation`, context, { method: 'PATCH' }))
  },
  async remove(id: string, context: ReviewRequestContext) {
    const response = await requestUsers(accountPath(id), context, { method: 'DELETE' })
    if (response.status !== 204) throw new AdminUsersError('unavailable', unavailable)
  },
}

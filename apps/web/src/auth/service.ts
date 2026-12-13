import {
  LoginError,
  LogoutError,
  type LoginCredentials,
  type SessionUser,
} from './model'
import { parseSessionUser } from './parseSessionUser'
import { apiRequest } from '../api/client'

export async function readForbiddenCode(response: Response): Promise<string | null> {
  if (response.status !== 403) return null
  const data: unknown = await response.json().catch(() => null)
  return typeof data === 'object' && data !== null && 'code' in data && typeof data.code === 'string'
    ? data.code
    : null
}

async function forbiddenLoginError(response: Response): Promise<LoginError> {
  const code = await readForbiddenCode(response)
  return new LoginError(code === 'EMAIL_NOT_VERIFIED' || code === 'ACCOUNT_SUSPENDED' ? code : 'ACCOUNT_UNAVAILABLE')
}

export async function getSession(
  request: typeof fetch = apiRequest,
): Promise<SessionUser | null> {
  try {
    const started = Date.now()
    const response = await request('/api/auth/me', {
      credentials: 'include',
      cache: 'no-store',
    })

    if (response.status === 204 || response.status === 401) return null

    if (response.status === 403) {
      throw await forbiddenLoginError(response)
    }

    if (response.status !== 200) {
      throw new LoginError('SERVICE_UNAVAILABLE')
    }

    const data: unknown = await response.json().catch(() => null)

    const user = parseSessionUser(data)
    const remaining = response.headers.get('X-Session-Remaining')
    const extensions = Number(response.headers.get('X-Session-Extensions'))
    if (remaining && Number.isFinite(Number(remaining))) {
      user.timing = { deadline: started + Number(remaining), extensions }
    }
    return user
  } catch (cause) {
    if (cause instanceof LoginError) throw cause
    throw new LoginError('NETWORK_ERROR')
  }
}

export async function login(
  credentials: LoginCredentials,
  request: typeof fetch = apiRequest,
): Promise<SessionUser> {
  try {
    const response = await request('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(credentials),
    })

    if (response.status === 401) {
      throw new LoginError('INVALID_CREDENTIALS')
    }

    if (response.status === 403) {
      throw await forbiddenLoginError(response)
    }

    if (!response.ok) {
      throw new LoginError('SERVICE_UNAVAILABLE')
    }

    // Finish the login response before a redirect can interrupt its body.
    await response.text()
    const user = await getSession(request)

    if (user === null) {
      throw new LoginError('SESSION_NOT_ESTABLISHED')
    }

    return user
  } catch (cause) {
    if (cause instanceof LoginError) throw cause
    throw new LoginError('NETWORK_ERROR')
  }
}

export async function logout(
  request: typeof fetch = apiRequest,
): Promise<void> {
  try {
    const response = await request('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    })

    if (
      response.status !== 200 &&
      response.status !== 204 &&
      response.status !== 401
    ) {
      throw new LogoutError('SERVICE_UNAVAILABLE')
    }

    // Finish the logout response before a redirect can interrupt its body.
    await response.text()
    const user = await getSession(request)

    if (user !== null) {
      throw new LogoutError('SESSION_STILL_ACTIVE')
    }
  } catch (cause) {
    if (cause instanceof LogoutError) throw cause

    if (cause instanceof LoginError && cause.code !== 'NETWORK_ERROR') {
      throw new LogoutError('SERVICE_UNAVAILABLE')
    }

    throw new LogoutError('NETWORK_ERROR')
  }
}

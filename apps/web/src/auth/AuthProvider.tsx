import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AuthContext, type AuthState } from './AuthContext'
import {
  LoginError,
  LogoutError,
  type LoginCredentials,
  type SessionUser,
} from './model'
import { getSession, login, logout, readForbiddenCode } from './service'
import { getAuthDestination } from './getAuthDestination'
import { DraftRecovery } from './draftRecovery'
import SessionWarning from './SessionWarning'
import { apiRequest } from '../api/client'

// Serialize writes to the shared cookie across tabs. The API still arbitrates
// generation conflicts for clients without Web Locks.
function changeSession<T>(operation: () => Promise<T>): Promise<T> {
  return navigator.locks
    ? navigator.locks.request('younity-session', operation)
    : operation()
}

const loadingState: AuthState = {
  status: 'loading',
  user: null,
  error: null,
}

const anonymousState: Extract<AuthState, { status: 'anonymous' }> = {
  status: 'anonymous',
  user: null,
  error: null,
}

export default function AuthProvider({
  children,
}: {
  children: ReactNode
}) {
  const [state, setState] = useState<AuthState>(loadingState)

  const [recovery] = useState(() => new DraftRecovery())
  const channel = useRef<BroadcastChannel | null>(null)
  const requestId = useRef(0)
  const hadSession = useRef(false)
  const pendingLogin = useRef<Promise<SessionUser> | null>(null)
  const pendingLogout = useRef<Promise<void> | null>(null)

  const loadSession = useCallback(() => {
    const currentRequest = ++requestId.current

    return getSession().then(
      (user) => {
        if (currentRequest !== requestId.current) return

        if (user !== null) {
          recovery.restrictTo(user.id)
          hadSession.current = true
        } else if (hadSession.current) recovery.expire()
        setState(
          user === null
            ? hadSession.current ? { ...anonymousState, reason: 'expired' } : anonymousState
            : {
                status: 'authenticated',
                user,
                error: null,
              },
        )
      },
      (cause) => {
        if (currentRequest !== requestId.current) return

        if (
          cause instanceof LoginError &&
          (cause.code === 'EMAIL_NOT_VERIFIED' || cause.code === 'ACCOUNT_SUSPENDED')
        ) {
          recovery.clear()
          hadSession.current = false
          setState({
            status: 'anonymous',
            user: null,
            error: null,
            reason: cause.code === 'ACCOUNT_SUSPENDED' ? 'account-suspended' : 'email-unverified',
          })
          return
        }

        recovery.expire()
        setState({
          status: 'error',
          user: null,
          error: 'We could not check your session. Please try again.',
          operation: 'session',
        })
      },
    )
  }, [recovery])

  const refreshSession = useCallback(
    async (options?: { background?: boolean }) => {
      if (pendingLogin.current || pendingLogout.current) return

      if (!options?.background) setState(loadingState)
      await loadSession()
    },
    [loadSession],
  )

  const signIn = useCallback(async (credentials: LoginCredentials) => {
    if (pendingLogin.current || pendingLogout.current) {
      throw new LoginError('SERVICE_UNAVAILABLE')
    }

    const currentRequest = ++requestId.current
    const operation = changeSession(() => login(credentials))

    pendingLogin.current = operation

    try {
      const user = await operation

      if (currentRequest !== requestId.current) return

      recovery.restrictTo(user.id)
      channel.current?.postMessage('login')
      hadSession.current = true
      setState({
        status: 'authenticated',
        user,
        error: null,
      })
    } finally {
      if (pendingLogin.current === operation) {
        pendingLogin.current = null
      }
    }
  }, [recovery])

  const signOut = useCallback((): Promise<void> => {
    if (pendingLogout.current) {
      return pendingLogout.current
    }

    const currentRequest = ++requestId.current
    recovery.clear()
    const loginToFinish = pendingLogin.current

    setState(loadingState)

    const operation: Promise<void> = (async () => {
      try {
        // Let an earlier login finish before clearing its cookie.
        if (loginToFinish) {
          await loginToFinish.catch(() => undefined)
        }

        await changeSession(() => logout())
        channel.current?.postMessage('logout')

        if (currentRequest === requestId.current) {
          hadSession.current = false
          setState(anonymousState)
        }
      } catch (cause) {
        if (currentRequest === requestId.current) {
          setState({
            status: 'error',
            user: null,
            error:
              cause instanceof LogoutError
                ? cause.message
                : 'We could not confirm sign-out. Please try again.',
            operation: 'logout',
          })
        }

        throw cause
      }
    })().finally(() => {
      if (pendingLogout.current === operation) {
        pendingLogout.current = null
      }
    })

    pendingLogout.current = operation

    return operation
  }, [recovery])

  const requestProtected = useCallback(
    async (
      input: RequestInfo | URL,
      options?: RequestInit,
      request: typeof fetch = apiRequest,
    ): Promise<Response> => {
      const sessionRequest = requestId.current

      const response = await request(input, {
        ...options,
        credentials: 'include',
      })

      const suspended = response.status === 403 &&
        await readForbiddenCode(response.clone()) === 'ACCOUNT_SUSPENDED'

      if (
        (response.status === 401 || suspended) &&
        sessionRequest === requestId.current &&
        !pendingLogin.current &&
        !pendingLogout.current
      ) {
        requestId.current += 1
        if (suspended) recovery.clear()
        else recovery.expire()
        hadSession.current = !suspended

        setState({
          status: 'anonymous',
          user: null,
          error: null,
          reason: suspended ? 'account-suspended' : 'expired',
        })
      }

      return response
    },
    [recovery],
  )

  useEffect(() => {
    void loadSession()
    function restore(event: PageTransitionEvent) {
      // A frozen document may have missed logout or account changes.
      if (event.persisted) {
        recovery.expire()
        void refreshSession()
      }
    }
    window.addEventListener('pageshow', restore)
    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel('younity-session')
      channel.current.onmessage = ({ data }) => {
        if (data === 'logout') {
          recovery.clear()
          hadSession.current = false
        }
        void refreshSession({ background: true })
      }
    }

    return () => {
      window.removeEventListener('pageshow', restore)
      channel.current?.close()
      recovery.clear()
      requestId.current += 1
    }
  }, [loadSession, recovery, refreshSession])

  const check = useCallback(() => refreshSession({ background: true }), [refreshSession])
  async function extend() {
    const user = state.user
    if (!user?.timing || pendingLogout.current) return
    const headers = {
      'X-Session-User': String(user.id),
      'X-Session-Extensions': String(user.timing.extensions),
    }
    const result = await changeSession(() => apiRequest('/api/auth/extend', { method: 'POST', headers }))
    if (result.ok) channel.current?.postMessage('extended')
    else if (![401, 403, 409].includes(result.status)) throw new Error()
    await check()
  }

  const destination =
    state.status === 'authenticated'
      ? getAuthDestination(state.user)
      : null

  return (
    <AuthContext.Provider
      value={{
        ...state,
        recovery,
        destination,
        refreshSession,
        signIn,
        signOut,
        requestProtected,
      }}
    >
      {children}
      {state.user?.timing && <SessionWarning key={state.user.timing.deadline}
        timing={state.user.timing} extend={extend} check={check} />}
    </AuthContext.Provider>
  )
}
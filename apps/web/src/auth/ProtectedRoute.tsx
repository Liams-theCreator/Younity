import type { ReactNode } from 'react'
import type { AuthDestination } from './getAuthDestination'
import ReferenceIcon from '../components/ReferenceIcon'
import { useAuth } from './useAuth'
import styles from './SessionNotice.module.css'

type ProtectedRouteProps = {
  destination: AuthDestination
  children: ReactNode
  renderRedirect: (to: AuthDestination | '/login') => ReactNode
}

export default function ProtectedRoute({
  destination: requiredDestination,
  children,
  renderRedirect,
}: ProtectedRouteProps) {
  const auth = useAuth()

  if (auth.status === 'loading') {
    return <div className={styles.state}><p role="status">Checking your session…</p></div>
  }

  if (auth.status === 'error') {
    return (
      <section className={styles.state} aria-labelledby="session-check-title">
        <span className={styles.icon}><ReferenceIcon name="cloud_off" /></span>
        <h1 id="session-check-title">{auth.operation === 'logout' ? 'Could not sign out' : 'Could not check your session'}</h1>
        <p role="alert">{auth.error}</p>

        <button
          type="button"
          onClick={() => {
            if (auth.operation === 'logout') {
              void auth.signOut().catch(() => undefined)
            } else {
              void auth.refreshSession()
            }
          }}
        >
          {auth.operation === 'logout'
            ? 'Retry sign out'
            : 'Retry session check'}
        </button>
      </section>
    )
  }

  if (auth.status === 'anonymous') {
    return renderRedirect('/login')
  }

  if (auth.destination === null) {
    return (
      <p role="alert">
        Your account does not have access to this page.
        Please contact support.
      </p>
    )
  }

  if (auth.destination !== requiredDestination) {
    return renderRedirect(auth.destination)
  }

  return <>{children}</>
}
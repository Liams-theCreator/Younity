import { useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router'
import { apiRequest } from '../api/client'
import { AuthContext } from '../auth/AuthContext'
import { maskEmail, resolveVerification, rememberVerification, VERIFICATION_TTL_MINUTES, type VerificationContext } from '../auth/emailVerification'
import ReferenceIcon from '../components/ReferenceIcon'
import styles from './EmailVerificationPage.module.css'

function Frame({ title, children, verified = false }: { title: string; children: ReactNode; verified?: boolean }) {
  return <main className={styles.shell}>
    <section className={styles.card} aria-labelledby="verification-title">
      <Link className={styles.brand} to="/login">Younity<span>.</span></Link>
      <div className={styles.body}>
        <header className={styles.heading}>
          <span className={styles.icon} data-verified={verified}><ReferenceIcon name={verified ? 'check' : 'mail'} /></span>
          <h1 id="verification-title">{title}</h1>
        </header>
        {children}
      </div>
      <footer className={styles.footer}>
        <Link className={styles.signIn} to="/login">
          <ReferenceIcon name="arrow_back" /> {verified ? 'Go to sign in' : 'Back to sign in'}
        </Link>
      </footer>
    </section>
  </main>
}

export default function EmailVerificationPage() {
  const location = useLocation()
  const [params] = useSearchParams()
  const context = resolveVerification(location.state?.verification)
  const email = params.get('email') ?? context?.email ?? ''
  const registration = params.get('recover') !== '1' && !params.has('email') ? context : null
  return <VerificationForm key={location.key} initialEmail={email} registration={registration} />
}

function VerificationForm({ initialEmail, registration }: { initialEmail: string; registration: VerificationContext | null }) {
  const auth = useContext(AuthContext)
  const refreshSession = auth?.refreshSession
  const [email, setEmail] = useState(initialEmail)
  const [code, setCode] = useState('')
  const [recoveryToken, setRecoveryToken] = useState(registration?.recoveryToken)
  const [deliveryFailed, setDeliveryFailed] = useState(registration?.deliveryFailed ?? false)
  const [unavailable, setUnavailable] = useState(false)
  const [verified, setVerified] = useState(false)
  const [sessionCreated, setSessionCreated] = useState(false)
  const [busy, setBusy] = useState<'verify' | 'resend' | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const emailInput = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  async function verify() {
    if (request.current || verified || invalid) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true); setError('')
    try {
      const response = await apiRequest('/api/email-verification/verify-email', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal, body: JSON.stringify({ token }),
      })
      if (controller.signal.aborted) return
      if (response.status === 400) setInvalid(true)
      else if (!response.ok) setError('We could not verify your email. Please try again.')
      else {
        const result: unknown = await response.json().catch(() => null)
        if (result && typeof result === 'object' && 'sessionCreated' in result && result.sessionCreated === true && auth) {
          await auth.refreshSession()
          if (!controller.signal.aborted) setSessionCreated(true)
        }
        if (!controller.signal.aborted) setVerified(true)
      }
    } catch {
      if (!controller.signal.aborted) setError('Unable to connect. Check your connection and try again.')
    } finally {
      if (!controller.signal.aborted) { request.current = null; setBusy(false) }
    }
  }
  if (sessionCreated && auth?.destination) return <Navigate to={auth.destination} replace />

  return <Frame title={verified ? 'Email verified' : 'Verify email'} verified={verified}>
    <p className={styles.intro}>{verified ? 'Your email is verified. You can now sign in to Younity.' : 'Confirm your email address to finish setting up your account.'}</p>
    {!verified && !invalid && (
      <p className={styles.expiry}><ReferenceIcon name="schedule" /> Verification links expire after {VERIFICATION_TTL_MINUTES} minutes.</p>
    )}
    {error && <p className={styles.error} role="alert">{error}</p>}
    {!verified && (invalid ? <>
      <p className={styles.error} role="alert">This link is no longer valid</p>
      <PublicRecoveryForm initialEmail={email} />
    </> : <button className={styles.primary} disabled={busy} onClick={() => { void verify() }}>{busy ? 'Verifying…' : 'Verify email'}</button>)}
  </Frame>
}

function RegistrationWaiting({ context }: { context: VerificationContext }) {
  const navigate = useNavigate()
  const auth = useContext(AuthContext)
  const refreshSession = auth?.refreshSession
  const [verification, setVerification] = useState(context)
  const current = useRef(context)
  const [status, setStatus] = useState<RecoveryStatus | null>(null)
  const [checking, setChecking] = useState(true)
  const [busy, setBusy] = useState(false)
  const [expiredSession, setExpiredSession] = useState(false)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [now, setNow] = useState(Date.now)
  const request = useRef<AbortController | null>(null)
  const persist = useCallback((state: RecoveryStatus) => {
    const previous = current.current
    const next = { ...previous, resendAvailableAt: state.expiresAt ? Date.parse(state.expiresAt) : 0,
      deliveryFailed: state.expiresAt || state.verified ? false : state.deliveryFailed ?? previous.deliveryFailed }
    if (next.resendAvailableAt !== previous.resendAvailableAt || next.deliveryFailed !== previous.deliveryFailed) {
      current.current = rememberVerification(next)
      setVerification(current.current)
      // Keep history state current as well, including when session storage is unavailable.
      void navigate('/verify-email', { replace: true, state: { verification: current.current } })
    }
    setStatus(state)
    setNow(Date.now())
  }, [navigate])

  useEffect(() => {
    if (!recoveryToken) return
    const controller = new AbortController()
    async function checkStatus() {
      try {
        const response = await apiRequest('/api/email-verification/recovery-status', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          signal: controller.signal, body: JSON.stringify({ recoveryToken }),
        })
        if (controller.signal.aborted || request.current) return
        if (response.status === 401) setRecoveryToken(undefined)
        if (!response.ok) return
        const state = await response.json()
        if (controller.signal.aborted || request.current) return
        setUnavailable(state.unavailable === true)
        if (state.verified === true && state.unavailable === false) {
          setVerified(true)
          await refreshSession?.({ background: true })
        }
        if (state.expiresAt) setDeliveryFailed(false)
      } catch { /* The code form remains usable if the status check fails. */ }
    }
    void checkStatus()
    window.addEventListener('focus', checkStatus)
    return () => {
      controller.abort()
      window.removeEventListener('focus', checkStatus)
    }
  }, [recoveryToken, refreshSession])

  async function submit(action: 'verify' | 'resend') {
    if (request.current || verified || emailInput.current?.reportValidity() === false) return
    const controller = new AbortController()
    request.current = controller
    setBusy(action)
    setError('')
    setNotice('')
    const address = email.trim().toLowerCase()
    const headers = { 'Content-Type': 'application/json' }
    const options = { method: 'POST', headers, signal: controller.signal }
    try {
      if (action === 'verify') {
        const response = await apiRequest('/api/email-verification/verify-email', {
          ...options, body: JSON.stringify({ email: address, code }),
        })
        if (response.status === 400) throw new Error('Code is incorrect, expired, already used, or has reached its attempt limit. Try again or request a new code.')
        if (response.status === 429) throw new Error('Too many requests. Please try again shortly.')
        if (!response.ok) throw new Error('We could not verify your email. Please try again.')
        const result = await response.json()
        if (controller.signal.aborted) return
        if (result.sessionCreated === true && auth) {
          await auth.refreshSession()
          if (!controller.signal.aborted) setSessionCreated(true)
        }
        if (!controller.signal.aborted) setVerified(true)
      } else {
        let response = recoveryToken ? await apiRequest('/api/email-verification/retry', {
          ...options, body: JSON.stringify({ recoveryToken }),
        }) : null
        if (response?.status === 401) {
          if (controller.signal.aborted) return
          setRecoveryToken(undefined)
          response = null
        }
        if (!response) {
          response = await apiRequest('/api/auth/resend-verification', {
            ...options, body: JSON.stringify({ email: address }),
          })
        }
        if (response.status === 429) throw new Error('Please wait one minute between code requests.')
        if (!response.ok) throw new Error('We could not complete your request. Please try again.')
        const result = await response.json()
        if (controller.signal.aborted) return
        if (result.verified === true && result.unavailable === false) {
          setVerified(true)
          return
        }
        if (result.unavailable === true) {
          setUnavailable(true)
          return
        }
        setDeliveryFailed(result.deliveryFailed === true)
        if (result.deliveryFailed !== true) {
          if (registration?.recoveryToken && result.expiresAt) {
            const expiry = Date.parse(result.expiresAt)
            if (Number.isFinite(expiry)) rememberVerification({ ...registration, deliveryFailed: false, resendAvailableAt: expiry })
          }
          setCode('')
          setNotice('If this address belongs to an account awaiting verification, check your inbox and spam folder.')
        }
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error && !(cause instanceof TypeError) ? cause.message : 'Unable to connect. Check your connection and try again.')
    } finally {
      if (!controller.signal.aborted) { request.current = null; setBusy(null) }
    }
  }

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void submit('verify')
  }

  if ((sessionCreated || (verified && recoveryToken && auth?.user?.email === email)) && auth?.destination) return <Navigate to={auth.destination} replace />
  return <Frame title={verified ? 'Email verified' : 'Enter verification code'} verified={verified}>
    {verified ? <p className={styles.intro}>Your email is verified. You can now sign in to Younity.</p> : unavailable
      ? <p className={styles.intro}>Please return to sign in for account assistance.</p> : <>
      <p className={styles.intro}>Enter the six-digit code from your email. Codes expire after {VERIFICATION_TTL_MINUTES} minutes.</p>
      {recoveryToken && <p className={styles.address}>{maskEmail(email)}</p>}
      {deliveryFailed && <p className={styles.warning}>Your account was created, but we could not send the code. Try resending it in one minute.</p>}
      <form className={styles.resend} onSubmit={verify} aria-busy={busy !== null}>
        {!recoveryToken && <>
          <label htmlFor="verification-email">Registration email</label>
          <input ref={emailInput} id="verification-email" type="email" autoComplete="email" maxLength={255} required
            value={email} onChange={(event) => setEmail(event.target.value)} />
        </>}
        <label htmlFor="verification-code">Verification code</label>
        <input id="verification-code" type="text" inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value)} />
        {error && <p className={styles.error} role="alert">{error}</p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}
        <button className={styles.primary} disabled={busy !== null} type="submit">{busy === 'verify' ? 'Verifying…' : 'Verify email'}</button>
        <button className={styles.signIn} disabled={busy !== null} type="button" onClick={() => { void submit('resend') }}>
          {busy === 'resend' ? 'Sending…' : 'Resend code'}
        </button>
      </form>
    </>}
  </Frame>
}

import YounityLogo from '../components/YounityLogo'
import { useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router'
import { apiRequest } from '../api/client'
import { AuthContext } from '../auth/AuthContext'
import { maskEmail, rememberVerification, resolveVerification, RESEND_COOLDOWN_MS, VERIFICATION_TTL_MINUTES, type VerificationContext } from '../auth/emailVerification'
import ReferenceIcon from '../components/ReferenceIcon'
import styles from './EmailVerificationPage.module.css'

function Frame({ title, children, verified = false }: { title: string; children: ReactNode; verified?: boolean }) {
  return <main className={styles.shell}>
    <section className={styles.card} aria-label="Email verification">
      <Link className={styles.brand} to="/login"><YounityLogo /></Link>
      <div className={styles.body}>
        <header className={styles.heading}>
          <span className={styles.icon} data-verified={verified}><ReferenceIcon name={verified ? 'check' : 'mail'} /></span>
          <h1>{title}</h1>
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
  const registration = params.get('recover') !== '1' && !params.has('email') && !params.has('token') ? context : null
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
  const [deadline, setDeadline] = useState(registration?.resendAvailableAt ?? 0)
  const [now, setNow] = useState(Date.now)
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000))
  const coolingDown = seconds > 0

  useEffect(() => {
    if (!coolingDown) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [coolingDown])

  function startCooldown(deliveryFailed = registration?.deliveryFailed ?? false) {
    const start = Date.now()
    const resendAvailableAt = start + RESEND_COOLDOWN_MS
    setNow(start)
    setDeadline(resendAvailableAt)
    if (registration && registration.email === email) {
      rememberVerification({ ...registration, deliveryFailed, resendAvailableAt })
    }
  }

  const emailInput = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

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
    if (action === 'resend' && coolingDown) return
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
        if (controller.signal.aborted) return
        if (response.status === 429) {
          startCooldown()
          throw new Error('Please wait one minute between code requests.')
        }
        if (!response.ok) throw new Error('We could not complete your request. Please try again.')
        const result = await response.json()
        if (controller.signal.aborted) return
        if (result.verified === true && result.unavailable === false) {
          setVerified(true)
          await refreshSession?.({ background: true })
          return
        }
        if (result.unavailable === true) {
          setUnavailable(true)
          return
        }
        startCooldown(result.deliveryFailed === true)
        setDeliveryFailed(result.deliveryFailed === true)
        if (result.deliveryFailed !== true) {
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
      <p className={styles.intro}>Enter the six-digit code from your email.</p>
      <p className={styles.expiry}><ReferenceIcon name="schedule" /> Codes expire after {VERIFICATION_TTL_MINUTES} minutes.</p>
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
        <button className={styles.signIn} disabled={busy !== null || coolingDown} type="button" onClick={() => { void submit('resend') }}>
          {busy === 'resend' ? 'Sending…' : coolingDown ? `Resend code in ${seconds}s` : 'Resend code'}
        </button>
      </form>
    </>}
  </Frame>
}

import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { apiRequest } from '../api/client'
import AuthPageLayout from '../components/AuthPageLayout'
import PasswordFeedback from '../components/PasswordFeedback'
import { meetsMinimumPasswordStrength } from '../registration/passwordStrength'
import layout from '../components/AuthPageLayout.module.css'
import form from '../components/LoginForm.module.css'
import styles from './LoginPage.module.css'

export default function PasswordResetPage({ reset = false }: { reset?: boolean }) {
  const token = useLocation().hash.slice(1)
  // Remount both password fields and isolate late responses to the old form.
  return <RecoveryForm key={reset ? 'reset:' + token : 'request'} reset={reset} token={token} />
}

function RecoveryForm({ reset, token }: { reset: boolean; token: string }) {
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [invalid, setInvalid] = useState(reset && !/^[a-f0-9]{64}$/.test(token))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    if (reset && !meetsMinimumPasswordStrength(password)) {
      return setError('Please meet all the password requirements.')
    }
    if (reset && password !== data.get('confirm')) {
      return setError('The passwords don’t match. Please try again.')
    }
    setBusy(true)
    setError('')
    try {
      const response = await apiRequest(reset ? '/api/auth/reset-password' : '/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reset ? { token, password } : { email: data.get('email') }),
      })
      if (response.status === 429) return setError('Too many attempts. Please try again in a minute.')
      if (reset && response.status === 400) return setInvalid(true)
      if (!response.ok) throw new Error()
      setPassword('')
      setDone(true)
    } catch {
      setError('Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthPageLayout variant="login">
      <div className={styles.frame}>
        <section className={layout.card}>
          <h1 className={layout.title}>{reset ? 'Choose a new password' : 'Forgot your password?'}</h1>
          <div className={styles.formArea}>
            {invalid ? (
              <p role="alert">This link is invalid or has expired. <Link className="underline" to="/forgot-password">Request a new link</Link></p>
            ) : done ? (
              <p role="status">{reset
                ? 'Your password has been changed. Sign in with your new password.'
                : 'If this email belongs to a verified account, check your inbox and spam folder for a reset link. It expires in 30 minutes.'}</p>
            ) : (
              <form className={form.form} onSubmit={submit} aria-busy={busy}>
                {reset ? (
                  <>
                    <div>
                      <label className={form.label} htmlFor="new-password">New password</label>
                      <input className={`${form.input} ${form.recoveryInput}`} id="new-password"
                        type="password" autoComplete="new-password" required maxLength={128}
                        value={password} onChange={event => setPassword(event.target.value)} />
                      <PasswordFeedback password={password} />
                    </div>
                    <div>
                      <label className={form.label} htmlFor="confirm">Confirm new password</label>
                      <input className={`${form.input} ${form.recoveryInput}`} id="confirm" name="confirm"
                        type="password" autoComplete="new-password" required maxLength={128} />
                    </div>
                  </>
                ) : (
                  <>
                    <p className={layout.subtitle}>Enter your account email to receive a password reset link.</p>
                    <div>
                      <label className={form.label} htmlFor="email">Email address</label>
                      <input className={`${form.input} ${form.recoveryInput}`} id="email" name="email"
                        type="email" autoComplete="email" required maxLength={255} placeholder="you@example.com" />
                    </div>
                  </>
                )}
                {error && <p role="alert" className={form.error}>{error}</p>}
                <button className={form.submit} disabled={busy}>
                  {busy ? 'Please wait…' : reset ? 'Save new password' : 'Send reset link'}
                </button>
              </form>
            )}
          </div>
          <div className={styles.join}>
            <a href="/login">Back to sign in</a>
          </div>
        </section>
      </div>
    </AuthPageLayout>
  )
}

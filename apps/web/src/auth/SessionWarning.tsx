import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { SessionUser } from './model'
import styles from './SessionNotice.module.css'

export default function SessionWarning({ timing, extend, check }: {
  timing: NonNullable<SessionUser['timing']>
  extend: () => Promise<void>
  check: () => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [seconds, setSeconds] = useState(() => Math.ceil((timing.deadline - Date.now()) / 1000))
  useEffect(() => {
    function tick() {
      setSeconds(Math.ceil((timing.deadline - Date.now()) / 1000))
    }
    const timer = window.setInterval(tick, 1000)
    window.addEventListener('focus', tick)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', tick)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [timing])
  const expired = seconds <= 0
  useEffect(() => {
    if (expired) void check()
  }, [expired, check])
  const show = seconds <= 30 && !dismissed && !expired
  useLayoutEffect(() => {
    const element = dialog.current
    if (show) element?.showModal()
    return () => element?.close()
  }, [show])
  if (expired || seconds > 30) return null
  async function renew() {
    setBusy(true)
    try { await extend() } catch { setError(true) } finally { setBusy(false) }
  }
  return dismissed ? (
    <button className={styles.reminder} onClick={() => setDismissed(false)}>Session ending soon</button>
  ) : (
    <dialog ref={dialog} role="alertdialog" className={styles.state}
      aria-labelledby="session-heading" aria-describedby="session-action"
      onCancel={() => setDismissed(true)}>
      <h2 id="session-heading">Your session is ending soon</h2>
      <p id="session-action">{timing.extensions > 0
        ? 'Extend your session to keep working, or save your changes before you are signed out.'
        : 'Save your changes now. Sign in again to continue.'}</p>
      <p role="timer">{seconds} seconds remaining</p>
      {error && <p role="alert">Could not extend your session. Try again or save your work.</p>}
      {timing.extensions > 0 && <button disabled={busy} onClick={renew}>Extend session</button>}
      <button onClick={() => setDismissed(true)}>Return to work</button>
    </dialog>
  )
}

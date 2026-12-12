import YounityLogo from './YounityLogo'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/useAuth'
import StudentAvatar from '../student/StudentAvatar'
import { socialRequest, studentAvatarChanged } from '../student/social'
import type { AuthDestination } from '../auth/getAuthDestination'
import ReferenceIcon from './ReferenceIcon'
import styles from './ScrollHeader.module.css'

const accountLabels: Record<AuthDestination, string> = {
  '/student/dashboard': 'Edit profile',
  '/student/preferences': 'Continue registration',
  '/organizer/pending': 'Application status',
  '/organizer/status': 'Application status',
  '/organizer/approved': 'Application decision',
  '/organizer/': 'Organizer dashboard',
  '/admin/applications': 'Application reviews',
}

type Props = {
  destination: AuthDestination | null
  signOut?: () => Promise<void>
  showGuestActions?: boolean
  notifications?: ReactNode
}

function StudentAccountAvatar() {
  const { requestProtected } = useAuth()
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let pending: AbortController | undefined
    function load() {
      pending?.abort()
      const controller = new AbortController()
      pending = controller
      void socialRequest<{ avatarUrl: string | null }>(requestProtected, '/avatar', { signal: controller.signal })
        .then(result => { if (!controller.signal.aborted) setUrl(result.avatarUrl) })
        .catch(() => { if (!controller.signal.aborted) setUrl(null) })
    }

    load()
    window.addEventListener(studentAvatarChanged, load)
    return () => {
      pending?.abort()
      window.removeEventListener(studentAvatarChanged, load)
    }
  }, [requestProtected])

  return <StudentAvatar url={url} label="Profile photo" className={styles.avatar} />
}

export default function DiscoveryAccountNav({ destination, signOut, showGuestActions, notifications }: Props) {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const controls = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return

    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !controls.current?.contains(event.target)) {
        setOpen(false)
      }
    }

    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  return (
    <nav
      className={`${styles.header} ${styles.floating}`}
      aria-label="Account"
    >
      <Link to="/events" className={styles.brand} onClick={() => setOpen(false)}>
        <YounityLogo />
      </Link>

      {notifications && <div className={styles.notifications}>{notifications}</div>}
      {signOut ? (
        <div
          ref={controls}
          className={styles.controls}
          onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
          }}
          onKeyDown={event => {
            if (event.key === 'Escape' && open) {
              event.stopPropagation()
              setOpen(false)
              trigger.current?.focus()
            }
          }}
        >
          <button
            ref={trigger}
            type="button"
            className={styles.trigger}
            aria-label="Account menu"
            aria-expanded={open}
            aria-controls={menuId}
            onClick={() => setOpen(previous => !previous)}
          >
            {destination === '/student/dashboard' && user?.id
              ? <StudentAccountAvatar key={user.id} />
              : <span className={styles.avatar}><ReferenceIcon name="person" /></span>}
            <span className={styles.chevron}><ReferenceIcon name="expand_more" /></span>
          </button>

          <div id={menuId} className={styles.dropdown} hidden={!open}>
            {destination && (
              <Link to={destination === '/student/dashboard' ? '/student/profile' : destination} className={styles.accountItem} onClick={() => setOpen(false)}>
                <ReferenceIcon name="person" /> {accountLabels[destination]}
              </Link>
            )}
            {destination === '/student/dashboard' && (
              <>
                <Link to="/student/friends" className={styles.accountItem} onClick={() => setOpen(false)}>
                  <ReferenceIcon name="group" /> Friends
                </Link>
                <Link to="/student/bookings" className={styles.accountItem} onClick={() => setOpen(false)}>
                  <ReferenceIcon name="confirmation_number" /> My bookings
                </Link>
              </>
            )}
            <button
              type="button"
              className={styles.accountItem}
              onClick={() => {
                setOpen(false)
                void signOut().catch(() => undefined)
              }}
            >
              <ReferenceIcon name="logout" /> Sign out
            </button>
          </div>
        </div>
      ) : showGuestActions && (
        <div className={styles.guestActions}>
          <Link to="/login">Sign in</Link>
          <Link className={styles.join} to="/register/student">Join as a student</Link>
        </div>
      )}
    </nav>
  )
}

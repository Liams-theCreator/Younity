import { useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { EventUiError } from './model'
import styles from './events.module.css'

const myEventsHref = '/organizer/events?view=published'

export function EventIcon({ name }: { name: string }) {
  return (
    <span className={styles.icon} aria-hidden="true">
      {name}
    </span>
  )
}
export function OrganizerEventHeader({ notifications }: { notifications?: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false)
  const { user, signOut } = useAuth()
  const menu = useRef<HTMLDialogElement>(null)
  const { pathname } = useLocation()
  const eventsCurrent = pathname === '/organizer/events' || pathname.endsWith('/edit')
  return (
    <>
      <header className={styles.mobileBar}>
        <Link className={styles.brand} to="/organizer/events">
          <EventIcon name="hub" />Younity
        </Link>
        <div className={styles.mobileActions}>
          <button type="button" aria-label="Open organizer navigation" aria-haspopup="dialog" onClick={() => menu.current?.showModal()}>
            <EventIcon name="menu" />
          </button>
        </div>
      </header>
      <dialog ref={menu} className={styles.mobileDialog} aria-label="Organizer navigation" onClick={(event) => {
        if (event.target === event.currentTarget) menu.current?.close()
      }}>
        <div className={styles.drawerBody}>
          <div className={styles.drawerHeading}>
            <div className={styles.drawerIdentity}>
              <span className={styles.drawerMark}><EventIcon name="hub" /></span>
              <div>
                <strong>Younity</strong>
                <span className={styles.drawerWorkspace}>Organizer workspace</span>
              </div>
            </div>
            <button type="button" aria-label="Close organizer navigation" onClick={() => menu.current?.close()}>
              <EventIcon name="close" />
            </button>
          </div>
          <nav aria-label="Mobile organizer workspace">
            <NavLink to="/organizer/" end onClick={() => menu.current?.close()}><EventIcon name="dashboard" />Dashboard</NavLink>
            <Link to={myEventsHref} aria-current={eventsCurrent ? 'page' : undefined} onClick={() => menu.current?.close()}><EventIcon name="calendar_month" />My events</Link>
            <NavLink to="/organizer/events/new" onClick={() => menu.current?.close()}><EventIcon name="add_circle" />Create event</NavLink>
            <NavLink to="/organizer/bookings" onClick={() => menu.current?.close()}><EventIcon name="confirmation_number" />Bookings</NavLink>
            <Link className={styles.portalLink} to="/events" onClick={() => menu.current?.close()}>
              <EventIcon name="explore" />Events portal
            </Link>
          </nav>
          <div className={styles.drawerFooter}>
            {notifications && <div className={styles.sidebarInbox}>{notifications}</div>}
            <div className={styles.drawerAccount}>
              <span className={styles.drawerAvatar} aria-hidden="true">{user?.email.slice(0, 1).toUpperCase()}</span>
              <div>
                <strong>Organizer account</strong>
                {user?.email && <span title={user.email}>{user.email}</span>}
              </div>
              <button type="button" aria-label="Sign out" onClick={() => { void signOut().catch(() => undefined) }}>
                <EventIcon name="logout" />
              </button>
            </div>
          </div>
        </div>
      </dialog>
    <header className={styles.navbar} data-organizer-sidebar={collapsed ? 'collapsed' : 'expanded'}>
      <nav className={styles.navInner} aria-label="Organizer workspace">
        <div className={styles.desktopBrandRow}>
          <Link className={styles.brand} to="/organizer/events">
            <EventIcon name="hub" />
            <span className={styles.brandText}>Younity</span>
          </Link>
          <button
            className={styles.sidebarToggle}
            type="button"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(value => !value)}
          >
            <EventIcon name={collapsed ? 'menu' : 'menu_open'} />
          </button>
        </div>
        <div className={styles.navLinks}>
          <NavLink to="/organizer/" end title="Dashboard"><EventIcon name="dashboard" /><span className={styles.navLabel}>Dashboard</span></NavLink>
          <Link to={myEventsHref} aria-current={eventsCurrent ? 'page' : undefined} title="My events"><EventIcon name="calendar_month" /><span className={styles.navLabel}>My events</span></Link>
          <NavLink to="/organizer/events/new" title="Create event"><EventIcon name="add_circle" /><span className={styles.navLabel}>Create event</span></NavLink>
          <NavLink to="/organizer/bookings" title="Bookings"><EventIcon name="confirmation_number" /><span className={styles.navLabel}>Bookings</span></NavLink>
          <Link className={styles.portalLink} to="/events" title="Events portal">
            <EventIcon name="explore" /><span className={styles.navLabel}>Events portal</span>
          </Link>
        </div>
        <div className={styles.accountTools}>
          {notifications && <div className={styles.sidebarInbox}>{notifications}</div>}
          <details
            className={styles.account}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.currentTarget.open = false
                event.currentTarget.querySelector('summary')?.focus()
              }
            }}
          >
            <summary aria-label={user?.email ? `${user.email} Organizer account` : 'Organizer account'}>
              <span className={styles.avatar} aria-hidden="true">
                <EventIcon name="person" />
              </span>
              <span className={styles.accountInfo}>
                <span className={styles.accountEmail} title={user?.email}>
                  {user?.email}
                </span>
                {' '}<span className={styles.accountRole}>Organizer</span>
              </span>
              <EventIcon name="expand_more" />
            </summary>
            <div className={styles.accountMenu}>
              <Link to="/organizer/">Dashboard</Link>
              <button
                type="button"
                className={styles.signOut}
                onClick={() => {
                  void signOut().catch(() => undefined)
                }}
              >
                Sign out
              </button>
            </div>
          </details>
        </div>
      </nav>
    </header>
    </>
  )
}
export function EventState({
  loading,
  error,
  retry,
  unavailableTitle = 'Unable to load information',
}: {
  loading?: boolean
  error?: EventUiError
  retry?: () => void
  unavailableTitle?: string
}) {
  if (loading)
    return (
      <div className={styles.state} role="status">
        <EventIcon name="hourglass_top" />
        <p>Loading…</p>
        <div className={styles.skeleton} />
      </div>
    )
  if (!error) return null
  return (
    <section className={styles.state}>
      <EventIcon name={error.kind === 'forbidden' ? 'lock' : 'cloud_off'} />
      <h2>
        {error.kind === 'forbidden'
          ? 'Access restricted'
          : error.kind === 'not-found'
            ? 'Information unavailable'
            : unavailableTitle}
      </h2>
      <p role="alert">{error.message}</p>
      {retry && error.kind !== 'forbidden' && error.kind !== 'not-found' && (
        <button type="button" onClick={retry}>
          Try again
        </button>
      )}
    </section>
  )
}

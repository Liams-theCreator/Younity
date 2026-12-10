import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router'
import { useAuth } from '../auth/useAuth'
import AdminIcon from './AdminIcon'
import styles from './review.module.css'

export default function AdminHeader({ notifications }: { notifications?: ReactNode }) {
  const { user, signOut } = useAuth()
  return (
    <header data-admin-navigation className={styles.navbar}>
      <nav className={styles.navInner} aria-label="Account">
        <Link to="/admin/applications" className={styles.brand} aria-label="Younity Admin">
          <span className={styles.brandMark}><AdminIcon name="verified_user" /></span>
          <span className={styles.brandName}>Younity <small>Admin workspace</small></span>
        </Link>
        <div className={styles.navSections}>
          <NavLink to="/admin/applications" className={styles.navSection}><AdminIcon name="fact_check" />Application reviews</NavLink>
          <NavLink to="/admin/events" className={styles.navSection}><AdminIcon name="event" />Events</NavLink>
          <NavLink to="/admin/users" className={styles.navSection}><AdminIcon name="group" />Users</NavLink>
        </div>
        <div className={styles.accountTools}>
          {notifications && <div className={styles.notificationSlot}>{notifications}</div>}
          <div className={styles.account}>
            <span className={styles.avatar} aria-hidden="true">{user?.email.slice(0, 2).toUpperCase()}</span>
            <div className={styles.accountInfo}><strong>{user?.email}</strong><span>Administrator</span></div>
            <button type="button" className={styles.signOut} onClick={() => { void signOut().catch(() => undefined) }}>
              <AdminIcon name="logout" /> Sign out
            </button>
          </div>
        </div>
      </nav>
    </header>
  )
}

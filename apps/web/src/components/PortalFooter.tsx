import YounityLogo from './YounityLogo'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import styles from './PortalFooter.module.css'

type Props = {
  description: string
  home?: string
  children?: ReactNode
}

export default function PortalFooter({ description, home = '/events', children }: Props) {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.upper}>
          <div className={styles.identity}>
            <Link to={home} className={styles.brand}>
              <YounityLogo />
            </Link>
            <p>{home === '/events' ? 'Campus events, connected.' : description}</p>
          </div>
          <div className={styles.columns}>
            <div className={styles.column}>
              <h2>Platform</h2>
              {children ?? <nav aria-label="Platform footer">
                <Link to="/events">Events</Link>
                <Link to="/events#discovery">Discovery</Link>
                <Link to="/register/organizer">Organizers</Link>
              </nav>}
            </div>
            <div className={styles.column}>
              <h2>Resources</h2>
              <ul className={styles.resources}>
                <li><Link to="/help">Help Center</Link></li>
                <li><Link to="/privacy">Privacy</Link></li>
                <li><Link to="/terms">Terms</Link></li>
              </ul>
            </div>
          </div>
        </div>
        <div className={styles.bottom}>
          <p>© {new Date().getFullYear()} Younity. Built for campus communities.</p>
        </div>
      </div>
    </footer>
  )
}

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
            <form className={styles.subscription} onSubmit={event => event.preventDefault()}>
              <div className={styles.subscriptionControls}>
                <input type="email" required aria-label="Campus email address" placeholder="Enter your campus email" />
                <button type="submit">Subscribe</button>
              </div>
            </form>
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
          <div className={styles.social}>
            <button type="button" aria-label="Instagram">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
                <rect width="20" height="20" x="2" y="2" rx="5" />
                <circle cx="12" cy="12" r="4" />
                <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
              </svg>
            </button>
            <button type="button" aria-label="X">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
            </button>
            <button type="button" aria-label="LinkedIn">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round">
                <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z" />
                <rect width="4" height="12" x="2" y="9" />
                <circle cx="4" cy="4" r="2" />
              </svg>
            </button>
          </div>
        </div>
      </div>
    </footer>
  )
}

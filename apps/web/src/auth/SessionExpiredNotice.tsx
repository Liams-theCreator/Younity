import type { ReactNode } from 'react'
import ReferenceIcon from '../components/ReferenceIcon'
import styles from './SessionNotice.module.css'

export default function SessionExpiredNotice({ children }: { children?: ReactNode }) {
  return (
    <div className={styles.notice} role="status">
      <span className={styles.icon}><ReferenceIcon name="lock_clock" /></span>
      <div>
        <p className={styles.title}>Your session expired. Please sign in again.</p>
        {children}
      </div>
    </div>
  )
}

import type { ReactNode } from 'react'
import { Link } from 'react-router'
import ReferenceIcon from './ReferenceIcon'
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
        <div>
          <Link to={home} className={styles.brand}>
            <ReferenceIcon name="school" /> Younity
          </Link>
          <p>{description}</p>
        </div>
        {children}
      </div>
    </footer>
  )
}

import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import ReferenceIcon from '../components/ReferenceIcon'
import headerStyles from '../events/reference-event.module.css'
import StudentFriends from '../student/StudentFriends'
import styles from './StudentProfilePage.module.css'

export default function StudentFriendsPage() {
  const title = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    title.current?.focus()
  }, [])

  return (
    <main className={styles.page}>
      <header className={headerStyles.pageHeader}>
        <div>
          <h1 ref={title} tabIndex={-1}>Friends</h1>
          <p className={headerStyles.introduction}>Find students and manage friend requests.</p>
        </div>
        <Link to="/events" className={headerStyles.headerLink}>
          <ReferenceIcon name="arrow_back" /> Back to events
        </Link>
      </header>
      <StudentFriends />
    </main>
  )
}

import type { ReactNode } from 'react'
import { useLocation, useMatch } from 'react-router'
import { useAuth } from '../auth/useAuth'
import AdminHeader from '../admin/AdminHeader'
import { OrganizerEventHeader } from '../events/EventUi'
import DiscoveryAccountNav from './DiscoveryAccountNav'
import styles from '../notifications/NotificationInbox.module.css'

export default function LogoutButton({ notifications }: { notifications?: ReactNode }) {
  const { status, destination, signOut } = useAuth()
  const { pathname } = useLocation()
  const eventsRoute = useMatch('/events/*')
  const adminApplicationsRoute = useMatch('/admin/applications/*')
  const adminEventsRoute = useMatch('/admin/events')
  const adminUsersRoute = useMatch('/admin/users/*')
  const studentAccountRoute = ['/student/bookings', '/student/friends', '/student/profile'].includes(pathname)
  const organizerDashboardRoute = useMatch('/organizer/')
  const organizerEventsRoute = useMatch('/organizer/events/*')

  if (status !== 'authenticated') return null
  if (destination === '/organizer/' && (
    organizerDashboardRoute || organizerEventsRoute || pathname === '/organizer/bookings'
  )) return <OrganizerEventHeader notifications={notifications} />
  if ((adminApplicationsRoute || adminEventsRoute || adminUsersRoute) && destination === '/admin/applications') {
    return <AdminHeader notifications={notifications} />
  }
  if (!eventsRoute && !(studentAccountRoute && destination === '/student/dashboard')) {
    return notifications ? <div className={styles.topBar}>{notifications}</div> : null
  }

  return <DiscoveryAccountNav key={pathname} destination={destination} signOut={signOut} notifications={notifications} />
}

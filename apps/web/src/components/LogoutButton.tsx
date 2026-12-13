import type { ReactNode } from 'react'
import { matchPath, useLocation, useMatch } from 'react-router'
import { useAuth } from '../auth/useAuth'
import AdminHeader from '../admin/AdminHeader'
import { OrganizerEventHeader } from '../events/EventUi'
import DiscoveryAccountNav from './DiscoveryAccountNav'
import styles from '../notifications/NotificationInbox.module.css'

const routesWithoutHeader = [
  '/login',
  '/register/*',
  '/verify-email',
  '/student/preferences',
  '/organizer/application',
  '/organizer/pending',
  '/organizer/status',
  '/organizer/approved',
  '/terms',
  '/privacy',
  '/help',
]

export default function LogoutButton({ notifications }: { notifications?: ReactNode }) {
  const { status, destination, signOut } = useAuth()
  const { pathname } = useLocation()
  const eventsRoute = useMatch('/events/*')
  const organizationRoute = useMatch('/organizations/:organizationId')
  const adminApplicationsRoute = useMatch('/admin/applications/*')
  const adminEventsRoute = useMatch('/admin/events')
  const adminUsersRoute = useMatch('/admin/users/*')
  const studentAccountRoute = ['/student/bookings', '/student/friends', '/student/profile'].includes(pathname)
  const organizerDashboardRoute = useMatch('/organizer/')
  const organizerEventsRoute = useMatch('/organizer/events/*')

  if (eventsRoute || organizationRoute) {
    return (
      <DiscoveryAccountNav key={pathname} destination={destination}
        signOut={status === 'authenticated' ? signOut : undefined}
        showGuestActions={status !== 'loading'}
        notifications={status === 'authenticated' ? notifications : undefined} />
    )
  }
  if (status !== 'authenticated' || routesWithoutHeader.some(route => matchPath(route, pathname))) return null
  if (destination === '/organizer/' && (
    organizerDashboardRoute || organizerEventsRoute || pathname === '/organizer/bookings'
  )) return <OrganizerEventHeader notifications={notifications} />
  if ((adminApplicationsRoute || adminEventsRoute || adminUsersRoute) && destination === '/admin/applications') {
    return <AdminHeader notifications={notifications} />
  }
  if (!(studentAccountRoute && destination === '/student/dashboard')) {
    return notifications ? <div className={styles.topBar}>{notifications}</div> : null
  }

  return <DiscoveryAccountNav key={pathname} destination={destination} signOut={signOut} notifications={notifications} />
}

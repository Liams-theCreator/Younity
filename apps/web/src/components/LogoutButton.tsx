import { useLocation, useMatch } from 'react-router'
import { useAuth } from '../auth/useAuth'
import AdminHeader from '../admin/AdminHeader'
import { OrganizerEventHeader } from '../events/EventUi'
import DiscoveryAccountNav from './DiscoveryAccountNav'

export default function LogoutButton() {
  const { status, destination, signOut } = useAuth()
  const { pathname } = useLocation()
  const eventsRoute = useMatch('/events/*')
  const adminApplicationsRoute = useMatch('/admin/applications/*')
  const adminEventsRoute = useMatch('/admin/events')
  const adminUsersRoute = useMatch('/admin/users/*')
  const studentAccountRoute = pathname === '/student/bookings' || pathname === '/student/friends'
  const organizerDashboardRoute = useMatch('/organizer/')
  const organizerEventsRoute = useMatch('/organizer/events/*')

  if (status !== 'authenticated') return null
  if (destination === '/organizer/' && (
    organizerDashboardRoute || organizerEventsRoute || pathname === '/organizer/bookings'
  )) return <OrganizerEventHeader />
  if ((adminApplicationsRoute || adminEventsRoute || adminUsersRoute) && destination === '/admin/applications') return <AdminHeader />
  if (!eventsRoute && !(studentAccountRoute && destination === '/student/dashboard')) return null

  return <DiscoveryAccountNav key={pathname} destination={destination} signOut={signOut} />
}

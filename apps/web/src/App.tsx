import RouteAccessibility from './auth/RouteAccessibility'
import AuthProvider from './auth/AuthProvider'
import NotificationsProvider from './notifications/NotificationsProvider'
import NotificationInbox from './notifications/NotificationInbox'
import notificationStyles from './notifications/NotificationInbox.module.css'
import StudentPresenceProvider from './student/StudentPresenceProvider'
import AuthRoutes from './auth/AuthRoutes'
import LogoutButton from './components/LogoutButton'
import OrganizationStatusPage from './pages/OrganizationStatusPage'
import type { ApplicationReviewService } from './admin/model'
import { adminEventModerationService, type EventModerationService } from './admin/eventModeration'
import { adminReviewService } from './admin/service'
import type { EventServices } from './events/model'
import { organizerEventService } from './events/service'
import { productionStudentBookings, type StudentBookingsService } from './student/studentBookings'

type AppProps = {
  reviewService?: ApplicationReviewService
  eventServices?: EventServices
  moderationService?: EventModerationService
  studentBookingsService?: StudentBookingsService
}

export default function App({
  reviewService = adminReviewService,
  eventServices = organizerEventService,
  moderationService,
  studentBookingsService = productionStudentBookings,
}: AppProps = {}) {
  return (
    <AuthProvider>
      <RouteAccessibility />
      <StudentPresenceProvider>
        <LogoutButton />
        <NotificationsProvider>
          <div className={notificationStyles.globalInbox}>
            <NotificationInbox />
          </div>
        </NotificationsProvider>
        <AuthRoutes
          reviewService={reviewService}
          eventServices={eventServices}
          moderationService={moderationService ?? adminEventModerationService}
          studentBookingsService={studentBookingsService}
          pendingPage={<OrganizationStatusPage />}
        />
      </StudentPresenceProvider>
    </AuthProvider>
  )
}

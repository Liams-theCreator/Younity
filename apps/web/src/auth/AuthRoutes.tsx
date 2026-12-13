import { lazy, Suspense, type ReactNode } from 'react'
import {
  Link,
  Navigate,
  Route,
  Routes,
} from 'react-router'
import PublicInformationPage from '../pages/PublicInformationPage'
import LoginPage from '../pages/LoginPage'
import PasswordResetPage from '../pages/PasswordResetPage'
import StudentFriendsPage from '../pages/StudentFriendsPage'
import StudentProfilePage from '../pages/StudentProfilePage'
import StudentPreferencesPage from '../pages/StudentPreferencesPage'
import OrganizerDashboardPage from '../pages/OrganizerDashboardPage'
import StudentRegisterPage from '../pages/StudentRegisterPage'
import OrganizerRegisterPage from '../pages/OrganizerRegisterPage'
import OrganizationStatusPage from '../pages/OrganizationStatusPage'
import ProtectedRoute from './ProtectedRoute'
import EmailVerificationPage from '../pages/EmailVerificationPage'
import OrganizerDraftPage from '../pages/OrganizerDraftPage'
import OrganizerApprovalPage from '../pages/OrganizerApprovalPage'
import EventsPage from '../events/EventsPage'
import EventDetailPage from '../events/EventDetailPage'
import OrganizationHistoryPage from '../events/OrganizationHistoryPage'
import { useAuth } from './useAuth'
import AdminApplicationsPage from '../admin/AdminApplicationsPage'
import AdminApplicationDetailPage from '../admin/AdminApplicationDetailPage'
import type { EventModerationService } from '../admin/eventModeration'
import type { ApplicationReviewService } from '../admin/model'
import { unavailableEventServices, type EventServices } from '../events/model'
import EventCreationPage from '../events/EventCreationPage'
import OrganizerEventsPage from '../events/OrganizerEventsPage'
import OrganizerBookingsPage from '../events/OrganizerBookingsPage'
import type { StudentBookingsService } from '../student/studentBookings'

const AdminEventsPage = lazy(() => import('../admin/AdminEventsPage'))
const AdminUsersPage = lazy(() => import('../admin/AdminUsersPage'))
const StudentBookingsPage = lazy(() => import('../student/StudentBookingsPage'))

type AuthRoutesProps = {
  pendingPage: ReactNode
  reviewService?: ApplicationReviewService
  eventServices?: EventServices
  moderationService?: EventModerationService
  studentBookingsService?: StudentBookingsService
}

export default function AuthRoutes({
  pendingPage,
  reviewService,
  eventServices = unavailableEventServices,
  moderationService,
  studentBookingsService,
}: AuthRoutesProps) {
  const { destination } = useAuth()

  return (
    <Routes>
      <Route path="/terms" element={<PublicInformationPage page="terms" />} />
      <Route path="/privacy" element={<PublicInformationPage page="privacy" />} />
      <Route path="/help" element={<PublicInformationPage page="help" />} />
      <Route path="/organizer/events" element={<ProtectedRoute destination="/organizer/" renderRedirect={to => <Navigate to={to} replace />}><OrganizerEventsPage service={eventServices} /></ProtectedRoute>} />
      <Route path="/organizer/events/new" element={<ProtectedRoute destination="/organizer/" renderRedirect={to => <Navigate to={to} replace />}><EventCreationPage service={eventServices} /></ProtectedRoute>} />
      <Route path="/organizer/events/:eventId/edit" element={<ProtectedRoute destination="/organizer/" renderRedirect={to => <Navigate to={to} replace />}><EventCreationPage service={eventServices} /></ProtectedRoute>} />
      <Route path="/organizer/bookings" element={<ProtectedRoute destination="/organizer/" renderRedirect={to => <Navigate to={to} replace />}><OrganizerBookingsPage service={eventServices} /></ProtectedRoute>} />
      <Route
        path="/admin/applications"
        element={
          <ProtectedRoute
            destination="/admin/applications"
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            <AdminApplicationsPage service={reviewService} />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/applications/:applicationId"
        element={
          <ProtectedRoute
            destination="/admin/applications"
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            <AdminApplicationDetailPage service={reviewService} />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin/events"
        element={
          <ProtectedRoute
            destination="/admin/applications"
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            <Suspense fallback={<p role="status">Loading event moderation…</p>}>
              <AdminEventsPage service={moderationService} />
            </Suspense>
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin/users/:userId?"
        element={
          <ProtectedRoute destination="/admin/applications" renderRedirect={(to) => <Navigate to={to} replace />}>
            <Suspense fallback={<p role="status">Loading users…</p>}>
              <AdminUsersPage />
            </Suspense>
          </ProtectedRoute>
        }
      />
      <Route path="/events" element={<EventsPage />} />
      <Route path="/events/:eventId" element={<EventDetailPage />} />
      <Route path="/organizations/:organizationId" element={<OrganizationHistoryPage />} />
      <Route
        path="/organizer/approved"
        element={<OrganizerApprovalPage />}
      />
      <Route
        path="/organizer/application"
        element={<OrganizerDraftPage />}
      />
      <Route
        path="/verify-email"
        element={<EmailVerificationPage />}
      />
      <Route
        path="/"
        element={<Navigate to="/events" replace />}
      />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<PasswordResetPage key="request" />} />
      <Route path="/reset-password" element={<PasswordResetPage key="reset" reset />} />
      <Route
        path="/register"
        element={<Navigate to="/login" replace />}
      />
      <Route
        path="/register/student"
        element={<StudentRegisterPage signInPath="/login" />}
      />
      <Route
        path="/register/organizer"
        element={<OrganizerRegisterPage signInPath="/login" />}
      />

      <Route
        path="/student/preferences"
        element={
          <ProtectedRoute
            destination={
              destination === '/student/preferences'
                ? '/student/preferences'
                : '/student/dashboard'
            }
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            <StudentPreferencesPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/student/dashboard"
        element={
          <ProtectedRoute
            destination="/student/dashboard"
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            <Navigate to="/events" replace />
          </ProtectedRoute>
        }
      />

      <Route
        path="/student/profile"
        element={
          <ProtectedRoute
            destination="/student/dashboard"
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            <StudentProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/friends"
        element={
          <ProtectedRoute
            destination="/student/dashboard"
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            <StudentFriendsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/student/bookings"
        element={
          <ProtectedRoute
            destination="/student/dashboard"
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            <Suspense fallback={<p role="status">Loading My bookings…</p>}>
              <StudentBookingsPage service={studentBookingsService} />
            </Suspense>
          </ProtectedRoute>
        }
      />

      <Route
        path="/organizer/dashboard"
        element={<Navigate to="/organizer/" replace />}
      />
      <Route
        path="/organizer/"
        element={
          <ProtectedRoute
            destination="/organizer/"
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            <OrganizerDashboardPage service={eventServices} />
          </ProtectedRoute>
        }
      />

      <Route
        path="/organizer/pending"
        element={
          <ProtectedRoute
            destination="/organizer/pending"
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            {pendingPage}
          </ProtectedRoute>
        }
      />

      <Route
        path="/organizer/status"
        element={
          <ProtectedRoute
            destination="/organizer/status"
            renderRedirect={(to) => <Navigate to={to} replace />}
          >
            <OrganizationStatusPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="*"
        element={
          <main>
            <h1>Page not found</h1>
            <Link to="/login">Go to sign in</Link>
          </main>
        }
      />
    </Routes>
  )
}

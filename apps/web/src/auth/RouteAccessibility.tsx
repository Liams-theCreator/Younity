import { useEffect } from 'react'
import { matchPath, useLocation } from 'react-router'

const pageNames: Record<string, string> = {
  '/terms': 'Terms of Service',
  '/privacy': 'Privacy Policy',
  '/help': 'Help Center',
  '/login': 'Sign in',
  '/forgot-password': 'Forgot password',
  '/reset-password': 'Reset password',
  '/admin/users': 'User management',
  '/admin/users/:userId': 'User details',
  '/register/student': 'Student registration',
  '/register/organizer': 'Organizer registration',
  '/verify-email': 'Email verification',
  '/student/preferences': 'Discovery preferences',
  '/student/profile': 'Student profile',
  '/student/friends': 'Friends',
  '/student/bookings': 'My bookings',
  '/events': 'Campus events',
  '/events/:eventId': 'Event details',
  '/organizations/:organizationId': 'Organization profile',
  '/organizer': 'Organizer dashboard',
  '/organizer/approved': 'Application approved',
  '/organizer/pending': 'Application pending',
  '/organizer/status': 'Application status',
  '/organizer/application': 'Application corrections',
  '/organizer/events': 'My events',
  '/organizer/events/new': 'Create event',
  '/organizer/events/:eventId/edit': 'Edit event',
  '/organizer/bookings': 'Booking directory',
  '/admin/applications': 'Application reviews',
  '/admin/applications/:applicationId': 'Application review',
  '/admin/events': 'Event moderation',
}

export default function RouteAccessibility() {
  const { pathname } = useLocation()
  useEffect(() => {
    const page = Object.entries(pageNames).find(([pattern]) => matchPath(pattern, pathname))
    document.title = `${page?.[1] ?? 'Page not found'} | Younity`
  }, [pathname])

  function skipNavigation() {
    const target = document.querySelector<HTMLElement>('main h1') ??
      document.querySelector<HTMLElement>('h1, main, [role="alert"], [role="status"]')
    if (target) {
      if (!target.hasAttribute('tabindex')) target.tabIndex = -1
      target.focus()
    }
  }

  return <button className="skip-navigation" type="button" onClick={skipNavigation}>Skip to main content</button>
}

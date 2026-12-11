import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthDestination } from '../auth/getAuthDestination'
import LogoutButton from './LogoutButton'
import { studentAvatarChanged } from '../student/social'

const auth = vi.hoisted(() => ({
  status: 'authenticated',
  user: { email: 'organizer@example.test', id: '' },
  requestProtected: vi.fn(),
  destination: '/organizer/' as AuthDestination,
  signOut: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('../auth/useAuth', () => ({ useAuth: () => auth }))

function mount(path: string) {
  return render(<MemoryRouter initialEntries={[path]}><LogoutButton /></MemoryRouter>)
}

beforeEach(() => {
  auth.status = 'authenticated'
  auth.destination = '/organizer/'
  auth.user.id = ''
  auth.requestProtected.mockReset()
  auth.signOut.mockClear()
})

describe('account navigation after merging organizer and discovery pages', () => {
  it.each(['/organizer/', '/organizer/events', '/organizer/events/new', '/organizer/events/draft/edit', '/organizer/bookings'])(
    'keeps the organizer workspace navigation on %s', path => {
      mount(path)
      expect(screen.getByRole('navigation', { name: 'Organizer workspace' })).toBeVisible()
      expect(screen.queryByRole('button', { name: 'Account menu' })).not.toBeInTheDocument()
    },
  )

  it('keeps the sidebar collapsed when navigating between organizer pages', async () => {
    mount('/organizer/')
    await userEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }))
    await userEvent.click(screen.getByRole('link', { name: 'My events' }))
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('link', { name: 'My events' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'My events' })).toHaveAttribute('href', '/organizer/events?view=published')
  })

  it.each(['/organizer/', '/organizer/events'])('offers mobile navigation on %s', path => {
    mount(path)
    expect(screen.getByRole('button', { name: 'Open organizer navigation' })).toBeVisible()
  })

  it.each(['/events', '/events/event-id'])(
    'lets an organizer use the discovery account menu on %s', async path => {
      mount(path)
      expect(screen.queryByRole('navigation', { name: 'Organizer workspace' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Account menu' }))
      expect(screen.getByRole('link', { name: 'Organizer dashboard' })).toHaveAttribute('href', '/organizer/')
      await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
      expect(auth.signOut).toHaveBeenCalledTimes(1)
    },
  )

  it('limits the admin header to admin routes while preserving discovery navigation', async () => {
    auth.destination = '/admin/applications'
    const view = mount('/admin/applications/application-id')
    expect(screen.getByRole('link', { name: /Younity Admin/ })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Application reviews' })).toHaveAttribute('aria-current', 'page')
    await userEvent.click(screen.getByRole('link', { name: 'Events' }))
    expect(screen.getByRole('link', { name: 'Events' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Application reviews' })).not.toHaveAttribute('aria-current')
    view.unmount()
    mount('/events')
    expect(screen.queryByRole('link', { name: /Younity Admin/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(screen.getByRole('link', { name: 'Application reviews' })).toHaveAttribute('href', '/admin/applications')
  })

  it('links eligible students to My bookings and keeps their account menu there', async () => {
    auth.destination = '/student/dashboard'
    mount('/events')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Account menu' }))
    const link = screen.getByRole('link', { name: 'My bookings' })
    expect(link).toHaveAttribute('href', '/student/bookings')
    await user.click(link)
    expect(screen.getByRole('button', { name: 'Account menu' })).toBeVisible()
  })

  it('shows notifications before the profile and updates the avatar after a photo change', async () => {
    auth.destination = '/student/dashboard'
    auth.user.id = 'student'
    auth.requestProtected
      .mockResolvedValueOnce(Response.json({ avatarUrl: '/saved-avatar.png' }))
      .mockResolvedValueOnce(Response.json({ avatarUrl: '/new-avatar.png' }))
      .mockResolvedValueOnce(Response.json({ avatarUrl: null }))
    render(<MemoryRouter initialEntries={['/events']}>
      <LogoutButton notifications={<button type="button">Notifications</button>} />
    </MemoryRouter>)

    const bell = screen.getByRole('button', { name: 'Notifications' })
    const profile = screen.getByRole('button', { name: 'Account menu' })
    expect(bell.compareDocumentPosition(profile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await waitFor(() => expect(profile.querySelector('img')).toHaveAttribute('src', '/saved-avatar.png'))
    fireEvent.error(profile.querySelector('img')!)
    expect(profile.querySelector('img')).not.toBeInTheDocument()
    expect(profile).toHaveTextContent('person')
    fireEvent(window, new Event(studentAvatarChanged))
    await waitFor(() => expect(profile.querySelector('img')).toHaveAttribute('src', '/new-avatar.png'))
    fireEvent(window, new Event(studentAvatarChanged))
    await waitFor(() => expect(profile.querySelector('img')).not.toBeInTheDocument())
    expect(profile).toHaveTextContent('person')
  })

  it('does not offer My bookings during student onboarding', async () => {
    auth.destination = '/student/preferences'
    mount('/events')
    await userEvent.click(screen.getByRole('button', { name: 'Account menu' }))
    expect(screen.queryByRole('link', { name: 'My bookings' })).not.toBeInTheDocument()
  })

  it.each(['/organizer/pending', '/organizer/status', '/organizer/approved'])(
    'leaves %s to the status page layout and hides the notification button', path => {
      auth.destination = '/organizer/pending'
      const { container } = render(
        <MemoryRouter initialEntries={[path]}>
          <LogoutButton notifications={<button type="button">Notifications</button>} />
        </MemoryRouter>,
      )
      expect(container).toBeEmptyDOMElement()
    },
  )

  it.each([
    '/login',
    '/register/student',
    '/register/organizer',
    '/verify-email',
    '/terms',
    '/privacy',
    '/help/',
    '/student/preferences/',
    '/organizer/application',
  ])('hides notifications on %s even when a session exists', path => {
    render(
      <MemoryRouter initialEntries={[path]}>
        <LogoutButton notifications={<button type="button">Notifications</button>} />
      </MemoryRouter>,
    )
    expect(screen.queryByRole('button', { name: 'Notifications' })).not.toBeInTheDocument()
  })
})

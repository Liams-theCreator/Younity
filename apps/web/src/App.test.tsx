import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import App from './App'
import RouteAccessibility from './auth/RouteAccessibility'
import { apiRequest } from './api/client'
import type { Booking, EventDetail } from './events/discovery.model'

vi.mock('./api/client', () => ({
  apiRequest: vi.fn(),
}))
vi.mock('./notifications/service', () => ({
  notificationService: {
    list: vi.fn(async () => []),
    unreadCount: vi.fn(async () => ({ count: 0 })),
    markAsRead: vi.fn(async () => ({ success: true })),
  },
}))

beforeEach(() => {
  vi.mocked(apiRequest)
    .mockReset()
    .mockImplementation(async () => {
      return new Response(null, { status: 401 })
    })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

it('loads the live moderation collection when an admin opens Events in the default App', async () => {
  vi.mocked(apiRequest).mockResolvedValueOnce(Response.json({
    id: 'admin', email: 'admin@example.test', role: 'ADMIN', status: 'ACTIVE', organization: null,
  })).mockResolvedValueOnce(Response.json([]))
  render(<MemoryRouter initialEntries={['/admin/events']}><App /></MemoryRouter>)
  const title = await screen.findByRole('heading', { name: 'Event moderation' })
  expect(screen.getByRole('link', { name: 'Younity Admin workspace' })).toBeVisible()
  expect(document.title).toBe('Event moderation | Younity')
  screen.getByRole('button', { name: 'Skip to main content' }).focus()
  await userEvent.keyboard('{Enter}')
  expect(title).toHaveFocus()
  expect(await screen.findByText('No events available for review')).toBeVisible()
  expect(apiRequest).toHaveBeenCalledTimes(2)
  expect(apiRequest).toHaveBeenCalledWith('/api/admin/events', expect.objectContaining({
    signal: expect.any(AbortSignal), credentials: 'include', cache: 'no-store',
  }))
})

it('returns an admin to sign-in when the moderation read reports an expired session', async () => {
  vi.mocked(apiRequest).mockResolvedValueOnce(Response.json({
    id: 'admin', email: 'admin@example.test', role: 'ADMIN', status: 'ACTIVE', organization: null,
  })).mockResolvedValueOnce(new Response(null, { status: 401 }))
  render(<MemoryRouter initialEntries={['/admin/events']}><App /></MemoryRouter>)
  expect(await screen.findByRole('form', { name: 'Sign in to Younity' })).toBeVisible()
  expect(screen.queryByRole('heading', { name: 'Event moderation' })).not.toBeInTheDocument()
})

describe('S4-05 protected pages', () => {
  it.each([
    ['/student/bookings', 'STUDENT', 'My bookings'],
  ])('opens %s for an eligible %s with its configured services', async (path, role, heading) => {
    vi.mocked(apiRequest).mockResolvedValueOnce(Response.json({
      id: 'current-user',
      email: 'signed-in@example.test',
      role,
      status: 'ACTIVE',
      organization: null,
    }))

    if (role === 'STUDENT') vi.mocked(apiRequest).mockImplementation(async input =>
      input === '/api/student/social/avatar'
        ? Response.json({ avatarUrl: null })
        : Response.json({ items: [] }),
    )
    render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)

    const title = await screen.findByRole('heading', { name: heading, level: 1 })
    expect(title).toBeVisible()
    expect(document.title).toBe(`${heading} | Younity`)
    screen.getByRole('button', { name: 'Skip to main content' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(title).toHaveFocus()
    if (role === 'STUDENT') expect(await screen.findByText('No bookings yet.')).toBeVisible()
    expect(apiRequest).toHaveBeenCalledTimes(role === 'STUDENT' ? 3 : 1)
    expect(apiRequest).toHaveBeenCalledWith('/api/auth/me', expect.anything())
  })

  it.each(['/admin/events', '/student/bookings'])('requires a session at %s', async (path) => {
    render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)

    expect(await screen.findByRole('form', { name: 'Sign in to Younity' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: /event moderation|my bookings/i })).not.toBeInTheDocument()
  })

  it('redirects an admin away from student bookings', async () => {
    vi.mocked(apiRequest).mockResolvedValueOnce(Response.json({
      id: 'admin-user',
      email: 'admin@example.test',
      role: 'ADMIN',
      status: 'ACTIVE',
      organization: null,
    })).mockResolvedValueOnce(Response.json({
      items: [],
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    }))

    render(<MemoryRouter initialEntries={['/student/bookings']}><App /></MemoryRouter>)

    expect(await screen.findByRole('heading', { name: 'Application reviews', level: 1 })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'My bookings' })).not.toBeInTheDocument()
  })

  it('loads the latest student bookings when opening the list after a reservation', async () => {
    const event: EventDetail = {
      id: 'workshop', title: 'Design for Campus', description: 'A student design workshop',
      organization: { id: 'club', name: 'Design Club' },
      startDate: '2099-12-12T14:00:00Z', endDate: '2099-12-12T16:00:00Z',
      format: 'HYBRID', location: 'Campus library', imageUrl: null,
      categories: [{ id: 'design', name: 'Design', slug: 'design' }],
      registrationMode: 'AUTOMATIC', registrationDeadline: '2099-12-11T10:00:00Z',
      ended: false, availability: 'OPEN', externalRegistrationUrl: null,
    }
    let booking: Booking = null
    vi.mocked(apiRequest).mockImplementation(async (input, options) => {
      switch (input) {
        case '/api/auth/me':
          return Response.json({
            id: 'student-user', email: 'student@example.test', role: 'STUDENT',
            status: 'ACTIVE', organization: null, onboarding: { complete: true, nextStep: 'NONE' },
          })
        case '/api/events/workshop':
          return Response.json({ event })
        case '/api/events/workshop/my-booking':
          if (options?.method === 'POST') {
            booking = { id: 'reservation', status: 'CONFIRMED' }
            return Response.json({ booking }, { status: 201 })
          }
          return Response.json({ booking })
        case '/api/student/bookings':
          return Response.json({ items: booking ? [{
            ...booking, eventId: event.id, title: event.title, organizerName: event.organization.name,
            startDate: event.startDate, format: event.format,
            eventRemoved: false, canDownloadTicket: true, canJoinOnline: true,
          }] : [] })
        default:
          throw new Error(`Unexpected request ${String(input)}`)
      }
    })
    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={['/events/workshop']}>
        <App />
      </MemoryRouter>,
    )

    await user.click(await screen.findByRole('button', { name: 'Reserve a place' }))
    expect(await screen.findByText('Reservation successful.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Account menu' }))
    await user.click(screen.getByRole('link', { name: 'My bookings' }))

    expect(await screen.findByRole('heading', { name: event.title })).toBeVisible()
    expect(screen.getByText('Confirmed')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Download ticket' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Join online' })).toBeEnabled()
    expect(vi.mocked(apiRequest).mock.calls.filter(([path]) => path === '/api/student/bookings')).toHaveLength(1)
  })
})

describe('merged registration and login routes', () => {
  it('opens the public events portal from the root URL', async () => {
    vi.mocked(apiRequest).mockImplementation(async input => {
      if (input === '/api/categories') return Response.json({ categories: [] })
      if (String(input).startsWith('/api/events?')) {
        return Response.json({ items: [], categories: [], page: 1, pageSize: 12, total: 0 })
      }
      return new Response(null, { status: 401 })
    })
    render(<MemoryRouter initialEntries={['/']}><App /></MemoryRouter>)

    expect(await screen.findByRole('main', { name: 'Event discovery' })).toBeVisible()
    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
    expect(screen.getByRole('link', { name: 'Join as a student' })).toHaveAttribute('href', '/register/student')
    expect(screen.queryByRole('form', { name: 'Sign in to Younity' })).not.toBeInTheDocument()
  })

  it.each(['/register', '/register/'])(
    'opens login from %s',
    async (path) => {
      render(
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>,
      )

      expect(
        await screen.findByRole('form', {
          name: 'Sign in to Younity',
        }),
      ).toBeInTheDocument()

      expect(
        screen.getByRole('heading', {
          name: 'Welcome back to Younity',
        }),
      ).toBeInTheDocument()

      expect(
        screen.queryByRole('heading', {
          name: 'Create your account',
        }),
      ).not.toBeInTheDocument()

      expect(
        screen.getByRole('link', {
          name: /Join as Student/,
        }),
      ).toHaveAttribute('href', '/register/student')

      expect(
        screen.getByRole('link', {
          name: /^Organizer/,
        }),
      ).toHaveAttribute('href', '/register/organizer')
    },
  )

  it.each(['/register/student', '/register/organizer'])(
    'opens login from %s',
    async (path) => {
      const user = userEvent.setup()

      render(
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>,
      )

      await user.click(
        screen.getByRole('link', {
          name: 'Back to Sign In',
        }),
      )

      expect(
        screen.getByRole('heading', {
          name: 'Welcome back to Younity',
        }),
      ).toBeInTheDocument()

      expect(
        await screen.findByRole('form', {
          name: 'Sign in to Younity',
        }),
      ).toBeInTheDocument()
    },
  )

  it.each([true, false])(
    'shows verified pending status with DEV=%s',
    async (development) => {
      vi.stubEnv('DEV', development)

      vi.mocked(apiRequest).mockImplementation(async () => {
        return Response.json({
          id: 'pending-user-fixture',
          email: 'organizer@example.test',
          role: 'ORGANIZER',
          status: 'PENDING',
          organization: {
            verificationStatus: 'PENDING',
          },
        })
      })

      render(
        <MemoryRouter initialEntries={['/organizer/pending']}>
          <App />
        </MemoryRouter>,
      )

      expect(
        await screen.findByRole('heading', {
          name: 'Institutional Dossier Submitted',
        }),
      ).toBeInTheDocument()

      expect(
        screen.getByRole('button', {
          name: 'Check status again',
        }),
      ).toBeInTheDocument()

      expect(
        screen.queryByText(/YNT-ORG-2025/),
      ).not.toBeInTheDocument()

      expect(
        screen.queryByRole('heading', {
          name: 'Academic Liaison Desk',
        }),
      ).not.toBeInTheDocument()

      expect(
        screen.queryByRole('heading', {
          name: 'Application status unavailable',
        }),
      ).not.toBeInTheDocument()
    },
  )

  it('redirects to the organizer dashboard after approval is confirmed', async () => {
    const account = {
      id: 'organizer-fixture',
      email: 'organizer@example.test',
      role: 'ORGANIZER',
    }

    vi.mocked(apiRequest)
      .mockResolvedValueOnce(
        Response.json({
          ...account,
          status: 'PENDING',
          organization: {
            verificationStatus: 'PENDING',
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          ...account,
          status: 'ACTIVE',
          organization: {
            verificationStatus: 'APPROVED',
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          organizationName: 'Campus Club',
          organizerName: 'Organizer',
          metrics: { activeEvents: 0, confirmedBookings: 0, draftCount: 0, capacityUtilization: null },
          upcomingEvents: [],
          drafts: [],
          recentBookings: [],
        }),
      )

    render(
      <MemoryRouter initialEntries={['/organizer/pending']}>
        <App />
      </MemoryRouter>,
    )

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Check status again',
      }),
    )

    expect(
      await screen.findByRole('heading', {
        name: 'Organizer dashboard',
      }),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('heading', {
        name: 'Institutional Dossier Submitted',
      }),
    ).not.toBeInTheDocument()
  })

  it('redirects an active student away from organizer pending', async () => {
    vi.mocked(apiRequest).mockResolvedValueOnce(
      Response.json({
        id: 'student-fixture',
        email: 'student@example.test',
        role: 'STUDENT',
        status: 'ACTIVE',
        organization: null,
      }),
    )

    render(
      <MemoryRouter initialEntries={['/organizer/pending']}>
        <App />
      </MemoryRouter>,
    )

    expect(
      await screen.findByRole('heading', {
        name: 'Campus events',
      }),
    ).toBeInTheDocument()

    expect(
      screen.queryByRole('heading', {
        name: 'Institutional Dossier Submitted',
      }),
    ).not.toBeInTheDocument()
  })

  it('hides pending content when refresh fails and permits retry', async () => {
    const pending = {
      id: 'organizer-fixture',
      email: 'organizer@example.test',
      role: 'ORGANIZER',
      status: 'PENDING',
      organization: {
        verificationStatus: 'PENDING',
      },
    }

    vi.mocked(apiRequest)
      .mockResolvedValueOnce(Response.json(pending))
      .mockResolvedValueOnce(
        new Response(null, { status: 503 }),
      )
      .mockResolvedValueOnce(Response.json(pending))

    render(
      <MemoryRouter initialEntries={['/organizer/pending']}>
        <App />
      </MemoryRouter>,
    )

    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Check status again',
      }),
    )

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent(
      'We could not check your session',
    )

    expect(
      screen.queryByRole('heading', {
        name: 'Institutional Dossier Submitted',
      }),
    ).not.toBeInTheDocument()

    await userEvent.click(
      screen.getByRole('button', {
        name: 'Retry session check',
      }),
    )

    expect(
      await screen.findByRole('heading', {
        name: 'Institutional Dossier Submitted',
      }),
    ).toBeInTheDocument()
  })
})

it.each([
  ['/forgot-password', 'Forgot password'],
  ['/reset-password#invalid', 'Reset password'],
  ['/admin/users', 'User management'],
  ['/admin/users/fixture', 'User details'],
  ['/missing', 'Page not found'],
])('describes %s in the browser title', (path, title) => {
  render(<MemoryRouter initialEntries={[path]}><RouteAccessibility /></MemoryRouter>)
  expect(document.title).toBe(`${title} | Younity`)
})

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRequest } from '../api/client'
import { useAuth } from '../auth/useAuth'
import AuthProvider from '../auth/AuthProvider'
import EventDetailPage from './EventDetailPage'
import StudentBooking from './StudentBooking'
import { type Booking, type EventDetail } from './discovery.model'

vi.mock('../api/client', () => ({ apiRequest: vi.fn() }))
const request = vi.mocked(apiRequest)
const event: EventDetail = {
  id: 'event-1', title: 'Workshop', description: 'A workshop', organization: { id: 'org', name: 'Club' },
  startDate: '2099-01-03T10:00:00Z', endDate: '2099-01-03T12:00:00Z', format: 'ONLINE',
  location: null, imageUrl: null, categories: [{ id: 'category', name: 'AI', slug: 'ai' }],
  registrationMode: 'AUTOMATIC', registrationDeadline: '2099-01-02T10:00:00Z',
  ended: false, availability: 'OPEN', externalRegistrationUrl: null,
}
const confirmed = { id: 'booking-1', status: 'CONFIRMED' } as const
const cancelled = { ...confirmed, status: 'CANCELLED' } as const
const reserve = 'Reserve a place'
const cancel = 'Cancel booking'
const retry = 'Retry booking status'
let user: string | null
let booking: Booking
let currentEvent: EventDetail
let readBooking: () => Response | Promise<Response>
let readEvent: () => Response
let writeBooking: (method: string) => Response | Promise<Response>

function error(status: number, message: unknown) {
  return Response.json({ message }, { status })
}
function writes() {
  return request.mock.calls.filter(([, options]) => ['POST', 'DELETE'].includes(options?.method ?? ''))
}
function View({ detail, onEventRefresh }: { detail: EventDetail; onEventRefresh: (event: EventDetail) => void }) {
  const auth = useAuth()
  const [refresh, setRefresh] = useState<{ source: EventDetail; event: EventDetail }>()
  return <>
    <button onClick={() => void auth.refreshSession()}>Refresh account</button>
    {auth.status === 'anonymous' && <p>Sign in required</p>}
    <StudentBooking event={refresh?.source === detail ? refresh.event : detail} onEventRefresh={event => {
      setRefresh({ source: detail, event })
      onEventRefresh(event)
    }} />
  </>
}
function mount(detail = event) {
  const onEventRefresh = vi.fn()
  const view = (detail: EventDetail) => <AuthProvider><View detail={detail} onEventRefresh={onEventRefresh} /></AuthProvider>
  const result = render(view(detail))
  return { onEventRefresh, show: (detail: EventDetail) => result.rerender(view(detail)) }
}
function deferred() {
  let resolve!: (response: Response) => void
  const promise = new Promise<Response>(done => { resolve = done })
  return { promise, resolve }
}

beforeEach(() => {
  user = 'student-1'
  booking = null
  currentEvent = event
  readBooking = () => Response.json({ booking })
  readEvent = () => Response.json({ event: currentEvent })
  writeBooking = method => {
    booking = method === 'POST' ? confirmed : cancelled
    return Response.json({ booking }, { status: method === 'POST' ? 201 : 200 })
  }
  request.mockReset().mockImplementation(async (input, options) => {
    const path = String(input)
    if (path === '/api/auth/me') return user ? Response.json({ id: user, email: `${user}@example.test`,
      role: 'STUDENT', status: 'ACTIVE', organization: null, onboarding: { complete: true, nextStep: 'NONE' } })
      : error(401, 'Unauthorized')
    if (path.endsWith('/my-booking')) return options?.method === 'GET' ? readBooking() : writeBooking(options?.method ?? '')
    if (path.startsWith('/api/events/')) return readEvent()
    throw new Error(`Unexpected request: ${path}`)
  })
})

describe('student booking actions', () => {
  it('keeps a checked-in booking confirmed and hides cancellation', async () => {
    booking = { ...confirmed, checkedIn: true }
    mount()
    expect(await screen.findByText('Your place is confirmed.')).toBeVisible()
    expect(screen.queryByRole('button', { name: cancel })).not.toBeInTheDocument()
  })

  it('refreshes the availability shown on the event detail route without losing confirmation', async () => {
    render(<AuthProvider><MemoryRouter initialEntries={['/events/event-1']}><Routes>
      <Route path="/events/:eventId" element={<EventDetailPage />} />
    </Routes></MemoryRouter></AuthProvider>)

    const reserveButton = await screen.findByRole('button', { name: reserve })
    expect(screen.getByText('Registration open')).toBeVisible()
    currentEvent = { ...event, availability: 'FULL' }
    fireEvent.click(reserveButton)

    expect(await screen.findByText('Full', { selector: 'dd' })).toBeVisible()
    expect(screen.getByText('Reservation successful.')).toBeVisible()
    expect(screen.getByRole('button', { name: cancel })).toBeEnabled()
  })

  it('keeps the public event visible and offers sign-in if booking detects an expired session', async () => {
    writeBooking = () => error(401, 'Unauthorized')
    render(<AuthProvider><MemoryRouter initialEntries={['/events/event-1']}><Routes>
      <Route path="/events/:eventId" element={<EventDetailPage />} />
    </Routes></MemoryRouter></AuthProvider>)

    fireEvent.click(await screen.findByRole('button', { name: reserve }))

    expect(await screen.findByText('Your session expired. Please sign in again.')).toBeVisible()
    expect(screen.getByRole('heading', { name: event.title })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Sign in again' })).toHaveAttribute('href', '/login')
    expect(screen.queryByRole('button', { name: reserve })).toBeNull()
  })

  it('reserves, refreshes availability, cancels, and reserves again when a place is available', async () => {
    const { onEventRefresh } = mount()
    currentEvent = { ...event, availability: 'FULL' }
    fireEvent.click(await screen.findByRole('button', { name: reserve }))
    expect(await screen.findByText('Reservation successful.')).toHaveAttribute('role', 'status')
    expect(screen.getByText('Your place is confirmed.')).toBeVisible()
    await waitFor(() => expect(onEventRefresh).toHaveBeenCalledWith(currentEvent))
    currentEvent = event
    fireEvent.click(screen.getByRole('button', { name: cancel }))
    expect(await screen.findByText('Cancellation successful.')).toHaveAttribute('role', 'status')
    expect(screen.getByText('Your booking is cancelled.')).toBeVisible()
    const reserveAgain = await screen.findByRole('button', { name: reserve })
    await waitFor(() => expect(reserveAgain).toBeEnabled())
    fireEvent.click(reserveAgain)
    expect(await screen.findByText('Reservation successful.')).toBeVisible()
    expect(writes().map(([path, options]) => [path, options?.method, options?.body, options?.credentials])).toEqual([
      ['/api/events/event-1/my-booking', 'POST', undefined, 'include'],
      ['/api/events/event-1/my-booking', 'DELETE', undefined, 'include'],
      ['/api/events/event-1/my-booking', 'POST', undefined, 'include'],
    ])
  })

  it.each([['POST', reserve, 'Reserving…', null], ['DELETE', cancel, 'Cancelling…', confirmed]] as const)(
    'locks %s before React applies the disabled state', async (method, label, pending, existing) => {
      booking = existing
      const response = deferred()
      writeBooking = () => response.promise
      mount()
      const button = await screen.findByRole('button', { name: label })
      act(() => { button.click(); button.click() })
      expect(writes()).toHaveLength(1)
      expect(writes()[0][1]?.method).toBe(method)
      expect(screen.getByRole('button', { name: pending })).toBeDisabled()
      await act(async () => response.resolve(Response.json({ booking: existing ? cancelled : confirmed },
        { status: existing ? 200 : 201 })))
    })

  it.each([
    ['Event is full', 'This event is full.', 'FULL', null],
    ['Registration is closed', 'Registration is closed.', 'CLOSED', null],
    ['Booking already exists', 'A booking already exists for this event.', 'OPEN', confirmed],
  ] as const)('reconciles %s from booking and event reads', async (message, feedback, availability, existing) => {
    writeBooking = () => {
      booking = existing
      currentEvent = { ...event, availability }
      return error(409, message)
    }
    const { onEventRefresh } = mount()
    fireEvent.click(await screen.findByRole('button', { name: reserve }))
    expect(await screen.findByRole('alert')).toHaveTextContent(feedback)
    await waitFor(() => expect(onEventRefresh).toHaveBeenCalledWith(currentEvent))
    expect(screen.queryByText('Reservation successful.')).toBeNull()
    if (existing) expect(screen.getByText('Your place is confirmed.')).toBeVisible()
    expect(screen.queryByRole('button', { name: reserve })).toBeNull()
  })

  it('allows cancellation for an open FULL event', async () => {
    booking = confirmed
    mount({ ...event, availability: 'FULL' })
    expect(await screen.findByText('This event is full.')).toBeVisible()
    fireEvent.click(await screen.findByRole('button', { name: cancel }))
    expect(await screen.findByText('Your booking is cancelled.')).toBeVisible()
  })

  it.each(['FULL', 'CLOSED'] as const)('withholds reservation when availability is %s', async availability => {
    mount({ ...event, availability })
    await screen.findByText('You have no booking for this event.')
    expect(screen.queryByRole('button', { name: reserve })).toBeNull()
    expect(writes()).toHaveLength(0)
  })

  it('withholds cancellation when the deadline has elapsed', async () => {
    booking = confirmed
    mount({ ...event, registrationDeadline: '2000-01-01T00:00:00Z' })
    expect(await screen.findByText('Your place is confirmed.')).toBeVisible()
    expect(screen.getByText('Registration is closed.')).toBeVisible()
    expect(screen.queryByRole('button', { name: cancel })).toBeNull()
  })

  it('lets the auth provider expire the session on 401', async () => {
    writeBooking = () => error(401, 'Unauthorized')
    mount()
    fireEvent.click(await screen.findByRole('button', { name: reserve }))
    expect(await screen.findByText('Sign in required')).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Your booking' })).toBeNull()
  })

  it('shows controlled 403 guidance and disables writes until a read succeeds', async () => {
    writeBooking = () => error(403, 'Complete student onboarding before managing bookings')
    mount()
    fireEvent.click(await screen.findByRole('button', { name: reserve }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Complete student onboarding')
    expect(screen.queryByRole('button', { name: reserve })).toBeNull()
    expect(screen.getByRole('button', { name: retry })).toBeEnabled()
  })

  it.each([
    ['Booking not found', 'No booking was found to cancel.'],
    ['Event not found', 'This event is unavailable or no longer published.'],
    [['private details'], 'Could not find the event or booking. Check the current status.'],
  ])('distinguishes a 404 for %s', async (message, feedback) => {
    booking = confirmed
    writeBooking = () => {
      booking = null
      return error(404, message)
    }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: cancel }))
    expect(await screen.findByRole('alert')).toHaveTextContent(feedback)
    expect(screen.queryByText('Cancellation successful.')).toBeNull()
  })

  it('keeps a failed booking read unknown until retry confirms absence', async () => {
    const response = deferred()
    readBooking = () => response.promise
    mount()
    expect(await screen.findByText('Checking your booking…')).toBeVisible()
    expect(screen.queryByRole('button', { name: reserve })).toBeNull()
    await act(async () => response.resolve(error(503, 'private details')))
    expect(screen.getByRole('alert')).toHaveTextContent('Booking status is unknown.')
    expect(screen.queryByText('You have no booking for this event.')).toBeNull()
    readBooking = () => Response.json({ booking: null })
    fireEvent.click(screen.getByRole('button', { name: retry }))
    expect(await screen.findByRole('button', { name: reserve })).toBeEnabled()
  })

  it('does not request booking for external registration', async () => {
    mount({ ...event, registrationMode: 'EXTERNAL', externalRegistrationUrl: 'https://example.test' })
    await act(async () => {})
    expect(screen.queryByRole('region', { name: 'Your booking' })).toBeNull()
    expect(request.mock.calls.map(([path]) => path)).toEqual(['/api/auth/me'])
  })

  it.each(['navigation', 'account change', 'logout'] as const)('discards a stale write response after %s', async transition => {
    const response = deferred()
    writeBooking = () => response.promise
    const { show, onEventRefresh } = mount()
    fireEvent.click(await screen.findByRole('button', { name: reserve }))
    if (transition === 'navigation') show({ ...event, id: 'event-2' })
    else {
      user = transition === 'logout' ? null : 'student-2'
      fireEvent.click(screen.getByRole('button', { name: 'Refresh account' }))
    }
    if (user) await screen.findByRole('button', { name: reserve })
    else await screen.findByText('Sign in required')
    await act(async () => response.resolve(Response.json({ booking: confirmed }, { status: 201 })))
    expect(writes()[0][1]?.signal?.aborted).toBe(true)
    expect(screen.queryByText('Your place is confirmed.')).toBeNull()
    expect(screen.queryByText('Reservation successful.')).toBeNull()
    expect(onEventRefresh).not.toHaveBeenCalled()
  })

  it('ignores a stale booking read after navigation and a subsequent mutation', async () => {
    const response = deferred()
    readBooking = () => response.promise
    const { show } = mount()
    await screen.findByText('Checking your booking…')
    await waitFor(() => expect(request.mock.calls.some(([path]) => String(path).endsWith('/my-booking'))).toBe(true))
    currentEvent = { ...event, id: 'event-2' }
    readBooking = () => Response.json({ booking: null })
    show(currentEvent)
    fireEvent.click(await screen.findByRole('button', { name: reserve }))
    await screen.findByText('Reservation successful.')
    await act(async () => response.resolve(Response.json({ booking: null })))
    expect(screen.getByText('Your place is confirmed.')).toBeVisible()
  })

  it('ignores a stale booking read after the account changes', async () => {
    const response = deferred()
    readBooking = () => response.promise
    mount()
    await waitFor(() => expect(request.mock.calls.some(([path]) => String(path).endsWith('/my-booking'))).toBe(true))
    user = 'student-2'
    readBooking = () => Response.json({ booking: null })
    fireEvent.click(screen.getByRole('button', { name: 'Refresh account' }))
    await screen.findByRole('button', { name: reserve })
    await act(async () => response.resolve(Response.json({ booking: confirmed })))
    expect(screen.getByRole('button', { name: reserve })).toBeEnabled()
    expect(screen.queryByText('Your place is confirmed.')).toBeNull()
  })

  it.each(['network', 'malformed', 'server'] as const)('reconciles a %s write response without claiming success or replaying', async failure => {
    writeBooking = () => {
      booking = confirmed
      if (failure === 'network') throw new TypeError('network error')
      if (failure === 'server') return error(500, 'private details')
      return Response.json({ booking: { id: '', status: 'CONFIRMED' } }, { status: 201 })
    }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: reserve }))
    expect(await screen.findByText('Your place is confirmed.')).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('could not verify the result')
    expect(screen.queryByText('Reservation successful.')).toBeNull()
    expect(writes()).toHaveLength(1)
  })

  it('offers a read-only retry when reconciliation itself fails', async () => {
    writeBooking = () => {
      booking = confirmed
      readBooking = () => error(503, 'Unexpected error')
      return error(500, 'Unexpected error')
    }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: reserve }))
    expect(await screen.findByText(/Booking status is unknown/)).toBeVisible()
    readBooking = () => Response.json({ booking })
    fireEvent.click(screen.getByRole('button', { name: retry }))
    expect(await screen.findByText('Your place is confirmed.')).toBeVisible()
    expect(writes()).toHaveLength(1)
  })

  it('reconciles a lost cancellation response without replaying the write', async () => {
    booking = confirmed
    writeBooking = () => {
      booking = cancelled
      throw new TypeError('network error')
    }
    mount()
    fireEvent.click(await screen.findByRole('button', { name: cancel }))
    expect(await screen.findByText('Your booking is cancelled.')).toBeVisible()
    expect(screen.getByRole('alert')).toHaveTextContent('could not verify the result')
    expect(screen.queryByText('Cancellation successful.')).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: reserve })).toBeEnabled())
    expect(writes()).toHaveLength(1)
  })

  it('keeps confirmed success visible when availability refresh fails', async () => {
    readEvent = () => error(503, 'Unexpected error')
    mount()
    fireEvent.click(await screen.findByRole('button', { name: reserve }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not refresh event availability')
    expect(screen.getByText('Reservation successful.')).toBeVisible()
    expect(screen.getByRole('button', { name: cancel })).toBeDisabled()
  })
})

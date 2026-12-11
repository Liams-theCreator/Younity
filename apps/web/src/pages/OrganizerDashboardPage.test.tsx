import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import OrganizerDashboardPage from './OrganizerDashboardPage'
import { EventUiError, type EventServices, type OrganizerDashboard } from '../events/model'

const request = vi.fn<typeof fetch>()
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { email: 'organizer@example.test' }, requestProtected: request }) }))
const snapshot: OrganizerDashboard = {
  organizationName: 'Campus club', organizerName: 'Sara',
  metrics: { activeEvents: 0, confirmedBookings: 0, capacityUtilization: null, draftCount: 0 },
  upcomingEvents: [], drafts: [], recentBookings: [],
}
// The installed jsdom does not implement native modal dialogs.
if (!HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
}

function mount(service: EventServices) {
  return render(<MemoryRouter><OrganizerDashboardPage service={service} /></MemoryRouter>)
}
describe('organizer dashboard', () => {
  it('loads, generates, and revokes keys without showing the secret again on reopen', async () => {
    const existing = { id: 'existing-key', createdAt: '2026-11-26T11:00:00Z', revokedAt: null }
    const issued = { id: 'new-key', createdAt: '2026-11-27T11:00:00Z', revokedAt: null }
    const secret = 'one-time-secret'
    let keys: Array<{ id: string; createdAt: string; revokedAt: string | null }> = [existing]
    request.mockImplementation(async (input, options) => {
      if (input === '/api/organizer-api-keys' && options?.method === 'POST') {
        keys = [issued, ...keys]
        return Response.json({ id: issued.id, secret }, { status: 201 })
      }
      if (input === '/api/organizer-api-keys/new-key' && options?.method === 'DELETE') {
        keys = [{ ...issued, revokedAt: '2026-11-28T11:00:00Z' }, existing]
        return new Response(null, { status: 204 })
      }
      if (input === '/api/organizer-api-keys' && !options?.method) return Response.json({ keys })
      throw new Error(`Unexpected request: ${String(input)}`)
    })

    const user = userEvent.setup()
    mount({ dashboard: vi.fn().mockResolvedValue(snapshot) })
    const open = () => user.click(screen.getByRole('button', { name: 'API access' }))
    const list = () => within(screen.getByRole('list', { name: 'Existing keys' }))
    const newKey = () => list().findByRole('button', { name: /new-key/ })
    await open()
    expect(await list().findByRole('button', { name: /existing/ })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Generate API key' }))
    expect(await newKey()).toBeVisible()
    expect(screen.getByText(secret)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Close API access' }))

    await open()
    const revoke = await newKey()
    expect(screen.queryByText(secret)).not.toBeInTheDocument()
    const row = within(revoke.closest('li')!)
    await user.click(revoke)
    await user.click(row.getByRole('button', { name: 'Confirm revoke' }))
    expect(await row.findByText('Revoked')).toBeVisible()
    expect(list().getByText('Active')).toBeVisible()
  })

  it('renders real zero metrics, empty sections, and working navigation', async () => {
    mount({ dashboard: vi.fn().mockResolvedValue(snapshot) })
    expect(await screen.findByTitle('Campus club')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Organizer dashboard' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Your next event starts here' })).toBeVisible()
    const metrics = screen.getByRole('region', { name: 'Organization overview' })
    expect(within(metrics).getAllByText('0')).toHaveLength(3)
    expect(within(metrics).getByText('—')).toBeVisible()
    expect(within(metrics).getByText('No active event has a seat limit for bookings on Younity.')).toBeVisible()
    expect(within(metrics).queryByRole('meter')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'No recent activity' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Create event' })).toHaveAttribute('href', '/organizer/events/new')
  })
  it('shows a measurable 0% after cancellation and displays the latest booking status', async () => {
    mount({ dashboard: vi.fn().mockResolvedValue({
      ...snapshot,
      metrics: { ...snapshot.metrics, activeEvents: 1, capacityUtilization: 0 },
      recentBookings: [{ id: 'booking', participantName: 'Aya Example', eventTitle: 'Campus talk', status: 'CANCELLED', updatedAt: '2026-11-26T11:00:00Z' }],
    }) })
    const meter = await screen.findByRole('meter', { name: 'Capacity utilization' })
    expect(meter).toHaveAttribute('aria-valuenow', '0')
    expect(screen.getByText('0%')).toBeVisible()
    expect(screen.getByText('Share of seats booked at active events with a Younity booking limit')).toBeVisible()
    expect(screen.getByText('Includes past and removed events')).toBeVisible()
    expect(within(screen.getByRole('region', { name: 'Recent booking activity' })).getByText('Cancelled')).toBeVisible()
  })
  it('shows saved drafts, upcoming capacities, and participant activity from the snapshot', async () => {
    mount({ dashboard: vi.fn().mockResolvedValue({
      ...snapshot, metrics: { activeEvents: 1, confirmedBookings: 8, capacityUtilization: 80, draftCount: 1 },
      upcomingEvents: [{ id: 'event', title: 'Campus talk', startDate: new Date(2027, 5, 10).toISOString(), endDate: new Date(2027, 5, 10, 23, 59, 59, 999).toISOString(), format: 'ONLINE', imageUrl: null, location: null, capacity: 10, confirmedCount: 8 }],
      drafts: [{ id: 'draft', title: 'Next workshop', updatedAt: '2026-11-26T10:00:00Z', startDate: null, format: 'ONLINE' }],
      recentBookings: [{ id: 'booking', participantName: 'Aya Example', eventTitle: 'Campus talk', status: 'CONFIRMED', updatedAt: '2026-11-26T11:00:00Z' }],
    }) })
    expect(await screen.findByText('Aya Example')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Continue editing Next workshop' })).toHaveAttribute('href', '/organizer/events/draft/edit')
    expect(screen.getByRole('meter', { name: 'Capacity utilization' })).toHaveAttribute('aria-valuenow', '80')
    expect(screen.getByText('/ 10 capacity', { exact: false })).toBeVisible()
    expect(screen.getByText('10 Jun 2027', { exact: true })).toBeVisible()
    expect(screen.getByRole('link', { name: 'View published events' })).toHaveAttribute('href', '/organizer/events?view=published')
  })
  it('clears a denied refresh and removes participant information', async () => {
    const dashboard = vi.fn().mockResolvedValueOnce({ ...snapshot, recentBookings: [{ id: 'booking', participantName: 'Aya Example', eventTitle: 'Talk', status: 'CONFIRMED', updatedAt: '2026-11-26T11:00:00Z' }] }).mockRejectedValue(new EventUiError('forbidden'))
    mount({ dashboard })
    await screen.findByText('Aya Example')
    await userEvent.click(screen.getByRole('button', { name: 'Refresh dashboard' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('permission')
    expect(screen.queryByText('Aya Example')).not.toBeInTheDocument()
  })
  it('offers retry after a request failure and loads the new snapshot', async () => {
    const dashboard = vi.fn().mockRejectedValueOnce(new EventUiError('unavailable')).mockResolvedValue(snapshot)
    mount({ dashboard })
    await screen.findByRole('alert')
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getByTitle('Campus club')).toBeVisible())
    expect(dashboard).toHaveBeenCalledTimes(2)
  })
})

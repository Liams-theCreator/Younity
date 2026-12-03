import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { AuthContext } from '../auth/AuthContext'
import AdminEventsPage from './AdminEventsPage'
import { adminEventModerationService, type EventModerationService, type ModerationEventDetail } from './eventModeration'
import { ReviewError } from './model'

const event: ModerationEventDetail = {
  id: 'campus',
  title: 'Design for Campus',
  organizerName: 'UM6P Design Club',
  startDate: '2026-12-12T14:00:00Z',
  format: 'HYBRID',
  status: 'PUBLISHED',
  location: 'Benguerir campus',
  description: 'An afternoon of collaborative design.',
  canRemove: true,
  removalReason: null,
}

const other: ModerationEventDetail = { ...event, id: 'robotics', title: 'Robotics Open Lab' }
const removed = {
  emailDelivery: 'SENT' as const,
  ...event,
  status: 'REMOVED' as const,
  canRemove: false,
  removalReason: 'Duplicate event.',
}

const requestProtected = vi.fn<typeof fetch>()

function makeService() {
  return {
    list: vi.fn<EventModerationService['list']>().mockResolvedValue([event, other]),
    detail: vi.fn<EventModerationService['detail']>().mockResolvedValue(event),
    remove: vi.fn<EventModerationService['remove']>().mockResolvedValue(removed),
  }
}

function mount(service?: EventModerationService) {
  return render(
    <AuthContext.Provider value={{
      status: 'authenticated',
      user: { id: 'admin-fixture', email: 'admin@example.test', role: 'ADMIN', userStatus: 'ACTIVE', organizationStatus: null },
      error: null,
      destination: '/admin/applications',
      refreshSession: vi.fn(),
      signIn: vi.fn(),
      signOut: vi.fn(),
      requestProtected,
    }}>
      <AdminEventsPage service={service} />
    </AuthContext.Provider>,
  )
}

async function openRemoval(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: `Review details for ${event.title}` }))
  await user.click(await screen.findByRole('button', { name: 'Remove event' }))
  return screen.getByRole('textbox', { name: 'Removal reason' })
}

describe('event moderation', () => {
  it('shows an unavailable state when the moderation adapter is absent', () => {
    mount()
    expect(screen.getByRole('heading', { name: 'Event moderation' })).toHaveFocus()
    expect(screen.getByRole('alert')).toHaveTextContent('moderation service is unavailable')
  })

  it('shows loading, retries a list failure, and handles an empty response', async () => {
    const user = userEvent.setup()
    const service = makeService()
    service.list.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce([])
    mount(service)
    expect(screen.getByRole('status')).toHaveTextContent('Loading events')
    expect(await screen.findByRole('alert')).toHaveTextContent('Check your connection')
    await user.click(screen.getByRole('button', { name: 'Retry loading events' }))
    expect(await screen.findByRole('heading', { name: 'No events available for review' })).toBeVisible()
    expect(service.list).toHaveBeenCalledTimes(2)
    expect(service.list).toHaveBeenLastCalledWith({ signal: expect.any(AbortSignal), request: requestProtected })
  })

  it('opens details with the keyboard, leaves other rows visible, and retries a detail failure', async () => {
    const user = userEvent.setup()
    const service = makeService()
    service.detail.mockRejectedValueOnce(new Error('network'))
    mount(service)
    const toggle = await screen.findByRole('button', { name: `Review details for ${event.title}` })
    toggle.focus()
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('row', { name: /Robotics Open Lab/ })).toBeVisible()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load event details')
    await user.click(screen.getByRole('button', { name: 'Retry event details' }))
    expect(await screen.findByRole('region', { name: `Details for ${event.title}` })).toHaveTextContent('Benguerir campus')
    expect(service.detail).toHaveBeenLastCalledWith(event.id, { signal: expect.any(AbortSignal), request: requestProtected })
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('heading', { name: 'Event details' })).not.toBeInTheDocument()
  })

  it('requires a nonblank reason, confirms explicitly, and reconciles the removed row from the server', async () => {
    const user = userEvent.setup()
    const service = makeService()
    let complete!: (value: typeof removed) => void
    service.remove.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
    mount(service)
    const reason = await openRemoval(user)
    expect(reason).toHaveFocus()
    await user.type(reason, '   ')
    await user.click(screen.getByRole('button', { name: 'Review removal' }))
    expect(reason).toHaveFocus()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a reason')
    expect(service.remove).not.toHaveBeenCalled()
    await user.type(reason, 'Duplicate event.   ')
    await user.click(screen.getByRole('button', { name: 'Review removal' }))
    expect(screen.getByRole('button', { name: 'Back to reason' })).toHaveFocus()
    expect(service.remove).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
    expect(screen.getByRole('button', { name: 'Removing event…' })).toBeDisabled()
    fireEvent.submit(screen.getByRole('form', { name: 'Event removal' }))
    expect(service.remove).toHaveBeenCalledTimes(1)
    expect(service.remove).toHaveBeenCalledWith(event.id, 'Duplicate event.', { signal: expect.any(AbortSignal), request: requestProtected })
    await act(async () => { complete(removed) })
    expect(screen.getByText('Design for Campus was removed. Organizer email sent.')).toHaveFocus()
    expect(screen.getByRole('cell', { name: 'Removed' })).toBeVisible()
    expect(screen.getByText('Duplicate event.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Remove event' })).not.toBeInTheDocument()
  })

  it('keeps the removal reason after failure and rechecks ambiguous writes before allowing a retry', async () => {
    const user = userEvent.setup()
    const service = makeService()
    service.remove.mockRejectedValueOnce(new Error('network'))
    mount(service)
    const reason = await openRemoval(user)
    await user.type(reason, 'Duplicate event.')
    await user.click(screen.getByRole('button', { name: 'Review removal' }))
    await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Review the latest event status')
    expect(await screen.findByRole('textbox', { name: 'Removal reason' })).toHaveValue('Duplicate event.')
    expect(service.detail).toHaveBeenCalledTimes(2)
    expect(service.remove).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Review removal' }))
    await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
    expect(await screen.findByText('Design for Campus was removed. Organizer email sent.')).toBeVisible()
    expect(service.remove).toHaveBeenCalledTimes(2)
  })

  it('hides removal when the refreshed event was already removed during an ambiguous response', async () => {
    const user = userEvent.setup()
    const service = makeService()
    service.detail.mockResolvedValueOnce(event).mockResolvedValueOnce(removed)
    service.remove.mockRejectedValueOnce(new ReviewError('conflict'))
    mount(service)
    const reason = await openRemoval(user)
    await user.type(reason, 'Duplicate event.')
    await user.click(screen.getByRole('button', { name: 'Review removal' }))
    await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
    expect(await screen.findByText('This event has been removed.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Remove event' })).not.toBeInTheDocument()
    expect(service.remove).toHaveBeenCalledTimes(1)
  })

  it('keeps the form reason while retrying a failed recovery read', async () => {
    const user = userEvent.setup()
    const service = makeService()
    service.detail.mockResolvedValueOnce(event).mockRejectedValueOnce(new Error('network'))
    service.remove.mockRejectedValueOnce(new Error('network'))
    mount(service)
    const reason = await openRemoval(user)
    await user.type(reason, 'Duplicate event.')
    await user.click(screen.getByRole('button', { name: 'Review removal' }))
    await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
    expect(screen.queryByRole('button', { name: 'Confirm removal' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Retry event details' }))
    expect(await screen.findByRole('textbox', { name: 'Removal reason' })).toHaveValue('Duplicate event.')
    expect(service.remove).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['forbidden', 'You do not have permission to remove this event.'],
    ['not-found', 'This event is no longer available to remove.'],
  ] as const)('shows removal feedback for %s and clears unavailable actions', async (kind, message) => {
    const user = userEvent.setup()
    const service = makeService()
    service.detail.mockResolvedValueOnce(event).mockRejectedValueOnce(new ReviewError(kind))
    service.remove.mockRejectedValueOnce(new ReviewError(kind))
    mount(service)
    const reason = await openRemoval(user)
    await user.type(reason, 'Duplicate event.')
    await user.click(screen.getByRole('button', { name: 'Review removal' }))
    await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(screen.queryByRole('button', { name: 'Confirm removal' })).not.toBeInTheDocument()
  })

  it('discards a late detail response for an event the admin has closed', async () => {
    const user = userEvent.setup()
    const service = makeService()
    let complete!: (value: ModerationEventDetail) => void
    service.detail.mockImplementationOnce(() => new Promise((resolve) => { complete = resolve }))
      .mockResolvedValueOnce(other)
    mount(service)
    await user.click(await screen.findByRole('button', { name: `Review details for ${event.title}` }))
    expect(screen.getByRole('status')).toHaveTextContent('Loading event details')
    await user.click(screen.getByRole('button', { name: `Review details for ${other.title}` }))
    await screen.findByRole('region', { name: `Details for ${other.title}` })
    await act(async () => { complete(event) })
    expect(service.detail.mock.calls[0]![1].signal.aborted).toBe(true)
    expect(screen.queryByRole('region', { name: `Details for ${event.title}` })).not.toBeInTheDocument()
  })
})

it('keeps a removal saved when the live adapter receives a failed delivery outcome', async () => {
  const user = userEvent.setup()
  const id = '09972196-cdc9-45a8-a444-74a034199cca'
  const record = { ...event, id }
  requestProtected.mockReset()
    .mockResolvedValueOnce(Response.json([record]))
    .mockResolvedValueOnce(Response.json(record))
    .mockResolvedValueOnce(Response.json({ ...removed, id, emailDelivery: 'FAILED' }))
  mount(adminEventModerationService)
  const reason = await openRemoval(user)
  await user.type(reason, 'Duplicate event.')
  await user.click(screen.getByRole('button', { name: 'Review removal' }))
  await user.click(screen.getByRole('button', { name: 'Back to reason' }))
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(requestProtected).toHaveBeenCalledTimes(2)
  await user.click(screen.getByRole('button', { name: 'Remove event' }))
  await user.type(screen.getByLabelText('Removal reason'), ' Duplicate event. ')
  await user.click(screen.getByRole('button', { name: 'Review removal' }))
  await user.click(screen.getByRole('button', { name: 'Confirm removal' }))
  expect(await screen.findByText('Design for Campus was removed. Organizer email delivery failed.')).toBeVisible()
  expect(screen.getByRole('cell', { name: 'Removed' })).toBeVisible()
  expect(requestProtected).toHaveBeenNthCalledWith(2, `/api/admin/events/${id}`, expect.anything())
  expect(requestProtected).toHaveBeenNthCalledWith(3, `/api/admin/events/${id}/removal`, expect.objectContaining({
    method: 'POST', body: JSON.stringify({ reason: 'Duplicate event.' }), signal: expect.any(AbortSignal),
  }))
})

it.each([[400, 'validation'], [403, 'forbidden'], [404, 'not-found'], [409, 'conflict']] as const)(
  'maps a removal HTTP %i without replaying the write', async (status, kind) => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }))
    await expect(adminEventModerationService.remove(event.id, 'Duplicate event.', {
      request, signal: new AbortController().signal,
    })).rejects.toMatchObject({ kind })
    expect(request).toHaveBeenCalledTimes(1)
  },
)

it('rejects a success response that does not confirm the delivery outcome', async () => {
  const id = '09972196-cdc9-45a8-a444-74a034199cca'
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ...removed, id, emailDelivery: null }))
  await expect(adminEventModerationService.remove(id, 'Duplicate event.', {
    request, signal: new AbortController().signal,
  })).rejects.toMatchObject({ kind: 'unavailable' })
})

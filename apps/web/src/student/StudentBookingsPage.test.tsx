import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import StudentBookingsPage from './StudentBookingsPage'
import {
  openStudentJoinLink,
  saveStudentTicket,
  StudentBookingsError,
  type StudentBooking,
  type StudentBookingsService,
} from './studentBookings'

const requestProtected = vi.fn<typeof fetch>()

vi.mock('../auth/useAuth', () => ({
  useAuth: () => ({
    user: { id: 'student-1' },
    requestProtected,
  }),
}))

vi.mock('./studentBookings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./studentBookings')>()),
  openStudentJoinLink: vi.fn(),
  saveStudentTicket: vi.fn(),
}))

const hybrid: StudentBooking = {
  id: 'booking-1',
  eventId: 'event-1',
  title: 'Campus workshop',
  organizerName: 'Technology club',
  startDate: '2027-02-09T15:00:00Z',
  format: 'HYBRID',
  status: 'CONFIRMED',
  eventRemoved: false,
  canDownloadTicket: true,
  canJoinOnline: true,
}

const ticket = {
  file: new Blob(['ticket'], { type: 'application/pdf' }),
  filename: 'campus-ticket.pdf',
}
const joinUrl = 'https://meet.example.test/workshop'

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((settle) => { resolve = settle })
  return { promise, resolve }
}

function createService(bookings: readonly StudentBooking[] = [hybrid]) {
  return {
    list: vi.fn<StudentBookingsService['list']>().mockResolvedValue(bookings),
    downloadTicket: vi.fn<StudentBookingsService['downloadTicket']>().mockResolvedValue(ticket),
    joinOnline: vi.fn<StudentBookingsService['joinOnline']>().mockResolvedValue({ url: joinUrl }),
  }
}

function mount(service?: StudentBookingsService) {
  return render(<MemoryRouter><StudentBookingsPage service={service} /></MemoryRouter>)
}

function bookingRow(title: string) {
  const row = screen.getByText(title).closest('li')
  if (!row) throw new Error(`Expected a booking row for "${title}"`)
  return within(row)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('My bookings', () => {
  it('shows an unavailable state when the real service is missing', () => {
    mount()

    expect(screen.getByRole('heading', { name: 'My bookings' })).toBeVisible()
    expect(screen.getByText('Student bookings are temporarily unavailable.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Download ticket' })).not.toBeInTheDocument()
    expect(screen.queryByText(/loading bookings/i)).not.toBeInTheDocument()
    expect(requestProtected).not.toHaveBeenCalled()
  })

  it('loads through the protected session and handles an empty result', async () => {
    const pending = deferred<readonly StudentBooking[]>()
    const service = createService()
    service.list.mockReturnValue(pending.promise)
    mount(service)

    expect(screen.getByRole('status')).toHaveTextContent(/loading/i)
    expect(service.list).toHaveBeenCalledWith({ request: requestProtected, signal: expect.any(AbortSignal) })

    await act(async () => pending.resolve([]))
    expect(await screen.findByText(/no (event )?bookings/i)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Download ticket' })).not.toBeInTheDocument()
  })

  it('retries a failed list request and displays the returned booking', async () => {
    const service = createService()
    service.list.mockRejectedValueOnce(new Error('Offline'))
    mount(service)

    expect(await screen.findByRole('alert')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Retry bookings' }))

    expect(await screen.findByText(hybrid.title)).toBeVisible()
    expect(service.list).toHaveBeenCalledTimes(2)
  })

  it('shows the actions inline only for eligible bookings', async () => {
    const service = createService([
      hybrid,
      { ...hybrid, id: 'in-person', title: 'Campus tour', format: 'IN_PERSON' },
      { ...hybrid, id: 'online', title: 'Online lecture', format: 'ONLINE' },
      { ...hybrid, id: 'cancelled', title: 'Cancelled workshop', status: 'CANCELLED' },
      { ...hybrid, id: 'removed', title: 'Removed workshop', eventRemoved: true },
      { ...hybrid, id: 'denied', title: 'Unavailable actions', canDownloadTicket: false, canJoinOnline: false },
    ])
    mount(service)
    expect(await screen.findByText(hybrid.title)).toBeVisible()

    const eligible = bookingRow(hybrid.title)
    expect(eligible.getByText(hybrid.organizerName)).toBeVisible()
    expect(eligible.getByText('Hybrid')).toBeVisible()
    expect(eligible.getByText('Confirmed')).toBeVisible()
    expect(eligible.getByRole('button', { name: 'Download ticket' })).toBeVisible()
    expect(eligible.getByRole('button', { name: 'Join online' })).toBeVisible()

    const inPerson = bookingRow('Campus tour')
    expect(inPerson.getByRole('button', { name: 'Download ticket' })).toBeVisible()
    expect(inPerson.queryByRole('button', { name: 'Join online' })).not.toBeInTheDocument()
    expect(bookingRow('Online lecture').getByRole('button', { name: 'Join online' })).toBeVisible()

    for (const title of ['Cancelled workshop', 'Removed workshop', 'Unavailable actions']) {
      const row = bookingRow(title)
      expect(row.queryByRole('button', { name: 'Download ticket' })).not.toBeInTheDocument()
      expect(row.queryByRole('button', { name: 'Join online' })).not.toBeInTheDocument()
    }
    expect(bookingRow('Cancelled workshop').getByText('Cancelled')).toBeVisible()
    expect(bookingRow('Removed workshop').getByText(/event removed/i)).toBeVisible()
  })

  it('shows event covers, with fallback artwork for older bookings and no cover for removed events', async () => {
    const imageUrl = 'https://example.test/workshop.jpg'
    mount(createService([
      { ...hybrid, imageUrl },
      { ...hybrid, id: 'legacy', title: 'Another workshop' },
      { ...hybrid, id: 'removed', title: 'Removed workshop', eventRemoved: true, imageUrl },
    ]))
    await screen.findByRole('heading', { name: hybrid.title })

    expect(bookingRow(hybrid.title).getByAltText('')).toHaveAttribute('src', imageUrl)
    expect(bookingRow('Another workshop').getByAltText('')).toHaveAttribute('src', '/images/campus-gathering.webp')
    expect(bookingRow('Removed workshop').queryByAltText('')).not.toBeInTheDocument()
  })

  it('prevents duplicate downloads and stays on the list after saving the ticket', async () => {
    const pending = deferred<typeof ticket>()
    const service = createService()
    service.downloadTicket.mockReturnValue(pending.promise)
    mount(service)

    const download = await screen.findByRole('button', { name: 'Download ticket' })
    act(() => {
      fireEvent.click(download)
      fireEvent.click(download)
    })
    expect(download).toHaveAttribute('aria-disabled', 'true')
    expect(service.downloadTicket).toHaveBeenCalledExactlyOnceWith(hybrid, {
      request: requestProtected,
      signal: expect.any(AbortSignal),
    })
    expect(saveStudentTicket).not.toHaveBeenCalled()

    await act(async () => pending.resolve(ticket))
    expect(saveStudentTicket).toHaveBeenCalledExactlyOnceWith(ticket)
    expect(screen.getByRole('heading', { name: 'My bookings' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Download ticket' })).not.toHaveAttribute('aria-disabled', 'true')
  })

  it('requests the protected joining link only when the student acts', async () => {
    const service = createService()
    mount(service)

    const join = await screen.findByRole('button', { name: 'Join online' })
    expect(service.joinOnline).not.toHaveBeenCalled()
    await userEvent.click(join)

    expect(service.joinOnline).toHaveBeenCalledExactlyOnceWith(hybrid, {
      request: requestProtected,
      signal: expect.any(AbortSignal),
    })
    await waitFor(() => expect(openStudentJoinLink).toHaveBeenCalledExactlyOnceWith(joinUrl))
  })

  it('shows a denied download inline and keeps the list available for retry', async () => {
    const service = createService()
    service.downloadTicket.mockRejectedValueOnce(new StudentBookingsError('forbidden'))
    mount(service)

    await userEvent.click(await screen.findByRole('button', { name: 'Download ticket' }))

    const row = bookingRow(hybrid.title)
    expect(await row.findByRole('alert')).toHaveTextContent('Your account cannot access this booking.')
    expect(saveStudentTicket).not.toHaveBeenCalled()
    expect(row.getByRole('button', { name: 'Download ticket' })).not.toHaveAttribute('aria-disabled', 'true')

    await userEvent.click(row.getByRole('button', { name: 'Download ticket' }))
    await waitFor(() => expect(saveStudentTicket).toHaveBeenCalledTimes(1))
    expect(row.queryByRole('alert')).not.toBeInTheDocument()
  })

  it.each(['cancelled', 'removed'] as const)('suppresses stale actions when the event or booking is %s', async (kind) => {
    const service = createService()
    service.joinOnline.mockRejectedValueOnce(new StudentBookingsError(kind))
    mount(service)

    await userEvent.click(await screen.findByRole('button', { name: 'Join online' }))
    const row = bookingRow(hybrid.title)
    expect(await row.findByRole('alert')).toHaveTextContent(new RegExp(kind === 'removed' ? 'removed|no longer available' : 'cancelled', 'i'))
    expect(row.queryByRole('button', { name: 'Download ticket' })).not.toBeInTheDocument()
    expect(row.queryByRole('button', { name: 'Join online' })).not.toBeInTheDocument()
    expect(openStudentJoinLink).not.toHaveBeenCalled()
  })

  it('cancels a pending request on navigation and ignores a late ticket response', async () => {
    const pending = deferred<typeof ticket>()
    const service = createService()
    service.downloadTicket.mockReturnValue(pending.promise)
    const page = mount(service)

    await userEvent.click(await screen.findByRole('button', { name: 'Download ticket' }))
    const signal = service.downloadTicket.mock.calls[0][1].signal
    page.unmount()
    expect(signal.aborted).toBe(true)

    await act(async () => pending.resolve(ticket))
    expect(saveStudentTicket).not.toHaveBeenCalled()
  })
})

describe('Student booking action safety', () => {
  it.each([
    'http://meet.example.test/workshop',
    '/workshop',
    'https://user:secret@meet.example.test/workshop',
  ])('rejects an unsafe joining link (%s)', async (url) => {
    const helpers = await vi.importActual<typeof import('./studentBookings')>('./studentBookings')

    expect(() => helpers.openStudentJoinLink(url)).toThrow(new StudentBookingsError('invalid'))
  })

  it('rejects an empty ticket before starting the download', async () => {
    const helpers = await vi.importActual<typeof import('./studentBookings')>('./studentBookings')

    expect(() => helpers.saveStudentTicket({ ...ticket, file: new Blob() })).toThrow(new StudentBookingsError('invalid'))
  })
})

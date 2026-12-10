import { formats, type EventFormat } from '../events/discovery.model'
import type { EventContext } from '../events/model'

export const bookingStatusLabels = {
  CONFIRMED: 'Confirmed', CANCELLED: 'Cancelled', PENDING: 'Pending', REJECTED: 'Rejected',
} as const

export type StudentBooking = {
  id: string
  status: keyof typeof bookingStatusLabels
  eventId: string
  title: string
  organizerName: string
  imageUrl?: string | null
  startDate: string
  format: EventFormat
  eventRemoved: boolean
  canDownloadTicket: boolean
  canJoinOnline: boolean
}

type StudentTicket = { file: Blob; filename: string }

export type StudentBookingsService = {
  list: (context: EventContext) => Promise<readonly StudentBooking[]>
  downloadTicket: (booking: StudentBooking, context: EventContext) => Promise<StudentTicket>
  joinOnline: (booking: StudentBooking, context: EventContext) => Promise<{ url: string }>
}

export class StudentBookingsError extends Error {
  readonly kind: 'unavailable' | 'forbidden' | 'session' | 'cancelled' | 'removed' | 'invalid'

  constructor(kind: StudentBookingsError['kind']) {
    super({
      unavailable: 'Could not complete this action. Please try again.',
      forbidden: 'Your account cannot access this booking.',
      session: 'Sign in again to access your booking.',
      cancelled: 'This booking has been cancelled.',
      removed: 'This event is no longer available.',
      invalid: 'The service returned an invalid result. Please try again.',
    }[kind])
    this.name = 'StudentBookingsError'
    this.kind = kind
  }
}

export function saveStudentTicket({ file, filename }: StudentTicket) {
  if (!file.size) throw new StudentBookingsError('invalid')

  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = filename.replace(/[\\/]/g, '_').trim() || 'younity-ticket'
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

export function openStudentJoinLink(value: string) {
  const url = URL.canParse(value) ? new URL(value) : null
  if (url?.protocol !== 'https:' || url.username || url.password) {
    throw new StudentBookingsError('invalid')
  }
  window.location.assign(url.href)
}

function isStudentBooking(value: unknown): value is StudentBooking {
  if (typeof value !== 'object' || value === null) return false
  const row = value as Record<string, unknown>
  return ['id', 'eventId', 'title', 'organizerName'].every(
    key => typeof row[key] === 'string' && row[key].trim().length > 0,
  ) && typeof row.startDate === 'string' && Number.isFinite(Date.parse(row.startDate))
    && (row.imageUrl == null || typeof row.imageUrl === 'string')
    && typeof row.status === 'string' && Object.hasOwn(bookingStatusLabels, row.status)
    && formats.some(format => format === row.format)
    && ['eventRemoved', 'canJoinOnline', 'canDownloadTicket'].every(key => typeof row[key] === 'boolean')
}

async function get(path: string, { request, signal }: EventContext) {
  const response = await request(path, { credentials: 'include', cache: 'no-store', signal })
  if (response.ok) return response
  if (response.status === 401) throw new StudentBookingsError('session')
  if (response.status === 403) throw new StudentBookingsError('forbidden')
  if (response.status === 409) {
    const body = await response.json().catch(() => null)
    if (body?.code === 'EVENT_REMOVED') throw new StudentBookingsError('removed')
    if (body?.code === 'BOOKING_CANCELLED') throw new StudentBookingsError('cancelled')
  }
  throw new StudentBookingsError('unavailable')
}

export const productionStudentBookings: StudentBookingsService = {
  async list(context) {
    const response = await get('/api/student/bookings', context)
    const body = await response.json()
    if (!Array.isArray(body?.items) || !body.items.every(isStudentBooking)) {
      throw new StudentBookingsError('invalid')
    }
    return body.items
  },
  async downloadTicket({ id }, context) {
    const response = await get(`/api/student/bookings/${encodeURIComponent(id)}/ticket`, context)
    const file = await response.blob()
    if (file.type.split(';')[0] !== 'application/pdf' || !file.size) throw new StudentBookingsError('invalid')
    return { file, filename: `younity-ticket-${id}.pdf` }
  },
  async joinOnline({ eventId }, context) {
    const response = await get(`/api/events/${encodeURIComponent(eventId)}/my-booking/join`, context)
    const body = await response.json()
    if (typeof body?.onlineUrl !== 'string') throw new StudentBookingsError('invalid')
    return { url: body.onlineUrl }
  },
}

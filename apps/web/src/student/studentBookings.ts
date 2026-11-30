import type { Booking, EventFormat } from '../events/discovery.model'
import type { EventContext } from '../events/model'

export type StudentBooking = NonNullable<Booking> & {
  eventId: string
  title: string
  organizerName: string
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

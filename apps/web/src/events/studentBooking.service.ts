import { type Booking } from './discovery.model'

export type BookingMethod = 'POST' | 'DELETE'

const conflicts = new Map([
  ['Event is full', 'This event is full.'],
  ['Registration is closed', 'Registration is closed.'],
  ['Booking already exists', 'A booking already exists for this event.'],
  ['Only confirmed bookings can be cancelled', 'Only confirmed bookings can be cancelled.'],
  ['Checked-in bookings cannot be cancelled', 'You’ve checked in. Your booking is still confirmed.'],
  ['Event uses external registration', 'This event now uses external registration.'],
  ['Booking changed concurrently. Reload and try again', 'Your booking changed during this request. Check its current status.'],
])

export const uncertainBookingMessage = 'We could not verify the result of your request. Check the current booking status before trying again.'

export class BookingActionError extends Error {
  readonly recovery: 'session' | 'access' | 'reconcile'

  constructor(message: string, recovery: BookingActionError['recovery']) {
    super(message)
    this.recovery = recovery
  }
}

async function responseError(response: Response) {
  if (response.status === 401) return new BookingActionError('Sign in again to manage your booking.', 'session')
  const body: unknown = await response.json().catch(() => null)
  const message = body && typeof body === 'object' && 'message' in body ? body.message : null
  if (response.status === 403) {
    return new BookingActionError(message === 'Complete student onboarding before managing bookings'
      ? 'Complete student onboarding before managing your booking.'
      : 'Your account cannot manage this booking. Check your account status.', 'access')
  }
  if (response.status === 404) {
    if (message === 'Booking not found') {
      return new BookingActionError('No booking was found to cancel.', 'reconcile')
    }
    if (message === 'Event not found') {
      return new BookingActionError('This event is unavailable or no longer published.', 'reconcile')
    }
    return new BookingActionError('Could not find the event or booking. Check the current status.', 'reconcile')
  }
  if (response.status === 409) {
    return new BookingActionError((typeof message === 'string' && conflicts.get(message)) ||
      'The event or booking changed. Check the current status before trying again.', 'reconcile')
  }
  return new BookingActionError(uncertainBookingMessage, 'reconcile')
}

export async function changeStudentBooking(
  eventId: string, method: BookingMethod, request: typeof fetch, signal: AbortSignal,
): Promise<NonNullable<Booking>> {
  const response = await request(`/api/events/${encodeURIComponent(eventId)}/my-booking`, {
    method, credentials: 'include', cache: 'no-store', signal,
  })
  if (!response.ok) throw await responseError(response)

  const status = method === 'POST' ? 'CONFIRMED' : 'CANCELLED'
  const body: unknown = await response.json()
  const booking = body && typeof body === 'object' && 'booking' in body ? body.booking : null
  if (response.status !== (method === 'POST' ? 201 : 200) || !booking ||
      typeof booking !== 'object' || !('id' in booking) || typeof booking.id !== 'string' ||
      !booking.id.trim() || !('status' in booking) || booking.status !== status) {
    throw new BookingActionError(uncertainBookingMessage, 'reconcile')
  }
  return { id: booking.id, status }
}

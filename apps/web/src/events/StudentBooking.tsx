import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import ReferenceIcon from '../components/ReferenceIcon'
import { EventsError, type Booking, type EventDetail } from './discovery.model'
import { getEvent, getMyBooking } from './discovery.service'
import { BookingActionError, changeStudentBooking, uncertainBookingMessage, type BookingMethod } from './studentBooking.service'
import styles from './EventDetailPage.module.css'

type BookingState =
  | { state: 'loading' }
  | { state: 'ready'; booking: Booking }
  | { state: 'error'; message: string }
type Props = { event: EventDetail; onEventRefresh: (event: EventDetail) => void }

export default function StudentBooking(props: Props) {
  const auth = useAuth()
  if (auth.status !== 'authenticated' || auth.user.role !== 'STUDENT' ||
      auth.user.userStatus !== 'ACTIVE' || auth.user.onboarding?.complete !== true ||
      props.event.registrationMode !== 'AUTOMATIC') return null
  return <BookingPanel key={JSON.stringify([auth.user.id, props.event.id])}
    {...props} request={auth.requestProtected} />
}

function BookingPanel({ event, onEventRefresh, request }: Props & { request: typeof fetch }) {
  const [status, setStatus] = useState<BookingState>({ state: 'loading' })
  const [pending, setPending] = useState<BookingMethod | 'refresh' | null>(null)
  const [success, setSuccess] = useState<BookingMethod | null>(null)
  const [actionError, setActionError] = useState('')
  const [eventError, setEventError] = useState('')
  const [now, setNow] = useState(Date.now)
  // Serialize reads and writes, including clicks before React commits the disabled state.
  const active = useRef<AbortController | null>(null)
  const eventId = event.id
  const deadline = event.registrationDeadline ? Date.parse(event.registrationDeadline) : 0

  useEffect(() => {
    if (deadline <= now) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(deadline - Date.now(), 2_147_483_647)))
    return () => window.clearTimeout(timer)
  }, [deadline, now])

  useLayoutEffect(() => () => {
    // Discard updates after leaving this event or account. A write can still reach the server.
    active.current?.abort()
    active.current = null
  }, [])

  const loadBooking = useCallback(async (signal: AbortSignal): Promise<BookingState> => {
    try {
      const booking = await getMyBooking(eventId, signal, request)
      return { state: 'ready', booking }
    } catch (error) {
      return { state: 'error', message: error instanceof EventsError
        ? error.message : 'Could not check your booking. Please try again.' }
    }
  }, [eventId, request])

  useEffect(() => {
    const controller = new AbortController()
    active.current = controller
    void loadBooking(controller.signal).then(result => {
      if (!controller.signal.aborted) setStatus(result)
      if (active.current === controller) active.current = null
    })
    return () => {
      controller.abort()
      if (active.current === controller) active.current = null
    }
  }, [loadBooking])

  async function reconcile(signal: AbortSignal) {
    await Promise.all([
      loadBooking(signal).then(result => {
        if (!signal.aborted) setStatus(result)
      }),
      refreshEvent(signal),
    ])
  }

  async function refreshEvent(signal: AbortSignal) {
    try {
      const refreshed = await getEvent(eventId, signal)
      if (refreshed.id !== eventId) throw new EventsError('unavailable')
      if (!signal.aborted) {
        setEventError('')
        onEventRefresh(refreshed)
      }
    } catch (error) {
      if (!signal.aborted) setEventError(error instanceof EventsError && error.kind === 'not-found'
        ? 'This event is unavailable or no longer published.'
        : 'Could not refresh event availability. Check the current status before continuing.')
    }
  }

  async function retryStatus() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setPending('refresh')
    setActionError('')
    setStatus({ state: 'loading' })
    try {
      await reconcile(controller.signal)
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(null)
      }
    }
  }

  const closed = event.availability === 'CLOSED' || deadline <= now
  const canReserve = status.state === 'ready' && (status.booking === null || status.booking.status === 'CANCELLED') && event.availability === 'OPEN' && !closed
  const canCancel = status.state === 'ready' && status.booking?.status === 'CONFIRMED' && !status.booking.checkedIn && !closed

  async function mutate(method: BookingMethod) {
    if (active.current || eventError || !(method === 'POST' ? canReserve : canCancel)) return
    if (deadline <= Date.now()) {
      setNow(Date.now())
      return
    }
    const controller = new AbortController()
    active.current = controller
    setPending(method)
    setSuccess(null)
    setActionError('')
    try {
      const booking = await changeStudentBooking(eventId, method, request, controller.signal)
      if (controller.signal.aborted) return
      setStatus({ state: 'ready', booking })
      setSuccess(method)
      setPending('refresh')
      await refreshEvent(controller.signal)
    } catch (error) {
      if (controller.signal.aborted) return
      const failure = error instanceof BookingActionError ? error : new BookingActionError(uncertainBookingMessage, 'reconcile')
      setActionError(failure.message)
      if (failure.recovery === 'reconcile') {
        setStatus({ state: 'loading' })
        setPending('refresh')
        await reconcile(controller.signal)
      } else {
        setStatus({ state: 'error', message: failure.message })
        setActionError('')
      }
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(null)
      }
    }
  }

  return <section className={styles.booking} aria-label="Your booking">
    <h3>Your booking</h3>
    {status.state === 'loading' && <p role="status">Checking your booking…</p>}
    {status.state === 'error' && <p role="alert">Booking status is unknown. {status.message}</p>}
    {status.state === 'ready' && success !== 'POST' && <p role="status">{status.booking === null
      ? 'You have no booking for this event.' : status.booking.status === 'CONFIRMED'
        ? 'Your place is confirmed.' : 'Your booking is cancelled.'}</p>}
    {closed && <p>Registration is closed.</p>}
    {!closed && event.availability === 'FULL' && <p>This event is full.</p>}
    <div className={styles.bookingFeedback} data-reserved={success === 'POST'}>
      {success === 'POST' && <span className={styles.confirmationIcon}><ReferenceIcon name="check" /></span>}
      <div>
        <div className={styles.success} role="status">
          {success === 'POST' ? 'Reservation successful.' : success === 'DELETE' ? 'Cancellation successful.' : ''}
        </div>
        {success === 'POST' && <p>Your place is confirmed.</p>}
      </div>
    </div>
    {actionError && <p role="alert">{actionError}</p>}
    {eventError && <p role="alert">{eventError}</p>}
    {(status.state === 'error' || eventError) && <button className={styles.secondary} type="button" disabled={pending !== null}
      onClick={() => void retryStatus()}>Retry booking status</button>}
    {canReserve && <button className={styles.primary} type="button" disabled={pending !== null || !!eventError}
      onClick={() => void mutate('POST')}>{pending === 'POST' ? 'Reserving…' : 'Reserve a place'}</button>}
    {canCancel && <button className={styles.secondary} type="button" disabled={pending !== null || !!eventError}
      onClick={() => void mutate('DELETE')}>{pending === 'DELETE' ? 'Cancelling…' : 'Cancel booking'}</button>}
  </section>
}

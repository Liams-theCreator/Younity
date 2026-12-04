import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/useAuth'
import ReferenceIcon from '../components/ReferenceIcon'
import { formatLabels } from '../events/discovery.model'
import { EventUiError, type EventContext } from '../events/model'
import { useEventResource } from '../events/useEventResource'
import {
  StudentBookingsError,
  bookingStatusLabels,
  openStudentJoinLink,
  saveStudentTicket,
  type StudentBooking,
  type StudentBookingsService,
} from './studentBookings'
import styles from './student-bookings.module.css'

type Action = 'download' | 'join'
type RowState =
  | { status: 'idle' | 'downloaded' }
  | { status: 'pending'; action: Action }
  | { status: 'error'; error: StudentBookingsError }

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })

function BookingRow({
  booking,
  service,
  request,
}: {
  booking: StudentBooking
  service: StudentBookingsService
  request: EventContext['request']
}) {
  const [state, setState] = useState<RowState>({ status: 'idle' })
  const active = useRef<AbortController | null>(null)
  const statusLabel = useRef<HTMLSpanElement>(null)
  useEffect(() => () => active.current?.abort(), [])

  const denied = state.status === 'error' ? state.error.kind : undefined
  const removed = booking.eventRemoved || denied === 'removed'
  const cancelled = booking.status === 'CANCELLED' || denied === 'cancelled'
  const confirmed = !removed && !cancelled && booking.status === 'CONFIRMED'
  const canDownload = confirmed && booking.canDownloadTicket
  const canJoin = confirmed && booking.canJoinOnline && booking.format !== 'IN_PERSON'
  const pending = state.status === 'pending'
  const status = removed ? 'Event removed' : cancelled ? 'Cancelled' : bookingStatusLabels[booking.status]
  const starts = new Date(booking.startDate)
  const startsValid = Number.isFinite(starts.getTime())

  useEffect(() => {
    if (denied === 'removed' || denied === 'cancelled') statusLabel.current?.focus()
  }, [denied])

  async function run(action: Action) {
    if (active.current || (action === 'download' ? !canDownload : !canJoin)) return
    const controller = new AbortController()
    active.current = controller
    setState({ status: 'pending', action })

    try {
      const context = { request, signal: controller.signal }
      if (action === 'download') {
        const ticket = await service.downloadTicket(booking, context)
        if (controller.signal.aborted) return
        saveStudentTicket(ticket)
        setState({ status: 'downloaded' })
      } else {
        const { url } = await service.joinOnline(booking, context)
        if (controller.signal.aborted) return
        openStudentJoinLink(url)
        setState({ status: 'idle' })
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setState({
          status: 'error',
          error: cause instanceof StudentBookingsError ? cause : new StudentBookingsError('unavailable'),
        })
      }
    } finally {
      active.current = null
    }
  }

  return (
    <li className={styles.row}>
      <div className={styles.event}>
        <h2>{booking.title}</h2>
        <p>{booking.organizerName}</p>
      </div>
      {startsValid ? (
        <time className={styles.when} dateTime={booking.startDate}>
          <span className={styles.srOnly}>Starts </span>
          <strong>{dateFormat.format(starts)}</strong>
          <span>{timeFormat.format(starts)}</span>
        </time>
      ) : <span className={styles.when}>Start time unavailable</span>}
      <span className={styles.format}><span className={styles.srOnly}>Format </span>{formatLabels[booking.format]}</span>
      <span ref={statusLabel} tabIndex={-1} className={styles.status} data-confirmed={confirmed}>
        {status}
      </span>
      <div className={styles.actions}>
        {canDownload && (
          <button type="button" className={styles.primary} onClick={() => void run('download')} aria-disabled={pending}>
            <ReferenceIcon name="download" />
            {pending && state.action === 'download' ? 'Downloading…' : 'Download ticket'}
          </button>
        )}
        {canJoin && (
          <button type="button" onClick={() => void run('join')} aria-disabled={pending}>
            <ReferenceIcon name="videocam" />
            {pending && state.action === 'join' ? 'Opening…' : 'Join online'}
          </button>
        )}
        {!canDownload && !canJoin && <span>Ticket unavailable</span>}
      </div>
      {state.status === 'error' && <p role="alert" className={styles.feedback}>{state.error.message}</p>}
      {state.status === 'downloaded' && <p role="status" className={styles.feedback}>Ticket download started.</p>}
    </li>
  )
}

function BookingsList({ service }: { service: StudentBookingsService }) {
  const { requestProtected } = useAuth()
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      return await service.list({ request: requestProtected, signal })
    } catch (cause) {
      if (cause instanceof StudentBookingsError && (cause.kind === 'forbidden' || cause.kind === 'session')) {
        throw new EventUiError('forbidden')
      }
      throw cause
    }
  }, [service, requestProtected])
  const { data, error, loading, reload } = useEventResource(load)

  if (loading) return <p role="status" className={styles.notice}>Loading bookings…</p>
  if (error) {
    return (
      <div className={styles.notice}>
        <p role="alert">
          {error.kind === 'forbidden'
            ? 'Your account cannot access these bookings.'
            : 'Could not load your bookings. Please try again.'}
        </p>
        {error.kind !== 'forbidden' && <button type="button" onClick={reload}>Retry bookings</button>}
      </div>
    )
  }
  if (!data?.length) return <p className={styles.notice}>No bookings yet.</p>

  return (
    <section className={styles.list} aria-label="Event bookings">
      <div className={styles.columns} aria-hidden="true">
        <span>Event</span><span>Starts</span><span>Format</span><span>Status</span><span>Actions</span>
      </div>
      <ul role="list">
        {data.map((booking) => (
          <BookingRow key={booking.id} booking={booking} service={service} request={requestProtected} />
        ))}
      </ul>
    </section>
  )
}

export default function StudentBookingsPage({ service }: { service?: StudentBookingsService }) {
  const { user } = useAuth()
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus() }, [])

  return (
    <main className={styles.page}>
      <Link to="/events" className={styles.back}><ReferenceIcon name="arrow_back" /> Back to events</Link>
      <header>
        <h1 ref={title} tabIndex={-1}>My bookings</h1>
        <p>See your reservations, download tickets, and join events online.</p>
      </header>
      {service
        ? <BookingsList key={user?.id} service={service} />
        : <p role="alert" className={styles.notice}>Student bookings are temporarily unavailable.</p>}
    </main>
  )
}

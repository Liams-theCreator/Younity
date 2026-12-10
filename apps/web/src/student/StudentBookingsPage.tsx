import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { formatLabels } from '../events/discovery.model'
import EventCardArtwork from '../events/EventCardArtwork'
import { defaultEventArtwork } from '../events/eventArtwork'
import { EventIcon } from '../events/EventUi'
import eventStyles from '../events/events.module.css'
import { EventUiError, type EventContext } from '../events/model'
import headerStyles from '../events/reference-event.module.css'
import { useEventResource } from '../events/useEventResource'
import { safeImageUrl } from '../events/validation'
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
type BookingActionState =
  | { status: 'idle' | 'downloaded' }
  | { status: 'pending'; action: Action }
  | { status: 'error'; error: StudentBookingsError }

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function BookingCard({
  booking,
  service,
  request,
}: {
  booking: StudentBooking
  service: StudentBookingsService
  request: EventContext['request']
}) {
  const [state, setState] = useState<BookingActionState>({ status: 'idle' })
  const active = useRef<AbortController | null>(null)
  const statusLabel = useRef<HTMLSpanElement>(null)
  useEffect(() => () => active.current?.abort(), [])

  const denied = state.status === 'error' ? state.error.kind : undefined
  const removed = booking.eventRemoved || denied === 'removed'
  const image = removed ? null : safeImageUrl(booking.imageUrl ?? '') ?? defaultEventArtwork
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
    <li className={eventStyles.draftCard}>
      <EventCardArtwork key={image} url={image} />
      <div className={eventStyles.draftContent}>
        <div className={eventStyles.draftMeta}>
          <span ref={statusLabel} tabIndex={-1} className={`${eventStyles.draftBadge} ${styles.status}`} data-confirmed={confirmed}>
            <EventIcon name="confirmation_number" />
            <span>{status}</span>
          </span>
          <span>{booking.organizerName}</span>
        </div>
        <h2>{booking.title}</h2>
        <div className={eventStyles.draftDetails}>
          <span>
            <EventIcon name="calendar_month" />
            {startsValid ? (
              <time dateTime={booking.startDate}>
                <span className={eventStyles.srOnly}>Starts </span>
                {dateFormat.format(starts)}
              </time>
            ) : 'Start time unavailable'}
          </span>
          <span>
            <EventIcon name={booking.format === 'ONLINE' ? 'videocam' : 'location_on'} />
            {formatLabels[booking.format]}
          </span>
        </div>
        {state.status === 'error' && <p role="alert" className={styles.feedback}>{state.error.message}</p>}
        {state.status === 'downloaded' && <p role="status" className={styles.feedback}>Ticket download started.</p>}
      </div>
      <div className={`${eventStyles.eventActions} ${styles.actions}`}>
        {canDownload && (
          <button type="button" className={styles.primary} onClick={() => void run('download')} aria-disabled={pending}>
            <EventIcon name="download" />
            {pending && state.action === 'download' ? 'Downloading…' : 'Download ticket'}
          </button>
        )}
        {canJoin && (
          <button type="button" onClick={() => void run('join')} aria-disabled={pending}>
            <EventIcon name="videocam" />
            {pending && state.action === 'join' ? 'Opening…' : 'Join online'}
          </button>
        )}
        {!canDownload && !canJoin && <span>Ticket unavailable</span>}
      </div>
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
    <section aria-label="Event bookings">
      <ul className={eventStyles.draftList} role="list">
        {data.map((booking) => (
          <BookingCard key={booking.id} booking={booking} service={service} request={requestProtected} />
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
      <header className={headerStyles.pageHeader}>
        <div>
          <h1 ref={title} tabIndex={-1}>My bookings</h1>
          <p className={headerStyles.introduction}>See your reservations, download tickets, and join events online.</p>
        </div>
        <Link to="/events" className={headerStyles.headerLink}><EventIcon name="arrow_back" /> Back to events</Link>
      </header>
      {service
        ? <BookingsList key={user?.id} service={service} />
        : <p role="alert" className={styles.notice}>Student bookings are temporarily unavailable.</p>}
    </main>
  )
}

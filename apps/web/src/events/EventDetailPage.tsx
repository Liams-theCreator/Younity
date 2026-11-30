import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { getEvent } from './discovery.service'
import { eventDate, formatLabels, type EventDetail } from './discovery.model'
import StudentBooking from './StudentBooking'
import { useResource } from './useResource'
import styles from './discovery.module.css'

export default function EventDetailPage() {
  const { eventId = '' } = useParams()
  const auth = useAuth()
  const load = useCallback((signal: AbortSignal) => getEvent(eventId, signal), [eventId])
  const result = useResource(eventId, load)
  const [refresh, setRefresh] = useState<{ source: EventDetail; event: EventDetail }>()
  const original = result.state === 'ready' ? result.data : null
  const event = refresh && refresh.source === original ? refresh.event : original
  const eligible = auth.status === 'authenticated' && auth.user.role === 'STUDENT' &&
    auth.user.userStatus === 'ACTIVE' && auth.user.onboarding?.complete === true

  return <main className={styles.page}>
    <Link to="/events">Back to events</Link>
    {result.state === 'loading' && <p role="status">Loading event…</p>}
    {result.state === 'error' && <section role="alert"><h1>{result.error.kind === 'not-found' ? 'Event unavailable' : 'Could not load event'}</h1><p>{result.error.message}</p>{result.error.kind !== 'not-found' && <button type="button" onClick={result.retry}>Retry event</button>}</section>}
    {event && <>
      <article className={styles.card}>
        <p className={styles.tag}>{formatLabels[event.format]}</p>
        <h1>{event.title}</h1>
        <p>Organized by {event.organization.name}</p>
        <p className={styles.description}>{event.description}</p>
        <dl className={styles.facts}>
          <div><dt>Starts</dt><dd><time dateTime={event.startDate}>{eventDate(event.startDate)}</time></dd></div>
          <div><dt>Ends</dt><dd><time dateTime={event.endDate}>{eventDate(event.endDate)}</time></dd></div>
          <div><dt>Location</dt><dd>{event.location ?? (event.format === 'ONLINE' ? 'Online event' : 'Location to be announced')}</dd></div>
          <div><dt>Categories</dt><dd>{event.categories.map(c => c.name).join(' · ')}</dd></div>
          <div><dt>Registration</dt><dd>{event.registrationMode === 'AUTOMATIC' ? 'Through Younity' : 'External registration'}</dd></div>
          {event.registrationDeadline && <div><dt>Registration deadline</dt><dd>{eventDate(event.registrationDeadline)}</dd></div>}
          <div><dt>Availability</dt><dd>{event.availability === 'FULL' ? 'Full' : event.availability === 'CLOSED' ? 'Registration closed' : 'Registration open'}</dd></div>
        </dl>
      </article>
      {event.registrationMode === 'EXTERNAL' ? <section className={styles.card}>
        <h2>Register with the organizer</h2><p>Confirmation and joining instructions are handled by the external organizer. Opening this link does not reserve a place through Younity.</p>
        <a href={event.externalRegistrationUrl!} target="_blank" rel="noopener noreferrer">Open external registration (new tab)</a>
      </section> : <>
        {auth.status === 'loading' && <p role="status">Checking your account…</p>}
        {event.availability !== 'CLOSED' && (auth.status === 'anonymous' || auth.status === 'error') && <section className={styles.card}><p>Sign in with a student account to register through Younity.</p><Link to="/login">Sign in</Link>{' · '}<Link to="/register/student">Create student account</Link></section>}
        {event.availability !== 'CLOSED' && auth.status === 'authenticated' && !eligible && <section className={styles.card}>{auth.user.role !== 'STUDENT'
          ? <p>Only student accounts can reserve places through Younity.</p>
          : <><p>Complete student onboarding before registering.</p><Link to={auth.destination ?? '/login'}>Continue onboarding</Link></>}</section>}
        {eligible && original && <StudentBooking event={event} onEventRefresh={updated => setRefresh({ source: original, event: updated })} />}
      </>}
    </>}
  </main>
}

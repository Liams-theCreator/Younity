import { useCallback, useState } from 'react'
import { Link, useParams } from 'react-router'
import SessionExpiredNotice from '../auth/SessionExpiredNotice'
import { useAuth } from '../auth/useAuth'
import ReferenceIcon from '../components/ReferenceIcon'
import { getEvent } from './discovery.service'
import { eventDate, formatLabels, type EventDetail } from './discovery.model'
import { defaultEventArtwork } from './eventArtwork'
import StudentBooking from './StudentBooking'
import { useResource } from './useResource'
import styles from './EventDetailPage.module.css'

const formats = { IN_PERSON: 'location_on', ONLINE: 'videocam', HYBRID: 'devices' }
const availability = { OPEN: 'Registration open', FULL: 'Full', CLOSED: 'Registration closed' }

function EventCover({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className={styles.cover}>
      <img src={failed ? defaultEventArtwork : src ?? defaultEventArtwork}
        alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    </div>
  )
}

export default function EventDetailPage() {
  const { eventId = '' } = useParams()
  const auth = useAuth()
  const load = useCallback((signal: AbortSignal) => getEvent(eventId, signal), [eventId])
  const result = useResource(eventId, load)
  const [refresh, setRefresh] = useState<{ source: EventDetail; event: EventDetail }>()
  const original = result.state === 'ready' ? result.data : null
  const event = refresh && refresh.source === original ? refresh.event : original
  const expired = auth.status === 'anonymous' && auth.reason === 'expired'
  const signInState = { returnTo: `/events/${encodeURIComponent(eventId)}` }
  const eligible = auth.status === 'authenticated' && auth.user.role === 'STUDENT' &&
    auth.user.userStatus === 'ACTIVE' && auth.user.onboarding?.complete === true

  return (
    <main className={styles.page}>
      <Link to="/events" className={styles.back}><ReferenceIcon name="arrow_back" /> Back to events</Link>
      {result.state === 'loading' && <p className={styles.state} role="status">Loading event…</p>}
      {result.state === 'error' && (
        <section className={styles.state} role="alert">
          <span className={styles.icon}><ReferenceIcon name={result.error.kind === 'not-found' ? 'event_busy' : 'cloud_off'} /></span>
          <h1>{result.error.kind === 'not-found' ? 'Event unavailable' : 'Could not load event'}</h1>
          <p>{result.error.kind === 'unavailable' ? 'Event details are temporarily unavailable. Try loading this page again in a moment.' : result.error.message}</p>
          {result.error.kind !== 'not-found' && <button className={styles.secondary} type="button" onClick={result.retry}>Retry event</button>}
        </section>
      )}
      {event && (
        <>
          <header className={styles.hero}>
            <div className={styles.heroContent}>
              <span className={styles.format}><ReferenceIcon name={formats[event.format]} /> {formatLabels[event.format]}</span>
              <h1>{event.title}</h1>
              <p>Organized by <Link className={styles.organizerLink} to={`/organizations/${encodeURIComponent(event.organization.id)}`}>{event.organization.name}</Link></p>
              {event.ended && <span className={styles.format}>Ended</span>}
              {event.categories.length > 0 && (
                <ul className={styles.categories} aria-label="Event categories">
                  {event.categories.map(category => <li key={category.id}>{category.name}</li>)}
                </ul>
              )}
            </div>
            <EventCover key={event.imageUrl ?? event.id} src={event.imageUrl} />
          </header>

          <div className={styles.grid}>
            <aside className={styles.registration} aria-label="Registration">
              <section className={styles.registrationCard}>
                <div className={styles.registrationHeader}>
                  <span className={styles.icon}><ReferenceIcon name="confirmation_number" /></span>
                  <h2>Registration</h2>
                </div>
                <dl className={styles.registrationFacts}>
                  <div>
                    <dt className="sr-only">Availability</dt>
                    <dd className={styles.availability} data-state={event.availability}>{availability[event.availability]}</dd>
                  </div>
                  <div><dt>Registration method</dt><dd>{event.registrationMode === 'AUTOMATIC' ? 'Through Younity' : 'External registration'}</dd></div>
                  {event.registrationDeadline && <div><dt>Registration deadline</dt><dd><time dateTime={event.registrationDeadline}>{eventDate(event.registrationDeadline)}</time></dd></div>}
                </dl>
                {!event.ended && (event.registrationMode === 'EXTERNAL' ? (
                  <div className={styles.registrationAction}>
                    <p>Confirmation and joining instructions are handled by the external organizer. Opening this link does not reserve a place through Younity.</p>
                    <a className={styles.primary} href={event.externalRegistrationUrl!} target="_blank" rel="noopener noreferrer">
                      Open external registration (new tab) <ReferenceIcon name="open_in_new" />
                    </a>
                  </div>
                ) : (
                  <>
                    {auth.status === 'loading' && <p role="status">Checking your account…</p>}
                    {expired && (
                      <div className={styles.registrationAction}>
                        <SessionExpiredNotice><p>Sign in to check or manage your booking.</p></SessionExpiredNotice>
                        <Link className={styles.primary} to="/login" state={signInState}>Sign in again</Link>
                      </div>
                    )}
                    {!expired && event.availability !== 'CLOSED' && auth.status === 'anonymous' && (
                      <div className={styles.registrationAction}>
                        <p>Sign in with a student account to register through Younity.</p>
                        <Link className={styles.primary} to="/login" state={signInState}>Sign in</Link>
                        <Link className={styles.secondary} to="/register/student">Create student account</Link>
                      </div>
                    )}
                    {auth.status === 'error' && (
                      <div className={styles.registrationAction}>
                        <p role="alert">{auth.error}</p>
                        <button className={styles.secondary} type="button" onClick={() => {
                          if (auth.operation === 'logout') void auth.signOut().catch(() => undefined)
                          else void auth.refreshSession()
                        }}>{auth.operation === 'logout' ? 'Retry sign out' : 'Retry session check'}</button>
                      </div>
                    )}
                    {event.availability !== 'CLOSED' && auth.status === 'authenticated' && !eligible && (
                      <div className={styles.registrationAction}>
                        {auth.user.role !== 'STUDENT'
                          ? <p>Only student accounts can reserve places through Younity.</p>
                          : <><p>Complete student onboarding before registering.</p><Link className={styles.primary} to={auth.destination ?? '/login'}>Continue onboarding</Link></>}
                      </div>
                    )}
                    {eligible && original && <StudentBooking event={event} onEventRefresh={updated => setRefresh({ source: original, event: updated })} />}
                  </>
                ))}
              </section>
            </aside>

            <div className={styles.details}>
              <section className={styles.information} aria-labelledby="event-schedule">
                <h2 id="event-schedule">When and where</h2>
                <dl className={styles.facts}>
                  <div><dt><span className={styles.icon}><ReferenceIcon name="calendar_today" /></span>Starts</dt><dd><time dateTime={event.startDate}>{eventDate(event.startDate)}</time></dd></div>
                  <div><dt><span className={styles.icon}><ReferenceIcon name="schedule" /></span>Ends</dt><dd><time dateTime={event.endDate}>{eventDate(event.endDate)}</time></dd></div>
                  <div><dt><span className={styles.icon}><ReferenceIcon name={formats[event.format]} /></span>Location</dt><dd>{event.location ?? (event.format === 'ONLINE' ? 'Online event' : 'Location to be announced')}</dd></div>
                </dl>
              </section>
              <section className={styles.information} aria-labelledby="event-about">
                <h2 id="event-about">About this event</h2>
                <p className={styles.description}>{event.description}</p>
              </section>
            </div>
          </div>
        </>
      )}
    </main>
  )
}

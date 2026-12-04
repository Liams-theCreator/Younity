import { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { formatLabels } from '../events/discovery.model'
import AdminIcon from './AdminIcon'
import AdminEventDetails from './AdminEventDetails'
import { moderationStatusLabels, type EventRemoval, type EventModerationService, type ModerationEventSummary } from './eventModeration'
import { ReviewDate } from './ReviewMetadata'
import { useReviewResource } from './useReviewResource'
import review from './review.module.css'
import styles from './eventModeration.module.css'

const filters = [
  { value: null, label: 'All events' },
  { value: 'PUBLISHED', label: 'Published' },
  { value: 'REMOVED', label: 'Removed' },
] as const
type StatusFilter = typeof filters[number]['value']

function EventModerationQueue({ service, request }: { service: EventModerationService; request: typeof fetch }) {
  const [filter, setFilter] = useState<StatusFilter>(null)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [updated, setUpdated] = useState(new Map<string, ModerationEventSummary>())
  const [notice, setNotice] = useState('')
  const feedback = useRef<HTMLParagraphElement>(null)
  const disclosureId = useId()
  const searchId = useId()
  const load = useCallback(async (signal: AbortSignal) => service.list({ signal, request }), [service, request])
  const { resource, reload } = useReviewResource(load)

  useEffect(() => {
    if (notice) feedback.current?.focus()
  }, [notice])

  const updateEvent = useCallback((event: ModerationEventSummary) => {
    setUpdated((current) => new Map(current).set(event.id, event))
  }, [])

  function onRemoved(event: EventRemoval) {
    updateEvent(event)
    const delivery = event.emailDelivery === 'SENT' ? 'Organizer email sent.' : 'Organizer email delivery failed.'
    setNotice(`${event.title} was removed. ${delivery}`)
  }

  const normalizedQuery = query.trim().toLowerCase()
  const available = resource.status === 'ready' ? resource.data.map((event) => updated.get(event.id) ?? event) : []
  const visible = available.filter((event) =>
    (!filter || event.status === filter) &&
    [event.title, event.organizerName].some((value) => value.toLowerCase().includes(normalizedQuery)),
  )

  return (
    <>
      {notice && <p ref={feedback} role="status" tabIndex={-1} className={review.notice}>{notice}</p>}
      <section className={review.queue} aria-label="Events">
        {resource.status === 'loading' && (
          <div className={review.loading}>
            <p role="status">Loading events…</p>
            <div aria-hidden="true" className={review.skeleton}>
              {[0, 1, 2, 3].map((row) => <div key={row}><span /><span /><span /></div>)}
            </div>
          </div>
        )}
        {resource.status === 'error' && (
          <div className={review.errorState}>
            <span className={review.errorIcon}><AdminIcon name="error" /></span>
            <h2>Could not load events</h2>
            <p role="alert">
              {resource.error.kind === 'forbidden' ? 'You do not have permission to review events.' : 'Check your connection and try again.'}
            </p>
            {resource.error.kind !== 'forbidden' && <button type="button" onClick={reload}>Retry loading events</button>}
          </div>
        )}
        {resource.status === 'ready' && (
          <>
            <div className={`${review.toolbar} ${styles.toolbar}`}>
              <div className={styles.filters} role="group" aria-label="Event status">
                {filters.map(({ value, label }) => (
                  <button key={label} type="button" aria-pressed={filter === value} disabled={pending} onClick={() => {
                    setFilter(value)
                    setSelectedId(null)
                  }}>{label}</button>
                ))}
              </div>
              <div className={review.searchField}>
                <AdminIcon name="search" />
                <label className={review.srOnly} htmlFor={searchId}>Search events</label>
                <input id={searchId} type="search" placeholder="Search events" value={query} disabled={pending} onChange={(event) => {
                  setQuery(event.target.value)
                  setSelectedId(null)
                }} />
              </div>
            </div>
            <div className={review.criteria}>
              <span aria-live="polite">{visible.length} {visible.length === 1 ? 'event' : 'events'} shown</span>
            </div>
            {visible.length === 0 ? (
              <div className={review.emptyState}>
                <span className={review.emptyIcon}><AdminIcon name="event_note" /></span>
                <h2>{available.length === 0 ? 'No events available for review' : 'No matching events'}</h2>
                {available.length > 0 && <p>Try a different search or event status.</p>}
              </div>
            ) : (
              <table className={`${review.table} ${styles.table}`}>
                <caption className={review.srOnly}>Events available for moderation</caption>
                <thead><tr>
                  <th scope="col">Event</th>
                  <th scope="col" className={styles.desktopColumn}>Starts</th>
                  <th scope="col" className={styles.desktopColumn}>Format</th>
                  <th scope="col">Status</th>
                  <th scope="col"><span className={review.srOnly}>Details</span></th>
                </tr></thead>
                <tbody>
                  {visible.map((event) => {
                    const selected = selectedId === event.id
                    return (
                      <Fragment key={event.id}>
                        <tr className={selected ? styles.selected : undefined}>
                          <th scope="row">
                            <div className={review.identity}>
                              <span className={`${review.organizationAvatar} ${styles.eventIcon}`} aria-hidden="true"><AdminIcon name="event" /></span>
                              <div className={styles.eventName}>
                                <strong>{event.title}</strong>
                                <small>{event.organizerName}</small>
                              </div>
                            </div>
                          </th>
                          <td className={styles.desktopColumn}>{event.startDate ? <ReviewDate value={event.startDate} /> : 'Date unavailable'}</td>
                          <td className={styles.desktopColumn}>{event.format ? formatLabels[event.format] : 'Format unavailable'}</td>
                          <td><span className={`${review.badge} ${styles.badge}`} data-status={event.status}>{moderationStatusLabels[event.status]}</span></td>
                          <td>
                            <button type="button" className={styles.disclosure}
                              aria-label={`${selected ? 'Hide' : 'Review'} details for ${event.title}`}
                              aria-expanded={selected}
                              aria-controls={selected ? disclosureId : undefined}
                              disabled={pending}
                              onClick={() => {
                                setNotice('')
                                setSelectedId(selected ? null : event.id)
                              }}>
                              <AdminIcon name={selected ? 'expand_less' : 'chevron_right'} />
                            </button>
                          </td>
                        </tr>
                        {selected && (
                          <tr className={styles.expansion}>
                            <td colSpan={5} id={disclosureId}>
                              <AdminEventDetails id={event.id} service={service} request={request}
                                onPendingChange={setPending} onUpdate={updateEvent} onRemoved={onRemoved} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            )}
          </>
        )}
      </section>
    </>
  )
}

export default function AdminEventsPage({ service }: { service?: EventModerationService }) {
  const { requestProtected, user } = useAuth()
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus() }, [])

  return (
    <main className={`${review.page} ${styles.page}`}>
      <header className={review.header}>
        <div>
          <h1 ref={title} tabIndex={-1}>Event moderation</h1>
          <p>Review published events and remove listings that violate Younity requirements.</p>
        </div>
      </header>
      {service
        ? <EventModerationQueue key={user?.id} service={service} request={requestProtected} />
        : <section className={`${review.queue} ${review.errorState}`}>
            <span className={review.errorIcon}><AdminIcon name="event_busy" /></span>
            <h2>Event moderation unavailable</h2>
            <p role="alert">The event moderation service is unavailable.</p>
          </section>}
    </main>
  )
}

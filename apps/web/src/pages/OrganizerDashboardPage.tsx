import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { EventIcon, EventState } from '../events/EventUi'
import { EventUiError, formatLabels, type EventServices } from '../events/model'
import { useEventResource } from '../events/useEventResource'
import OrganizerApiAccessDialog from './OrganizerApiAccessDialog'
import styles from './OrganizerDashboardPage.module.css'
import headerStyles from '../events/reference-event.module.css'

function dateText(value: string) {
  return new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
}
const eventDates = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' })
const shortMonth = new Intl.DateTimeFormat('en-GB', { month: 'short' })

function scheduleText(start: string, end: string) {
  const first = new Date(start)
  const last = new Date(end)
  const allDay = first.getHours() === 0 && first.getMinutes() === 0 &&
    last.getHours() === 23 && last.getMinutes() === 59
  return allDay ? eventDates.formatRange(first, last) : dateText(start)
}

export default function OrganizerDashboardPage({ service }: { service: EventServices }) {
  const { user, requestProtected } = useAuth()
  const [apiAccessOpen, setApiAccessOpen] = useState(false)
  const apiAccessButton = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const load = useCallback(async (signal: AbortSignal) => {
    if (!service.dashboard) throw new EventUiError('unavailable')
    return service.dashboard({ request: requestProtected, signal })
  }, [service, requestProtected])
  const resource = useEventResource(load)
  const data = resource.data
  useEffect(() => { heading.current?.focus() }, [])
  const metrics = [
    { tone: 'blue', label: 'Active events', value: data?.metrics.activeEvents, icon: 'event_available', detail: 'Upcoming and ongoing events' },
    { tone: 'teal', label: 'Confirmed bookings', value: data?.metrics.confirmedBookings, icon: 'how_to_reg', detail: 'Includes past and removed events' },
    {
      tone: 'violet', label: 'Capacity utilization', value: data?.metrics.capacityUtilization, icon: 'pie_chart', percent: true,
      detail: data?.metrics.capacityUtilization === null
        ? 'No active event has a seat limit for bookings on Younity.'
        : 'Share of seats booked at active events with a Younity booking limit',
    },
    { tone: 'amber', label: 'Event drafts', value: data?.metrics.draftCount, icon: 'edit_note', detail: 'Saved and ready to continue' },
  ]
  return (
    <div className={styles.workspace} data-organizer-workspace="">
      <div className={styles.page} data-organizer-page="">
        <header className={headerStyles.pageHeader}>
          <div>
            <div className={styles.heroTitle}>
              <h1 ref={heading} tabIndex={-1}>Organizer dashboard</h1>
              <span className={styles.verified} title={data?.organizationName}><EventIcon name="verified" /> Verified organizer</span>
            </div>
            <p className={headerStyles.introduction}>Welcome back, <strong>{data?.organizerName || user?.email}</strong>. Here’s what’s happening with your campus events.</p>
          </div>
          <div className={styles.headerActions}>
            <Link to="/organizer/events/new">
              <EventIcon name="add" /> Create event
            </Link>
            <button ref={apiAccessButton} type="button" aria-haspopup="dialog"
              onClick={() => setApiAccessOpen(true)}>API access</button>
          </div>
        </header>
        {apiAccessOpen && <OrganizerApiAccessDialog onClose={() => {
          setApiAccessOpen(false)
          apiAccessButton.current?.focus()
        }} />}
        <main>
        <section className={styles.metrics} aria-label="Organization overview" aria-busy={resource.loading}>
          {metrics.map(metric => (
            <article className={styles.metric} data-tone={metric.tone} key={metric.label}>
              <div><h2>{metric.label}</h2><span className={styles.metricIcon}><EventIcon name={metric.icon} /></span></div>
              <strong className={styles.value}>{resource.loading ? '…' : metric.value == null ? '—' : `${metric.value.toLocaleString('en-GB')}${metric.percent ? '%' : ''}`}</strong>
              {metric.percent && metric.value != null && <div className={styles.meter} role="meter" aria-label="Capacity utilization" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, metric.value)} aria-valuetext={`${metric.value}%`}><i style={{ width: `${Math.min(100, metric.value)}%` }} /></div>}
              <p>{metric.detail}</p>
            </article>
          ))}
        </section>
        {(resource.loading || resource.error) && <section className={styles.panel}><EventState loading={resource.loading} error={resource.error} retry={resource.reload} unavailableTitle="Dashboard unavailable" /></section>}
        {data && (
          <div className={styles.columns}>
              <section className={styles.panel} aria-labelledby="upcoming-events">
                <div className={styles.sectionHeading}><h2 id="upcoming-events"><EventIcon name="calendar_month" />Upcoming events</h2><Link to="/organizer/events?view=published">View published events<EventIcon name="arrow_forward" /></Link></div>
                {data.upcomingEvents.length === 0 ? (
                  <div className={styles.empty}><EventIcon name="event_available" /><h3>Your next event starts here</h3><p>Upcoming published events will appear in your schedule.</p><Link to="/organizer/events/new">Create an event<EventIcon name="arrow_forward" /></Link></div>
                ) : (
                  <ul className={styles.eventList}>{data.upcomingEvents.map(event => {
                    const date = new Date(event.startDate)
                    return <li className={styles.eventCard} key={event.id}>
                      <span className={styles.dateTile} aria-hidden="true">
                        <strong>{date.getDate()}</strong>
                        <span>{shortMonth.format(date)}</span>
                      </span>
                      <div className={styles.eventBody}>
                        <div className={styles.eventLabels}>
                          <span className={styles.format} data-format={event.format}>{formatLabels[event.format]}</span>
                          <span className={styles.published}>Published</span>
                        </div>
                        <h3>{event.title}</h3>
                        <div className={styles.eventMeta}>
                          <span><EventIcon name="schedule" /><time dateTime={event.startDate}>{scheduleText(event.startDate, event.endDate)}</time></span>
                          {event.location && <span><EventIcon name="pin_drop" />{event.location}</span>}
                        </div>
                      </div>
                      <div className={styles.eventFooter}>
                        <span><strong>{event.confirmedCount}</strong> confirmed on Younity{event.capacity !== null ? ` / ${event.capacity} capacity` : ''}</span>
                        <Link to="/organizer/bookings">Bookings<EventIcon name="arrow_forward" /></Link>
                      </div>
                    </li>
                  })}</ul>
                )}
              </section>
              <section className={styles.panel} aria-labelledby="recent-bookings">
                <div className={styles.sectionHeading}><h2 id="recent-bookings"><EventIcon name="notifications_active" />Recent booking activity</h2><button type="button" onClick={resource.reload} aria-label="Refresh dashboard"><EventIcon name="refresh" /></button></div>
                {data.recentBookings.length === 0 ? <div className={styles.activityEmpty}>
                  <span><EventIcon name="inbox" /></span>
                  <h3>No recent activity</h3>
                  <p>New bookings and cancellations will appear here.</p>
                </div> : (
                  <ul className={styles.activity}>{data.recentBookings.map(booking => <li key={booking.id}>
                    <span className={styles.initial} aria-hidden="true">{booking.participantName.slice(0, 1).toLocaleUpperCase()}</span><div><strong>{booking.participantName}</strong><span className={styles.bookingStatus} data-status={booking.status}>{booking.status === 'CONFIRMED' ? 'Confirmed' : 'Cancelled'}</span><p>{booking.eventTitle}</p><time dateTime={booking.updatedAt}>{dateText(booking.updatedAt)}</time></div>
                  </li>)}</ul>
                )}
                <Link className={styles.panelLink} to="/organizer/bookings">View booking directory<EventIcon name="chevron_right" /></Link>
              </section>
              <section className={`${styles.panel} ${styles.draftPanel}`} aria-labelledby="event-drafts">
                <div className={styles.sectionHeading}><h2 id="event-drafts"><EventIcon name="pending_actions" />Continue your drafts</h2><Link to="/organizer/events">All drafts<EventIcon name="arrow_forward" /></Link></div>
                {data.drafts.length === 0 ? <div className={styles.draftEmpty}>
                  <span className={styles.draftIcon}><EventIcon name="inventory_2" /></span>
                  <div><h3>Your saved drafts will appear here</h3><p>Start an event and save your progress to finish later.</p></div>
                  <Link to="/organizer/events/new"><EventIcon name="add" /> Start a new draft</Link>
                </div> : (
                  <ul className={styles.drafts}>{data.drafts.map(draft => <li key={draft.id}>
                    <span className={styles.draftIcon}><EventIcon name="edit_note" /></span><div><span className={styles.draftBadge}>Draft</span><h3>{draft.title.trim() || 'Untitled event'}</h3><p>Last saved <time dateTime={draft.updatedAt}>{dateText(draft.updatedAt)}</time></p></div>
                    <Link to={`/organizer/events/${encodeURIComponent(draft.id)}/edit`} aria-label={`Continue editing ${draft.title.trim() || 'Untitled event'}`}>Continue<EventIcon name="chevron_right" /></Link>
                  </li>)}</ul>
                )}
              </section>
          </div>
        )}
        </main>
      </div>
    </div>
  )
}

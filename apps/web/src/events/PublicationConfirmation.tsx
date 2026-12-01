import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { EventIcon } from './EventUi'
import { formatLabels, type EventValues } from './model'
import { ReferenceCover } from './ReferencePreview'
import styles from './reference-event.module.css'

const QRCode = lazy(async () => ({ default: (await import('qrcode.react')).QRCodeSVG }))
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric',
})
const publishedEvents = '/organizer/events?view=published'

export default function PublicationConfirmation({ eventId, message, values }: {
  eventId?: string
  message: string
  values: EventValues
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  const linkInput = useRef<HTMLInputElement>(null)
  const [feedback, setFeedback] = useState('')
  const [showQr, setShowQr] = useState(false)
  const eventTitle = values.title.trim()
  const eventPath = eventId ? `/events/${encodeURIComponent(eventId)}` : ''
  const url = eventPath ? new URL(eventPath, window.location.origin).href : ''
  const start = Date.parse(values.startDate)
  const end = Date.parse(values.endDate)
  const schedule = Number.isFinite(start) && Number.isFinite(end) && end >= start
    ? dateFormat.formatRange(start, end)
    : ''
  const venue = values.location.trim() || (values.format ? formatLabels[values.format] : '')
  const capacity = values.capacity ? Number(values.capacity).toLocaleString('en-GB') : ''
  const emailLink = `mailto:?subject=${encodeURIComponent(eventTitle)}&body=${encodeURIComponent(url)}`

  useEffect(() => {
    heading.current?.focus()
  }, [])

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setFeedback('Link copied.')
    } catch {
      linkInput.current?.focus()
      linkInput.current?.select()
      setFeedback('Link selected. Copy it from the field.')
    }
  }

  async function shareLink() {
    if (!navigator.share) {
      await copyLink()
      return
    }
    try {
      await navigator.share({ title: eventTitle, url })
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) await copyLink()
    }
  }

  return (
    <div className={styles.workspace} data-organizer-workspace="">
      <main className={`${styles.page} ${styles.confirmationPage}`}>
        <section className={styles.confirmationCard} aria-labelledby="publication-heading">
          <header className={styles.confirmationHeader}>
            <span className={styles.confirmationMark}><EventIcon name="check" /></span>
            <h1 id="publication-heading" ref={heading} tabIndex={-1}>
              {eventId ? 'Event published!' : 'Event submitted'}
            </h1>
            <p className={styles.confirmationMessage}>
              {eventId ? 'Your event is live on Campus Events and ready for students to discover.' : message}
            </p>
          </header>

          <div className={styles.publishedEvent}>
            <div className={styles.publishedCover}>
              <ReferenceCover value={values.imageUrl} alt="" />
            </div>
            <div className={styles.publishedDetails}>
              <div className={styles.publishedTitle}>
                <h2>{eventTitle}</h2>
                {eventId && <span className={styles.publishedBadge}>Live</span>}
              </div>
              {schedule && <p><EventIcon name="calendar_month" />{schedule}</p>}
              {venue && <p><EventIcon name={values.format === 'ONLINE' ? 'videocam' : 'location_on'} />{venue}</p>}
            </div>
            {capacity && (
              <p className={styles.publishedCapacity}>
                <EventIcon name="group" /> Capacity <strong>{capacity} attendees</strong>
              </p>
            )}
          </div>

          {eventId && (
            <div className={styles.publicationShare}>
              <label htmlFor="published-event-link"><EventIcon name="link" /> Share event link</label>
              <div className={styles.publicationLink}>
                <input id="published-event-link" ref={linkInput} value={url} readOnly />
                <button type="button" onClick={() => { void copyLink() }}>
                  <EventIcon name="content_copy" /> Copy link
                </button>
              </div>
              <div className={styles.publicationShareActions}>
                <span role="status">{feedback}</span>
                <button type="button" aria-expanded={showQr} onClick={() => setShowQr(!showQr)}>
                  <EventIcon name="qr_code_2" /> QR code
                </button>
                <a href={emailLink} aria-label="Share by email"><EventIcon name="mail" /></a>
                <button type="button" aria-label="Share event" onClick={() => { void shareLink() }}>
                  <EventIcon name="share" />
                </button>
              </div>
              {showQr && (
                <div className={styles.publicationQr}>
                  <Suspense fallback={<span role="status">Generating QR code…</span>}>
                    <QRCode value={url} marginSize={4} size={156} title="Public event link QR code" />
                  </Suspense>
                </div>
              )}
            </div>
          )}

          <div className={styles.confirmationActions}>
            {eventId && (
              <Link className={styles.confirmationPrimary} to={eventPath}>
                View live event <EventIcon name="arrow_forward" />
              </Link>
            )}
            <Link className={styles.confirmationSecondary} to={eventId ? publishedEvents : '/organizer/events'}>
              <EventIcon name="calendar_month" /> {eventId ? 'My published events' : 'My events'}
            </Link>
          </div>
        </section>
      </main>
    </div>
  )
}

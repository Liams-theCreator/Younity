import { useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { EventIcon } from './EventUi'
import { formatLabels, type CategoryOption, type EventValues } from './model'
import { safeImageUrl } from './validation'
import styles from './reference-event.module.css'

function Cover({ url, alt }: { url: string | null; alt: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <img
      src={url && !failed ? url : '/images/campus-gathering.webp'}
      alt={url && !failed ? alt : 'Example event cover'}
      onError={() => setFailed(true)}
      referrerPolicy="no-referrer"
    />
  )
}
export function ReferenceCover({ value, alt }: { value: string; alt: string }) {
  const url = safeImageUrl(value)
  return <Cover key={url} url={url} alt={alt} />
}
export default function ReferencePreview({
  values,
  categories,
  showBannerLink,
}: {
  values: EventValues
  categories: CategoryOption[]
  showBannerLink: boolean
}) {
  const { user } = useAuth()
  const date = values.startDate ? new Date(values.startDate) : null
  const end = values.endDate ? new Date(values.endDate) : null
  const valid = date && Number.isFinite(date.getTime())
  const formatDate = (value: Date) => value.toLocaleDateString('en-GB', {
    weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  })
  const endOnDifferentDay = end && Number.isFinite(end.getTime()) &&
    values.startDate.slice(0, 10) !== values.endDate.slice(0, 10)
  const category = categories.find((option) => option.id === values.categoryIds[0])?.label
  return (
    <aside id="event-preview" className={styles.preview} aria-label="Event preview" tabIndex={-1}>
      <div className={styles.previewTop}>
        <span>
          <i aria-hidden="true" />
          Live preview
        </span>
        <span className={styles.previewView}>Attendee view</span>
      </div>
      <div className={styles.previewMedia}>
        <ReferenceCover value={values.imageUrl} alt="Event banner preview" />
        {category && <span className={styles.previewCategory}>{category}</span>}
        <span className={styles.previewMode}>
          {values.registrationMode === 'EXTERNAL'
            ? 'External registration'
            : values.registrationMode === 'AUTOMATIC'
              ? 'Younity RSVP'
              : 'Event preview'}
        </span>
      </div>
      <div className={styles.previewBody}>
        <p className={styles.previewDate}>
          <EventIcon name="event" />
          {valid ? (
            <span>
              {formatDate(date)}
              {endOnDifferentDay && ` – ${formatDate(end)}`}
            </span>
          ) : (
            'Choose an event schedule'
          )}
        </p>
        <h2>{values.title.trim() || 'Your event title'}</h2>
        {user?.email && (
          <p className={styles.previewOrganizer}>
            <EventIcon name="verified" />
            {user.email}
          </p>
        )}
        {values.description.trim() && <p className={styles.previewDescription}>{values.description.trim()}</p>}
        <div className={styles.previewPills}>
          <span>
            <EventIcon name="pin_drop" />
            {values.format ? formatLabels[values.format] : 'Choose a format'}
            {values.format !== 'ONLINE' && values.location ? ` · ${values.location}` : ''}
            {values.format !== 'ONLINE' && values.room ? ` · ${values.room}` : ''}
          </span>
          {values.format !== 'ONLINE' && values.campus && <span>{values.campus}</span>}
        </div>
        <div className={styles.capacityPreview}>
          <div>
            <span>
              <EventIcon name="confirmation_number" />
              Event capacity
            </span>
            <strong>{values.capacity || 'Not set'}</strong>
          </div>
        </div>
        <button type="button" className={styles.primary} disabled>
          {values.registrationMode === 'EXTERNAL' ? 'Register for event' : 'RSVP to Event'}
          <EventIcon name="arrow_forward" />
        </button>
      </div>
      {!values.imageUrl && (
        <div className={styles.previewFooter}>
          Example image.{showBannerLink && <> <a href="#event-banner-heading">Add a banner</a></>}
        </div>
      )}
    </aside>
  )
}

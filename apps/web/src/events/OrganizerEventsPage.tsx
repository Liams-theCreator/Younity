import { defaultEventArtwork } from './eventArtwork'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { EventUiError, formatLabels, type DraftSummary, type EventServices, type ListedEventView } from './model'
import { safeImageUrl } from './validation'
import { useEventResource } from './useEventResource'
import { EventIcon } from './EventUi'
import EventSuccessCard from './EventSuccessCard'
import styles from './events.module.css'
import headerStyles from './reference-event.module.css'

const OrganizerEventDialog = lazy(() => import('./OrganizerEventDialog'))

const viewLabels = { published: 'Published', drafts: 'Drafts', past: 'Past' } as const
type EventView = ListedEventView | 'drafts'
const views: EventView[] = ['published', 'drafts', 'past']

function dateValue(value: string | null) {
  const timestamp = value ? Date.parse(value) : NaN
  return Number.isFinite(timestamp) ? timestamp : null
}

function updateLabel(timestamp: number, now: number) {
  const seconds = Math.floor((now - timestamp) / 1000)
  if (seconds < 0)
    return new Date(timestamp).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
  if (seconds < 60) return 'just now'
  const relative = new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' })
  if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), 'minute')
  if (seconds < 86400) return relative.format(-Math.floor(seconds / 3600), 'hour')
  return relative.format(-Math.floor(seconds / 86400), 'day')
}

function DraftsLoading() {
  return (
    <div role="status">
      <span className={styles.srOnly}>Loading…</span>
      <div className={styles.draftSkeletons} aria-hidden="true">
        {[0, 1, 2].map((row) => (
          <div className={styles.draftSkeleton} key={row}>
            <div className={styles.skeletonArtwork} />
            <div className={styles.skeletonText}>
              <span />
              <span />
              <span />
            </div>
            <div className={styles.skeletonAction} />
          </div>
        ))}
      </div>
    </div>
  )
}

function DraftsError({ error, retry, isDraft }: { error: EventUiError; retry: () => void; isDraft: boolean }) {
  const items = isDraft ? 'drafts' : 'events'
  const restricted = error.kind === 'forbidden'
  const missing = error.kind === 'not-found'
  return (
    <div className={`${styles.card} ${styles.draftError}`}>
      <div className={styles.draftErrorMessage} data-restricted={restricted}>
        <EventIcon name={restricted ? 'lock' : 'cloud_off'} />
        <div>
          <h3>
            {restricted
              ? 'Access restricted'
              : missing
                ? isDraft ? 'Drafts unavailable' : 'Events unavailable'
                : `Unable to load ${items}`}
          </h3>
          <p role="alert">{error.message}</p>
        </div>
      </div>
      {!restricted && !missing && (
        <div className={styles.draftErrorActions}>
          <p>Your {items} could not be loaded.</p>
          <button type="button" onClick={retry}>
            <EventIcon name="refresh" />
            Retry connection
          </button>
        </div>
      )}
    </div>
  )
}

function DraftArtwork({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false)
  return url && !failed ? (
    <img
      src={url}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  ) : (
    <div className={styles.draftPlaceholder}>
      <EventIcon name="image" />
      <span>{failed ? 'Artwork unavailable' : 'No artwork'}</span>
    </div>
  )
}

type EventAction = 'delete' | 'scan'

function EventCard({ draft, view, service, open }: {
  draft: DraftSummary
  view: EventView
  service: EventServices
  open: (action: EventAction, event: DraftSummary) => void
}) {
  const isDraft = view === 'drafts'
  const [loadedAt] = useState(() => Date.now())
  const name = draft.title.trim() || 'Untitled event'
  const href = `/organizer/events/${encodeURIComponent(draft.id)}/edit`
  const image = safeImageUrl(draft.imageUrl ?? '') ?? (isDraft ? null : defaultEventArtwork)
  const start = dateValue(draft.startDate)
  const updated = dateValue(draft.updatedAt)
  const canEditPublished = view === 'published' && service.loadEditableEvent &&
    (draft.status === undefined || draft.status === 'PUBLISHED') && start !== null && start > loadedAt
  return (
    <li className={styles.draftCard}>
      <div className={styles.draftArtwork}>
        <DraftArtwork key={image} url={image} />
      </div>
      <div className={styles.draftContent}>
        <div className={styles.draftMeta}>
          <span className={styles.draftBadge}>
            <EventIcon name={isDraft ? 'edit_note' : 'event'} />
            {isDraft ? 'Draft' : viewLabels[view]}
          </span>
          <span>
            {updated !== null ? (
              <>
                Updated{' '}
                <time
                  dateTime={draft.updatedAt}
                  title={new Date(updated).toLocaleString('en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                >
                  {updateLabel(updated, loadedAt)}
                </time>
              </>
            ) : (
              'Update time unavailable'
            )}
          </span>
        </div>
        <h3>
          {isDraft ? <Link to={href}>{name}</Link> : name}
        </h3>
        <div className={styles.draftDetails}>
          <span data-unset={start === null}>
            <EventIcon name={start === null ? 'schedule' : 'calendar_month'} />
            {start !== null ? (
              <>
                {isDraft && 'Tentative: '}
                <time dateTime={draft.startDate!}>
                  {new Date(start).toLocaleString('en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </time>
              </>
            ) : (
              'Date and time not set'
            )}
          </span>
          <span data-unset={!draft.format}>
            <EventIcon name={draft.format === 'ONLINE' ? 'videocam' : 'location_on'} />
            {draft.format ? formatLabels[draft.format] : 'Format not set'}
            {draft.format !== 'ONLINE' && draft.location?.trim()
              ? ` · ${draft.location.trim()}`
              : ''}
          </span>
        </div>
      </div>
      <div className={styles.eventActions}>
        {(isDraft || canEditPublished) && (
          <Link className={`${styles.primaryLink} ${styles.continueLink}`} to={href}
            aria-label={`${isDraft ? 'Continue editing' : 'Edit'} ${name}`}>
            {isDraft ? 'Continue editing' : 'Edit event'}
            <EventIcon name="arrow_forward" />
          </Link>
        )}
        {service.deleteEvent && isDraft && (
          <button type="button" aria-label={`Delete event: ${name}`} onClick={() => open('delete', draft)}>
            Delete event
          </button>
        )}
        {service.checkIn && view === 'published' && draft.format !== 'ONLINE' && (
          <button type="button" aria-label={`Scan tickets for ${name}`} onClick={() => open('scan', draft)}>
            Scan tickets
          </button>
        )}
      </div>
    </li>
  )
}

export default function OrganizerEventsPage({ service }: { service: EventServices }) {
  const { requestProtected } = useAuth()
  const title = useRef<HTMLHeadingElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const { state } = useLocation()
  const [params, setParams] = useSearchParams()
  const selectedView = params.get('view')
  const view: EventView = selectedView === 'published' || selectedView === 'past' ? selectedView : 'drafts'
  const isDraft = view === 'drafts'
  const item = isDraft ? 'draft' : 'event'
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('modified')
  const [selected, setSelected] = useState<{ action: EventAction; event: DraftSummary } | null>(null)
  const [deletedTitle, setDeletedTitle] = useState<string | null>(null)
  const load = useCallback(
    async (signal: AbortSignal) => {
      if (view !== 'drafts') {
        if (!service.listedEvents) throw new EventUiError('unavailable')
        return service.listedEvents(view, { request: requestProtected, signal })
      }
      if (!service.drafts) throw new EventUiError('unavailable')
      return service.drafts({ request: requestProtected, signal })
    },
    [service, requestProtected, view],
  )
  const resource = useEventResource(load)
  useEffect(() => {
    title.current?.focus()
  }, [])
  const term = query.trim().toLocaleLowerCase()
  const drafts = (resource.data ?? [])
    .filter((draft) =>
      [
        draft.title.trim() || 'Untitled event',
        draft.format ? formatLabels[draft.format] : '',
        draft.format !== 'ONLINE' ? draft.location : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase()
        .includes(term),
    )
    .sort((a, b) => {
      if (sort === 'title')
        return (a.title.trim() || 'Untitled event').localeCompare(
          b.title.trim() || 'Untitled event',
          'en',
          { sensitivity: 'base' },
        )
      const left = dateValue(sort === 'date' ? a.startDate : a.updatedAt)
      const right = dateValue(sort === 'date' ? b.startDate : b.updatedAt)
      if (left === null) return right === null ? 0 : 1
      if (right === null) return -1
      return sort === 'date' ? left - right : right - left
    })
  function clearSearch() {
    setQuery('')
    search.current?.focus()
  }
  return (
    <div className={styles.workspace} data-organizer-workspace="">
    <main className={`${styles.page} ${styles.draftsPage}`} data-organizer-page="">
      <header className={headerStyles.pageHeader}>
        <div>
          <h1 ref={title} tabIndex={-1}>My Events</h1>
          <p className={headerStyles.introduction}>Manage your published events, drafts, and past events.</p>
        </div>
        <Link className={headerStyles.headerLink} to="/organizer/events/new">
          <EventIcon name="add" /> Create event
        </Link>
      </header>
      {deletedTitle && (
        <EventSuccessCard
          title="Draft deleted"
          message={`“${deletedTitle}” was removed from My Events.`}
          dismissLabel="Dismiss deletion confirmation"
          onDismiss={() => {
            setDeletedTitle(null)
            title.current?.focus()
          }}
        />
      )}
      {isDraft && state?.draftSaved === true && <p className={styles.notice} role="status">Draft saved.</p>}
      <section aria-labelledby="saved-drafts" aria-busy={resource.loading}>
        <h2 id="saved-drafts" className={styles.srOnly}>
          {isDraft ? 'Saved drafts' : `${viewLabels[view]} events`}
        </h2>
        <div className={styles.draftsToolbar}>
          <div
            className={`${styles.tabs} ${styles.eventViews}`}
            role="group"
            aria-label="Event views"
          >
            {views.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                onClick={() => {
                  if (view === option) return
                  setSelected(null)
                  setParams((current) => {
                    const next = new URLSearchParams(current)
                    if (option === 'drafts') next.delete('view')
                    else next.set('view', option)
                    return next
                  })
                  setQuery('')
                }}
              >
                {viewLabels[option]}{' '}
                {view === option && resource.data && (
                  <span className={styles.draftCount}>{resource.data.length}</span>
                )}
              </button>
            ))}
          </div>
          <div className={styles.draftFilters}>
            <label className={styles.searchField}>
              <span className={styles.srOnly}>{isDraft ? 'Search saved drafts' : 'Search events'}</span>
              <EventIcon name="search" />
              <input
                ref={search}
                type="search"
                placeholder={isDraft ? 'Search saved drafts…' : 'Search events…'}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                disabled={!resource.data?.length}
                aria-controls="draft-results"
              />
            </label>
            <label className={styles.draftSort}>
              <span className={styles.srOnly}>{`Sort ${item}s`}</span>
              <EventIcon name="sort" />
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value)}
                disabled={!resource.data?.length}
                aria-controls="draft-results"
              >
                <option value="modified">Last modified</option>
                <option value="date">Event date</option>
                <option value="title">Title</option>
              </select>
            </label>
            <button
              type="button"
              aria-label={`Refresh ${item}s`}
              onClick={resource.reload}
              disabled={resource.loading}
              className={styles.refreshDrafts}
            >
              <EventIcon name="refresh" />
            </button>
          </div>
        </div>
        <div id="draft-results" className={styles.eventResults}>
          {resource.loading && <DraftsLoading />}
          {resource.error && <DraftsError error={resource.error} retry={resource.reload} isDraft={isDraft} />}
          {resource.data?.length === 0 && (
            <div className={`${styles.card} ${styles.draftEmpty}`}>
              <div className={styles.emptyIcon}>
                <EventIcon name="calendar_add_on" />
              </div>
              <h3>{isDraft ? 'No drafts in progress' : `No ${view} events`}</h3>
              {isDraft && <p>Your saved event drafts will appear here, ready for you to continue editing.</p>}
              {isDraft && <Link className={styles.primaryLink} to="/organizer/events/new">
                <EventIcon name="add" />
                Create your first event
              </Link>}
            </div>
          )}
          {resource.data && resource.data.length > 0 && (
            <>
              <p className={styles.srOnly} role="status">
                {drafts.length} {item}{drafts.length === 1 ? '' : 's'}
                {term ? ' matching your search' : ' available'}.
              </p>
              {drafts.length ? (
                <ul className={styles.draftList}>
                  {drafts.map((draft) => (
                    <EventCard key={draft.id} draft={draft} view={view} service={service}
                      open={(action, event) => setSelected({ action, event })} />
                  ))}
                </ul>
              ) : (
                <div className={`${styles.card} ${styles.draftEmpty}`}>
                  <div className={styles.emptyIcon}>
                    <EventIcon name="search_off" />
                  </div>
                  <h3>No matching {item}s</h3>
                  <p>Try another title, format or location.</p>
                  <button type="button" onClick={clearSearch}>
                    Clear search
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
      {selected && (selected.action === 'scan' ? view === 'published' : isDraft) && (
        <Suspense fallback={<p role="status">Loading event controls…</p>}>
          <OrganizerEventDialog
            event={selected.event}
            action={selected.action}
            service={service}
            onClose={() => setSelected(null)}
            onDeleted={() => {
              setSelected(null)
              setDeletedTitle(selected.event.title.trim() || 'Untitled event')
              title.current?.focus()
              resource.reload()
            }}
          />
        </Suspense>
      )}
    </main>
    </div>
  )
}

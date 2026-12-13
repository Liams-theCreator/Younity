import { useCallback } from 'react'
import { Link, useParams } from 'react-router'
import ReferenceIcon from '../components/ReferenceIcon'
import EventCard from './EventCard'
import { getOrganizationHistory } from './discovery.service'
import { useResource } from './useResource'
import styles from './EventDetailPage.module.css'
import discoveryStyles from './discovery.module.css'

export default function OrganizationHistoryPage() {
  const { organizationId = '' } = useParams()
  const load = useCallback((signal: AbortSignal) => getOrganizationHistory(organizationId, signal), [organizationId])
  const result = useResource(organizationId, load)

  return (
    <main className={styles.page}>
      <Link to="/events" className={styles.back}><ReferenceIcon name="arrow_back" /> Back to events</Link>
      {result.state === 'loading' && <p className={styles.state} role="status">Loading organization…</p>}
      {result.state === 'error' && (
        <section className={styles.state} role="alert">
          <h1>{result.error.kind === 'not-found' ? 'Organization unavailable' : 'Could not load organization'}</h1>
          {result.error.kind !== 'not-found' && <button className={styles.secondary} type="button" onClick={result.retry}>Retry organization</button>}
        </section>
      )}
      {result.state === 'ready' && (
        <div className={styles.details}>
          <header className={styles.information}>
            <h1>{result.data.organization.name}</h1>
          </header>
          <section className={styles.information} aria-labelledby="past-events">
            <h2 id="past-events">Past events</h2>
            {result.data.pastEvents.length ? (
              <div className={discoveryStyles.eventGrid}>
                {result.data.pastEvents.map(event => <EventCard key={event.id} event={event} />)}
              </div>
            ) : <p>No past public events yet.</p>}
          </section>
        </div>
      )}
    </main>
  )
}

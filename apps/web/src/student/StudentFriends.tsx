import { useEffect, useRef, useState } from 'react'
import ReferenceIcon from '../components/ReferenceIcon'
import { useAuth } from '../auth/useAuth'
import { useStudentPresence } from './presenceContext'
import { socialRequest, type StudentConnection, type StudentPerson } from './social'
import StudentAvatar from './StudentAvatar'
import styles from './studentSocial.module.css'

const groups = [
  { state: 'friend', title: 'Friends', empty: 'No friends yet.' },
  { state: 'incoming', title: 'Incoming requests', empty: 'No incoming requests.' },
  { state: 'outgoing', title: 'Sent requests', empty: 'No sent requests.' },
] as const

export default function StudentFriends() {
  const { requestProtected } = useAuth()
  const presence = useStudentPresence()
  const revision = presence?.revision
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<StudentPerson[] | null>(null)
  const [connections, setConnections] = useState<StudentConnection[] | null>(null)
  const [listError, setListError] = useState('')
  const [searchError, setSearchError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [searching, setSearching] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const searchRequest = useRef<AbortController | null>(null)
  const mutation = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void socialRequest<StudentConnection[]>(requestProtected, '/friends', { signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted) setConnections(rows) })
      .catch(() => { if (!controller.signal.aborted) setListError('Could not load friends and requests.') })
    return () => controller.abort()
  }, [requestProtected, reload, revision])

  useEffect(() => () => {
    searchRequest.current?.abort()
    mutation.current?.abort()
  }, [])

  function reloadConnections() {
    setListError('')
    setReload(value => value + 1)
  }

  async function search() {
    const term = query.trim()
    if (term.length < 2 || searchRequest.current) return
    const controller = new AbortController()
    searchRequest.current = controller
    setSearchError('')
    setSearching(true)
    try {
      const rows = await socialRequest<StudentPerson[]>(requestProtected,
        `/search?${new URLSearchParams({ q: term })}`, { signal: controller.signal })
      if (!controller.signal.aborted) setResults(rows)
    } catch {
      if (!controller.signal.aborted) setSearchError('Could not search for students. Try again.')
    } finally {
      if (searchRequest.current === controller) searchRequest.current = null
      if (!controller.signal.aborted) setSearching(false)
    }
  }

  async function act(person: StudentPerson, requestId?: string) {
    if (mutation.current) return
    const controller = new AbortController()
    mutation.current = controller
    setPending(person.id)
    setNotice('')
    setError('')
    try {
      await socialRequest(requestProtected, requestId
        ? `/requests/${encodeURIComponent(requestId)}/accept`
        : `/requests/${encodeURIComponent(person.id)}`, { method: 'POST', signal: controller.signal })
      const rows = await socialRequest<StudentConnection[]>(requestProtected, '/friends', { signal: controller.signal })
      if (!controller.signal.aborted) {
        setConnections(rows)
        setNotice(requestId ? `You and ${person.name} are now friends.` : `Friend request sent to ${person.name}.`)
      }
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : 'Could not complete the friend request.')
        reloadConnections()
      }
    } finally {
      if (mutation.current === controller) mutation.current = null
      if (!controller.signal.aborted) setPending(null)
    }
  }

  const byPerson = new Map(connections?.map(connection => [connection.person.id, connection.state]))
  return (
    <section className={styles.social} aria-labelledby="friends-heading">
      <div className={styles.socialHeader}>
        <h2 id="friends-heading">Friends and requests</h2>
        <button type="button" onClick={reloadConnections} disabled={pending !== null}><ReferenceIcon name="refresh" /> Refresh</button>
      </div>
      <form className={styles.search} onSubmit={event => {
        event.preventDefault()
        void search()
      }}>
        <label>Find a student by name
          <input type="search" placeholder="e.g. Amina" maxLength={100} value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        <button type="submit" disabled={searching || query.trim().length < 2}><ReferenceIcon name="search" /> Search</button>
      </form>
      {searching && <p role="status">Searching for students…</p>}
      {searchError && <p role="alert">{searchError}</p>}
      {!searching && results && (
        <section className={styles.results} aria-label="Student search results">
          {results.length === 0 ? <p>No matching students.</p> : (
            <ul className={styles.people}>
              {results.map(student => {
                const existing = byPerson.get(student.id)
                return (
                  <li key={student.id}>
                    <span>{student.name}</span>
                    {existing ? <span className={styles.secondary}>
                      {existing === 'friend' ? 'Friends' : existing === 'incoming' ? 'Incoming request' : 'Request sent'}
                    </span> : (
                      <button type="button" disabled={pending !== null || !connections}
                        aria-label={`Send friend request to ${student.name}`} onClick={() => void act(student)}>
                        {pending === student.id ? 'Sending…' : 'Send request'}
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {!connections && !listError && <p role="status">Loading friends and requests…</p>}
      {listError && <div><p role="alert">{listError}</p><button type="button" onClick={reloadConnections}>Retry friends</button></div>}
      {connections && (
        <div className={styles.groups}>
          {groups.map(group => {
            const rows = connections.filter(connection => connection.state === group.state)
            return (
              <section className={styles.group} key={group.state} aria-label={group.title}>
                <h3>{group.title}</h3>
                {rows.length === 0 ? <p className={styles.secondary}>{group.empty}</p> : (
                  <ul className={styles.people}>
                    {rows.map(({ requestId, person }) => {
                      const online = presence?.entries.get(person.id)
                      return (
                        <li key={requestId}>
                          <div className={styles.identity}>
                            {group.state === 'friend' && <StudentAvatar url={person.avatarUrl} label={`${person.name} avatar`} />}
                            <span>{person.name}</span>
                          </div>
                          {group.state === 'friend' && (
                            <span className={styles.presence} data-online={online}>
                              {online === undefined ? 'Status unavailable' : online ? 'Online' : 'Offline'}
                            </span>
                          )}
                          {group.state === 'incoming' && (
                            <button type="button" disabled={pending !== null}
                              aria-label={`Accept friend request from ${person.name}`} onClick={() => void act(person, requestId)}>
                              {pending === person.id ? 'Accepting…' : 'Accept'}
                            </button>
                          )}
                          {group.state === 'outgoing' && <span className={styles.secondary}>Pending</span>}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>
            )
          })}
        </div>
      )}
    </section>
  )
}

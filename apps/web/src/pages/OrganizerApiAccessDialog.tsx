import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { EventIcon } from '../events/EventUi'
import dialogStyles from '../events/events.module.css'
import styles from './OrganizerDashboardPage.module.css'

const endpoint = '/api/organizer-api-keys'
type Key = { id: string; createdAt: string; revokedAt: string | null }

export default function OrganizerApiAccessDialog({ onClose }: { onClose: () => void }) {
  const { requestProtected } = useAuth()
  const dialog = useRef<HTMLDialogElement>(null)
  const operation = useRef<AbortController | null>(null)
  const cancelButton = useRef<HTMLButtonElement>(null)
  const revokeButtons = useRef(new Map<string, HTMLButtonElement>())
  const [keys, setKeys] = useState<Key[]>([])
  const [secret, setSecret] = useState('')
  const [selected, setSelected] = useState<Key | null>(null)
  const [busy, setBusy] = useState('Loading keys...')
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const url = new URL('/api/v1/event-drafts', window.location.origin).href

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => {
      operation.current?.abort()
      element?.close()
    }
  }, [])

  useEffect(() => {
    if (selected) cancelButton.current?.focus()
  }, [selected])

  const refresh = useCallback(async (signal: AbortSignal) => {
    const response = await requestProtected(endpoint, { signal, cache: 'no-store' })
    if (!response.ok) throw new Error()
    const { keys } = await response.json() as { keys: Key[] }
    return keys
  }, [requestProtected])

  async function run(action: 'list' | 'issue' | 'revoke', key?: Key) {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = controller
    const { signal } = controller
    setBusy(action === 'list' ? 'Loading keys…' : action === 'issue' ? 'Generating key…' : 'Revoking key…')
    setError('')
    setStatus('')
    try {
      if (action !== 'list') {
        const response = await requestProtected(key ? endpoint + '/' + key.id : endpoint, {
          method: key ? 'DELETE' : 'POST', signal, cache: 'no-store',
        })
        if (!response.ok) throw new Error()
        const issued = key ? null : await response.json() as { secret: string }
        if (signal.aborted) return
        if (issued) setSecret(issued.secret)
        if (key) {
          setSelected(null)
          setKeys(current => current.map(item => item.id === key.id ? { ...item, revokedAt: new Date().toISOString() } : item))
          setSecret('')
          dialog.current?.querySelector<HTMLHeadingElement>('h2')?.focus()
        }
        setStatus(key ? 'Key revoked.' : 'API key generated.')
      }
      try {
        const nextKeys = await refresh(signal)
        if (!signal.aborted) setKeys(nextKeys)
      } catch {
        if (!signal.aborted) setError('Could not load keys. Use Refresh keys to try again.')
      }
    } catch {
      if (!signal.aborted) setError(key ? 'Could not revoke the key.' : 'Could not generate an API key.')
    } finally {
      if (!signal.aborted) {
        operation.current = null
        setBusy('')
      }
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    operation.current = controller
    void refresh(controller.signal)
      .then(nextKeys => {
        if (!controller.signal.aborted) setKeys(nextKeys)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load keys. Use Refresh keys to try again.')
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          operation.current = null
          setBusy('')
        }
      })
    return () => controller.abort()
  }, [refresh])

  function close() {
    operation.current?.abort()
    setSecret('')
    dialog.current?.close()
    onClose()
  }

  function cancelRevoke() {
    const id = selected?.id
    setSelected(null)
    if (id) requestAnimationFrame(() => revokeButtons.current.get(id)?.focus())
  }

  const curl = `curl '${url}' -H 'X-API-Key: <YOUR_API_KEY>'`

  async function copy(value: string, label: string) {
    setError('')
    try {
      await navigator.clipboard.writeText(value)
      setStatus(label + ' copied.')
    } catch {
      setError('Could not copy. Select and copy the text manually.')
    }
  }

  return (
    <dialog ref={dialog} className={`${dialogStyles.eventDialog} ${styles.apiDialog}`}
      aria-labelledby="api-access-title" aria-describedby="api-access-description" onCancel={event => {
        event.preventDefault()
        if (selected && !busy) cancelRevoke()
        else close()
      }}>
      <header className={styles.apiHeader}>
        <div>
          <h2 id="api-access-title" tabIndex={-1}>API access</h2>
          <p id="api-access-description">Let a collaborator or script manage your event drafts. You review and publish them from Younity.</p>
        </div>
        <button type="button" aria-label="Close API access" onClick={close}><EventIcon name="close" /></button>
      </header>

      <section className={styles.apiSection} aria-labelledby="api-connect">
        <h3 id="api-connect">Connect to the API</h3>
        <div className={styles.apiField}>
          <code>{url}</code>
          <button type="button" onClick={() => void copy(url, 'URL')}>Copy URL</button>
        </div>
        <h4>How to use your key</h4>
        <ol>
          <li><a href="/api/docs" target="_blank" rel="noreferrer">Open API docs</a> and choose Authorize.</li>
          <li>Paste your key under <code>draftKey</code>, then try List drafts.</li>
          <li>For a script or Postman, send the key in the <code>X-API-Key</code> header.</li>
        </ol>
        <div className={styles.apiField}>
          <code>{curl}</code>
          <button type="button" onClick={() => void copy(curl, 'Example')}>Copy curl</button>
        </div>
      </section>

      <section className={styles.apiSection} aria-labelledby="api-manage">
        <div className={styles.apiHeading}>
          <h3 id="api-manage">Manage keys</h3>
          <button className={styles.apiPrimary} type="button" disabled={!!busy || !!selected}
            onClick={() => void run('issue')}>Generate API key</button>
        </div>
        {secret && <section className={styles.apiSecret} aria-labelledby="api-new-key">
          <h4 id="api-new-key">Copy your new key</h4>
          <div className={styles.apiField}>
            <code>{secret}</code>
            <button type="button" onClick={() => void copy(secret, 'Key')}>Copy key</button>
          </div>
          <p>Save this key now. It’s shown only once.</p>
        </section>}
        <p className={styles.apiFeedback} role="status">{busy || status}</p>
        {error && <div className={styles.apiHeading}>
          <p role="alert">{error}</p>
          <button type="button" disabled={!!busy || !!selected} onClick={() => void run('list')}>Refresh keys</button>
        </div>}
        {!keys.length && !busy && !error && <p>No API keys yet.</p>}
        <ul className={styles.apiKeys} aria-label="Existing keys">
          {keys.map(key => {
            const created = new Date(key.createdAt).toLocaleString()
            return <li key={key.id}>
              <div className={styles.apiKeyRow}>
                <span>Created <time dateTime={key.createdAt}>{created}</time></span>
                <span className={styles.apiBadge} data-revoked={!!key.revokedAt}>{key.revokedAt ? 'Revoked' : 'Active'}</span>
                {!key.revokedAt && selected?.id !== key.id && <button className={styles.apiDanger} type="button"
                  disabled={!!busy || !!selected} ref={element => {
                    if (element) revokeButtons.current.set(key.id, element)
                    else revokeButtons.current.delete(key.id)
                  }} onClick={() => setSelected(key)}>
                  Revoke access<span className="sr-only"> for key created {created} ({key.id.slice(0, 8)})</span>
                </button>}
              </div>
              {selected?.id === key.id && <div className={styles.apiConfirm}>
                <p>Revoke this key? Any script using it will lose access immediately. Your existing drafts will stay in Younity.</p>
                <div className={styles.apiHeading}>
                  <button ref={cancelButton} type="button" disabled={!!busy} onClick={cancelRevoke}>Cancel</button>
                  <button className={styles.apiDanger} type="button" disabled={!!busy}
                    onClick={() => void run('revoke', key)}>Confirm revoke</button>
                </div>
              </div>}
            </li>
          })}
        </ul>
      </section>
    </dialog>
  )
}

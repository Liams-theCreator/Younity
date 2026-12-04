import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../auth/useAuth'
import { PresenceContext } from './presenceContext'
import { socialPath } from './social'

export default function StudentPresenceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const id = user?.role === 'STUDENT' && user.userStatus === 'ACTIVE' ? user.id : null
  const [snapshot, setSnapshot] = useState<{ id: typeof id; entries: Map<string, boolean>; revision: string } | null>(null)

  useEffect(() => {
    if (id === null || typeof EventSource === 'undefined') return
    const stream = new EventSource(`${socialPath}/presence`)
    let stale: number | undefined
    function clearPresence() {
      window.clearTimeout(stale)
      setSnapshot(null)
    }
    stream.onmessage = ({ data }: MessageEvent<string>) => {
      try {
        const rows: unknown = JSON.parse(data)
        if (!rows || typeof rows !== 'object' || !('friends' in rows) || !Array.isArray(rows.friends) ||
          !('revision' in rows) || typeof rows.revision !== 'string') throw new Error('Invalid presence snapshot')
        const entries = new Map<string, boolean>()
        for (const row of rows.friends as unknown[]) {
          if (!row || typeof row !== 'object' || !('id' in row) || typeof row.id !== 'string' ||
            !('online' in row) || typeof row.online !== 'boolean') throw new Error('Invalid presence entry')
          entries.set(row.id, row.online)
        }
        window.clearTimeout(stale)
        stale = window.setTimeout(clearPresence, 8000)
        setSnapshot({ id, entries, revision: rows.revision })
      } catch {
        clearPresence()
      }
    }
    stream.onerror = clearPresence
    return () => {
      stream.close()
      clearPresence()
    }
  }, [id])

  return <PresenceContext.Provider value={snapshot?.id === id ? snapshot : null}>{children}</PresenceContext.Provider>
}

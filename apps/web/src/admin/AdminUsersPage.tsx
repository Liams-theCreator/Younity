import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { adminUserRoleLabels, adminUsers, adminUserStatusLabels, type AdminAccount } from './adminUsers'
import { useReviewResource } from './useReviewResource'
import styles from './review.module.css'
import userStyles from './adminUsers.module.css'

function UsersList() {
  const { requestProtected } = useAuth()
  const { state } = useLocation()
  const [params, setParams] = useSearchParams()
  const query = (params.get('q') ?? '').slice(0, 120)
  const rawPage = Number(params.get('page'))
  const page = Number.isInteger(rawPage) && rawPage >= 1 && rawPage <= 10000 ? rawPage : 1
  const title = useRef<HTMLHeadingElement>(null)
  const load = useCallback((signal: AbortSignal) => adminUsers.list(query, page, { request: requestProtected, signal }), [query, page, requestProtected])
  const { resource, reload } = useReviewResource(load)

  useEffect(() => { title.current?.focus() }, [])

  function showPage(next: number) {
    setParams({ q: query, page: String(next) })
    title.current?.focus()
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1 ref={title} tabIndex={-1}>Users</h1>
      </header>
      {state?.accountDeleted === true && <p className={styles.notice} role="status">Account deleted.</p>}
      <section className={styles.queue} aria-label="Accounts">
        <form className={styles.toolbar} onSubmit={event => {
          event.preventDefault()
          const value = new FormData(event.currentTarget).get('q')
          setParams({ q: typeof value === 'string' ? value.trim() : '' })
        }}>
          <label className={userStyles.search}>
            Search by name or email
            <input key={query} name="q" type="search" maxLength={120} defaultValue={query} />
          </label>
          <button type="submit">Search</button>
        </form>
        {resource.status === 'loading' && <p className={userStyles.state} role="status">Loading accounts…</p>}
        {resource.status === 'error' && (
          <div className={userStyles.state}>
            <p role="alert">{resource.error.message}</p>
            <button type="button" onClick={reload}>Retry</button>
          </div>
        )}
        {resource.status === 'ready' && (
          <>
            {resource.data.items.length === 0 ? <p className={userStyles.state} role="status">No accounts found.</p> : (
              <div className={styles.tableScroll} role="region" aria-label="Account results" tabIndex={0}>
                <table className={styles.table}>
                  <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Status</th></tr></thead>
                  <tbody>{resource.data.items.map(account => (
                    <tr key={account.id}>
                      <td><Link to={`/admin/users/${account.id}`}>{account.firstName} {account.lastName}</Link></td>
                      <td>{account.email}</td>
                      <td>{adminUserRoleLabels[account.role]}</td>
                      <td>{adminUserStatusLabels[account.status]}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            <nav className={userStyles.pagination} aria-label="Account pages">
              <button type="button" onClick={() => showPage(page - 1)} disabled={page === 1}>Previous</button>
              <span>Page {page}</span>
              <button type="button" onClick={() => showPage(page + 1)} disabled={!resource.data.hasNextPage}>Next</button>
            </nav>
          </>
        )}
      </section>
    </main>
  )
}

function AccountForm({ initial }: { initial: AdminAccount }) {
  const { requestProtected } = useAuth()
  const navigate = useNavigate()
  const [account, setAccount] = useState(initial)
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const operation = useRef<AbortController | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const name = `${account.firstName} ${account.lastName}`
  const nextRole = account.role === 'STUDENT' ? 'ORGANIZER' : 'STUDENT'

  useEffect(() => {
    title.current?.focus()
    return () => operation.current?.abort()
  }, [])

  async function perform(action: 'edit' | 'role' | 'delete', names?: Pick<AdminAccount, 'firstName' | 'lastName'>) {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = controller
    const context = { request: requestProtected, signal: controller.signal }
    setPending(true)
    setFeedback(null)
    setDeleteError('')
    try {
      if (action === 'delete') {
        await adminUsers.remove(account.id, context)
        if (!controller.signal.aborted) {
          dialog.current?.close()
          void navigate('/admin/users', { replace: true, state: { accountDeleted: true } })
        }
        return
      }
      const saved = action === 'role'
        ? await adminUsers.changeRole(account.id, nextRole, context)
        : await adminUsers.edit(account.id, names!, context)
      if (!controller.signal.aborted) {
        setAccount(saved)
        setFeedback({ error: false, text: action === 'role' ? 'Role changed.' : 'Account updated.' })
      }
    } catch (error) {
      if (controller.signal.aborted) return
      const text = error instanceof Error ? error.message : 'The account request could not be completed.'
      if (action === 'delete') setDeleteError(text)
      else setFeedback({ error: true, text })
    } finally {
      operation.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  return (
    <>
      <header className={styles.header}><h1 ref={title} tabIndex={-1}>{name}</h1></header>
      {feedback && <p className={styles.notice} data-error={feedback.error} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
      <div className={userStyles.sections}>
        <section className={styles.panel} aria-labelledby="account-details">
          <h2 id="account-details">Account details</h2>
          <dl className={userStyles.details}>
            <div><dt>Email</dt><dd>{account.email}</dd></div>
            <div><dt>Email verification</dt><dd>{account.emailVerifiedAt ? 'Verified' : 'Unverified'}</dd></div>
            <div><dt>Role</dt><dd>{adminUserRoleLabels[account.role]}</dd></div>
            <div><dt>Status</dt><dd>{adminUserStatusLabels[account.status]}</dd></div>
          </dl>
          <form key={JSON.stringify([account.firstName, account.lastName])} className={userStyles.names} onSubmit={event => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            void perform('edit', { firstName: String(data.get('firstName')), lastName: String(data.get('lastName')) })
          }}>
            <label>First name<input name="firstName" defaultValue={account.firstName} required maxLength={100} disabled={pending} /></label>
            <label>Last name<input name="lastName" defaultValue={account.lastName} required maxLength={100} disabled={pending} /></label>
            <button type="submit" disabled={pending}>Save names</button>
          </form>
        </section>
        {account.role !== 'ADMIN' && (
          <>
            <section className={styles.panel} aria-labelledby="account-role">
              <h2 id="account-role">Role management</h2>
              {account.emailVerifiedAt && account.status !== 'SUSPENDED' ? (
                <>
                  <p>{nextRole === 'ORGANIZER'
                    ? 'New organizers complete an application before they can manage events.'
                    : 'The account loses access to organizer tools. Existing organizations and event history are retained.'}</p>
                  <button type="button" onClick={() => void perform('role')} disabled={pending}>
                    Change role to {adminUserRoleLabels[nextRole]}
                  </button>
                </>
              ) : <p>Role changes require a verified account that is not suspended.</p>}
            </section>
            <section className={styles.panel} aria-labelledby="account-deletion">
              <h2 id="account-deletion">Delete account</h2>
              <p>Accounts with linked organizations, events, bookings, notifications, or audit records are kept.</p>
              <button className={userStyles.danger} type="button" disabled={pending} onClick={() => {
                setDeleteError('')
                dialog.current?.showModal()
              }}>Delete account</button>
            </section>
          </>
        )}
      </div>
      <dialog ref={dialog} className={userStyles.dialog} aria-labelledby="confirm-delete" onCancel={event => {
        if (pending) event.preventDefault()
      }}>
        <h2 id="confirm-delete">Delete {name}?</h2>
        <p>Deletion is permanent. It removes the account, sign-in access, and personal setup records.</p>
        {deleteError && <p role="alert">{deleteError}</p>}
        <div className={userStyles.dialogActions}>
          <button type="button" onClick={() => dialog.current?.close()} disabled={pending}>Keep account</button>
          <button className={userStyles.danger} type="button" onClick={() => void perform('delete')} disabled={pending}>
            {pending ? 'Deleting…' : 'Confirm deletion'}
          </button>
        </div>
      </dialog>
    </>
  )
}

function AccountDetails({ id }: { id: string }) {
  const { requestProtected } = useAuth()
  const load = useCallback((signal: AbortSignal) => adminUsers.get(id, { request: requestProtected, signal }), [id, requestProtected])
  const { resource, reload } = useReviewResource(load)

  return (
    <main className={styles.page}>
      <p><Link to="/admin/users">Back to Users</Link></p>
      {resource.status === 'loading' && <p role="status">Loading account…</p>}
      {resource.status === 'error' && <div><p role="alert">{resource.error.message}</p><button type="button" onClick={reload}>Retry</button></div>}
      {resource.status === 'ready' && <AccountForm key={resource.data.id} initial={resource.data} />}
    </main>
  )
}

export default function AdminUsersPage() {
  const { userId } = useParams()
  return userId ? <AccountDetails key={userId} id={userId} /> : <UsersList />
}

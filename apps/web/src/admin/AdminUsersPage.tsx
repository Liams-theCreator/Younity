import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../auth/useAuth'
import { adminUserRoleLabels, adminUsers, adminUserStatusLabels, type AdminAccount } from './adminUsers'
import AdminIcon from './AdminIcon'
import { useReviewResource } from './useReviewResource'
import styles from './review.module.css'
import userStyles from './adminUsers.module.css'

function UsersList() {
  const { requestProtected } = useAuth()
  const { state, search } = useLocation()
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
        <div>
          <h1 ref={title} tabIndex={-1}>Users</h1>
          <p>Find accounts, update names, and manage access.</p>
        </div>
      </header>
      {state?.accountDeleted === true && <p className={styles.notice} role="status">Account deleted.</p>}
      <section className={styles.queue} aria-label="Accounts">
        <form className={styles.toolbar} onSubmit={event => {
          event.preventDefault()
          const value = new FormData(event.currentTarget).get('q')
          setParams({ q: typeof value === 'string' ? value.trim() : '' })
        }}>
          <div className={userStyles.search}>
            <label htmlFor="admin-user-search">Search by name or email</label>
            <div className={userStyles.searchControls}>
              <input key={query} id="admin-user-search" name="q" type="search" maxLength={120} defaultValue={query} />
              <button type="submit">Search</button>
            </div>
          </div>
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
                <table className={`${styles.table} ${userStyles.table}`}>
                  <thead><tr><th scope="col">Name</th><th scope="col" className={userStyles.emailColumn}>Email</th><th scope="col">Role</th><th scope="col">Status</th></tr></thead>
                  <tbody>{resource.data.items.map(account => (
                    <tr key={account.id}>
                      <th scope="row">
                        <div className={styles.identity}>
                          <span className={styles.organizationAvatar} aria-hidden="true">
                            {account.firstName.slice(0, 1)}{account.lastName.slice(0, 1)}
                          </span>
                          <div>
                            <Link to={`/admin/users/${account.id}${search}`}>{account.firstName} {account.lastName}</Link>
                            <span className={userStyles.mobileEmail}>{account.email}</span>
                          </div>
                        </div>
                      </th>
                      <td className={userStyles.emailColumn}>{account.email}</td>
                      <td>{adminUserRoleLabels[account.role]}</td>
                      <td><span className={userStyles.status} data-state={account.status}>{adminUserStatusLabels[account.status]}</span></td>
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

const accountActions = {
  delete: {
    label: 'Delete',
    description: 'Deletion is permanent. It removes the account, sign-in access, and personal setup records.',
    confirm: 'Confirm deletion',
    pending: 'Deleting…',
  },
  deactivate: {
    label: 'Deactivate',
    description: 'This blocks sign-in and protected access. Existing organizations, events, bookings, and other records are retained.',
    confirm: 'Confirm deactivation',
    pending: 'Deactivating…',
  },
  reactivate: {
    label: 'Reactivate',
    description: 'This restores sign-in. Organizers still need approval to access organizer tools.',
    confirm: 'Confirm reactivation',
    pending: 'Reactivating…',
  },
} as const

type AccountAction = keyof typeof accountActions

function AccountForm({ initial }: { initial: AdminAccount }) {
  const { requestProtected } = useAuth()
  const navigate = useNavigate()
  const { search } = useLocation()
  const [account, setAccount] = useState(initial)
  const [pending, setPending] = useState(false)
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null)
  const [accountAction, setAccountAction] = useState<AccountAction>('delete')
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

  async function perform(action: 'edit' | 'role' | AccountAction, names?: Pick<AdminAccount, 'firstName' | 'lastName'>) {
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
          void navigate(`/admin/users${search}`, { replace: true, state: { accountDeleted: true } })
        }
        return
      }
      if (action === 'deactivate' || action === 'reactivate') {
        const saved = await adminUsers[action](account.id, context)
        if (!controller.signal.aborted) {
          setAccount(saved)
          dialog.current?.close()
          title.current?.focus()
          setFeedback({ error: false, text: action === 'reactivate' ? 'Account reactivated.' : 'Account deactivated.' })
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
      if (action !== 'edit' && action !== 'role') setDeleteError(text)
      else setFeedback({ error: true, text })
    } finally {
      operation.current = null
      if (!controller.signal.aborted) setPending(false)
    }
  }

  function confirmAction(action: AccountAction) {
    setDeleteError('')
    setAccountAction(action)
    dialog.current?.showModal()
  }

  const confirmation = accountActions[accountAction]
  const accessAction = account.status === 'SUSPENDED' ? 'reactivate' : 'deactivate'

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
              <h2 id="account-deletion">Account access</h2>
              <p>{account.status === 'SUSPENDED'
                ? 'Reactivate this account to restore sign-in access.'
                : 'Deactivate this account to block sign-in and preserve its records.'}</p>
              <div className={userStyles.accountActions}>
                <button type="button" disabled={pending} onClick={() => confirmAction(accessAction)}>
                  {accountActions[accessAction].label} account
                </button>
                <button className={userStyles.danger} type="button" disabled={pending} onClick={() => confirmAction('delete')}>
                  Delete account
                </button>
              </div>
            </section>
          </>
        )}
      </div>
      <dialog ref={dialog} className={userStyles.dialog} aria-labelledby="confirm-delete" onCancel={event => {
        if (pending) event.preventDefault()
      }}>
        <h2 id="confirm-delete">{confirmation.label} {name}?</h2>
        <p>{confirmation.description}</p>
        {deleteError && <p role="alert">{deleteError}</p>}
        <div className={userStyles.dialogActions}>
          <button type="button" onClick={() => dialog.current?.close()} disabled={pending}>Keep account</button>
          <button className={accountAction === 'reactivate' ? styles.primary : userStyles.danger} type="button" onClick={() => void perform(accountAction)} disabled={pending}>
            {pending ? confirmation.pending : confirmation.confirm}
          </button>
        </div>
      </dialog>
    </>
  )
}

function AccountDetails({ id }: { id: string }) {
  const { requestProtected } = useAuth()
  const { search } = useLocation()
  const load = useCallback((signal: AbortSignal) => adminUsers.get(id, { request: requestProtected, signal }), [id, requestProtected])
  const { resource, reload } = useReviewResource(load)

  return (
    <main className={styles.page}>
      <div className={styles.breadcrumb}><Link className={styles.back} to={`/admin/users${search}`}><AdminIcon name="arrow_back" />Back to Users</Link></div>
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

import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router'
import { useAuth } from '../auth/useAuth'
import ReferenceIcon from '../components/ReferenceIcon'
import {
  academicLevels,
  disciplines,
  interests,
  opportunityFormats,
  type StudentPreferences,
} from '../registration/studentPreferences'
import { universityOptions } from '../registration/universities'
import StudentAvatar from '../student/StudentAvatar'
import StudentAvatarEditor from '../student/StudentAvatarEditor'
import StudentFriends from '../student/StudentFriends'
import StudentNameForm from '../student/StudentNameForm'
import { useStudentPreferences } from '../student/useStudentPreferences'
import headerStyles from '../events/reference-event.module.css'
import styles from './StudentProfilePage.module.css'

const academicFields = [
  { key: 'discipline', label: 'Field of study', options: disciplines.map(({ label }) => label) },
  { key: 'academicLevel', label: 'Academic level', options: academicLevels },
  { key: 'formats', label: 'Preferred event format', options: opportunityFormats.map(({ label }) => label) },
] as const

const views = [
  { id: 'profile', label: 'Profile', icon: 'person', to: '/student/profile' },
  { id: 'discovery', label: 'Discovery', icon: 'explore', to: '/student/profile?view=discovery' },
  { id: 'friends', label: 'Friends', icon: 'group', to: '/student/profile?view=friends' },
] as const

export default function StudentProfilePage() {
  const { user, signOut } = useAuth()
  const { search, hash } = useLocation()
  const requestedView = new URLSearchParams(search).get('view')
  const activeView = views.find(({ id }) => id === requestedView)?.id ??
    (hash === '#friends-heading' ? 'friends' : 'profile')
  const { draft, setDraft, saved, loading, saving, error, retry, save } = useStudentPreferences()
  const [displayName, setDisplayName] = useState('')
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const avatarTrigger = useRef<HTMLElement>(null)
  const alert = useRef<HTMLParagraphElement>(null)
  const { preferences, university } = draft
  const changed = saved !== null && (
    university !== saved.university ||
    academicFields.some(({ key }) => preferences[key] !== saved.preferences[key]) ||
    preferences.interests.length !== saved.preferences.interests.length ||
    preferences.interests.some((interest) => !saved.preferences.interests.includes(interest))
  )

  useEffect(() => {
    if (error && activeView === 'discovery') alert.current?.focus()
  }, [activeView, error])

  function changePreference<Field extends keyof StudentPreferences>(
    field: Field,
    value: StudentPreferences[Field],
  ) {
    setNotice('')
    setDraft((current) => ({ ...current, preferences: { ...current.preferences, [field]: value } }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!saved || !changed) return

    setNotice('')
    if (await save({
      preferences,
      ...(university !== saved.university ? { university } : {}),
    })) {
      setNotice('Preferences saved.')
    }
  }

  return (
    <div className={styles.shell}>
      <header className={styles.topBar}>
        <div className={styles.topInner}>
          <Link to="/events" className={styles.brand}>Younity</Link>
          <details className={styles.accountMenu} onKeyDown={(event) => {
            if (event.key === 'Escape' && event.currentTarget.open) {
              event.currentTarget.open = false
              avatarTrigger.current?.focus()
            }
          }} onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
          }}>
            <summary ref={avatarTrigger} className={styles.topAvatar} aria-label="Account menu">
              <StudentAvatar url={avatarUrl} label="Profile photo" />
            </summary>
            <div className={styles.accountDropdown}>
              <button type="button" onClick={() => void signOut().catch(() => undefined)}>
                <ReferenceIcon name="logout" /> Log out
              </button>
            </div>
          </details>
        </div>
      </header>
      <main className={styles.page}>
        <header className={headerStyles.pageHeader}>
          <div>
            <h1>Student profile</h1>
            <p className={headerStyles.introduction}>Manage your account, event interests, and campus connections.</p>
          </div>
          <Link to="/events" className={headerStyles.headerLink}>
            <ReferenceIcon name="arrow_back" /> Back to events
          </Link>
        </header>

        <nav className={styles.navigation} aria-label="Student profile sections">
          {views.map(({ id, label, icon, to }) => (
            <Link key={id} to={to} aria-current={activeView === id ? 'page' : undefined}>
              <ReferenceIcon name={icon} /> {label}
            </Link>
          ))}
        </nav>

        <div className={styles.dashboard}>
          <div className={styles.accountGrid} hidden={activeView !== 'profile'}>
            <section className={`${styles.panel} ${styles.summary}`} aria-label="Profile summary">
              <StudentAvatarEditor displayName={displayName} onAvatarChange={setAvatarUrl} />
            </section>
            <section className={`${styles.panel} ${styles.details}`} aria-labelledby="profile-account-title">
              <div className={styles.accountHeader}>
                <h2 id="profile-account-title">Personal details</h2>
                <p>Update your personal information and campus account details.</p>
              </div>
              <dl>
                <dt>Email address</dt>
                <dd>
                  <ReferenceIcon name="mail" />
                  <span>{user?.email}</span>
                  <span className={styles.verified}><ReferenceIcon name="check_circle" /> Verified email</span>
                </dd>
              </dl>
              <StudentNameForm onNameChange={setDisplayName} />
            </section>
          </div>

          <section className={styles.panel} aria-labelledby="profile-preferences-title" hidden={activeView !== 'discovery'}>
            <h2 id="profile-preferences-title">Discovery preferences</h2>
            <p className={styles.intro}>Choose at least two interests. Academic details are optional.</p>

            {error && <p className={styles.error} ref={alert} tabIndex={-1} role="alert">{error}</p>}
            {loading && <p role="status">Loading your saved preferences…</p>}
            {!loading && !saved && (
              <button className={styles.retry} type="button" onClick={() => void retry()}>
                Retry loading preferences
              </button>
            )}

            {saved && (
              <form onSubmit={(event) => void submit(event)} aria-busy={saving}>
                <fieldset disabled={saving} className={styles.editor}>
                  <fieldset className={styles.interests}>
                    <legend>Interests</legend>
                    <p className={styles.selection} aria-live="polite">{preferences.interests.length} selected</p>
                    <div className={styles.chips}>
                      {interests.map((interest) => {
                        const selected = preferences.interests.includes(interest)
                        return (
                          <label className={styles.chip} key={interest}>
                            <input
                              className="sr-only"
                              type="checkbox"
                              checked={selected}
                              onChange={() => changePreference(
                                'interests',
                                selected
                                  ? preferences.interests.filter((item) => item !== interest)
                                  : [...preferences.interests, interest],
                              )}
                            />
                            {selected && <ReferenceIcon name="check" />}
                            {interest}
                          </label>
                        )
                      })}
                    </div>
                  </fieldset>

                  <div className={styles.academics}>
                    <label className={styles.field}>
                      University / Academic Institution (optional)
                      <select
                        value={university}
                        onChange={(event) => {
                          const nextUniversity = event.target.value
                          setNotice('')
                          setDraft((current) => ({ ...current, university: nextUniversity }))
                        }}
                      >
                        <option value="">No university selected</option>
                        {saved.university && !universityOptions.includes(saved.university) && (
                          <option value={saved.university}>{saved.university}</option>
                        )}
                        {universityOptions.map((option) => <option key={option}>{option}</option>)}
                      </select>
                    </label>

                    {academicFields.map(({ key, label, options }) => (
                      <label className={styles.field} key={key}>
                        {label}
                        <select value={preferences[key]} onChange={(event) => changePreference(key, event.target.value)}>
                          <option value="">No preference</option>
                          {options.map((option) => <option key={option}>{option}</option>)}
                        </select>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <div className={styles.footer}>
                  <span className={styles.notice} role="status">{notice}</span>
                  <button className={styles.save} type="submit" disabled={!changed || saving}>
                    <ReferenceIcon name="save" /> {saving ? 'Saving changes…' : 'Save changes'}
                  </button>
                </div>
              </form>
            )}
          </section>
          <div hidden={activeView !== 'friends'}>
            <StudentFriends />
          </div>
        </div>
      </main>
    </div>
  )
}

import { useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import ReferenceIcon from '../components/ReferenceIcon'
import StudentAvatar from './StudentAvatar'
import { avatarSelectionError, socialRequest } from './social'
import styles from './studentSocial.module.css'

export default function StudentAvatarEditor({ displayName, onAvatarChange }: { displayName: string; onAvatarChange: (url: string | null) => void }) {
  const inputId = useId()
  const { requestProtected } = useAuth()
  const [url, setUrl] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reload, setReload] = useState(0)
  const operation = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    void socialRequest<{ avatarUrl: string | null }>(requestProtected, '/avatar', { signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) {
          setUrl(result.avatarUrl)
          onAvatarChange(result.avatarUrl)
        } })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load your avatar.') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => {
      controller.abort()
      operation.current?.abort()
    }
  }, [requestProtected, reload, onAvatarChange])

  async function change(action: 'upload' | 'remove', file?: File) {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setPending(true)
    setError('')
    setNotice('')
    let localUrl: string | null = null
    try {
      const options: RequestInit = { method: action === 'upload' ? 'POST' : 'DELETE', signal: controller.signal }
      if (file) {
        const invalid = await avatarSelectionError(file)
        if (invalid) throw new Error(invalid)
        if (controller.signal.aborted) return
        localUrl = URL.createObjectURL(file)
        setPreview(localUrl)
        const body = new FormData()
        body.set('avatar', file)
        options.body = body
      }
      const result = await socialRequest<{ avatarUrl: string | null }>(requestProtected, '/avatar', options)
      if (!controller.signal.aborted) {
        setUrl(result.avatarUrl)
        onAvatarChange(result.avatarUrl)
        setNotice(action === 'upload' ? 'Avatar saved.' : 'Avatar removed.')
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not save your avatar.')
    } finally {
      if (localUrl) URL.revokeObjectURL(localUrl)
      if (operation.current === controller) operation.current = null
      if (!controller.signal.aborted) {
        setPreview(null)
        setPending(false)
      }
    }
  }

  return (
    <div className={styles.avatarEditor} aria-busy={pending}>
      <div className={styles.photoIdentity}>
        <div className={styles.photoPreview}>
          <StudentAvatar url={preview ?? url} label="Your profile avatar" />
          <label htmlFor={inputId} className={styles.photoPicker} aria-hidden="true">
            <span className={styles.camera}><ReferenceIcon name="photo_camera" /></span>
          </label>
        </div>
        <div>
          <h2>{displayName || 'Your profile'}</h2>
          <span className={styles.studentBadge}><ReferenceIcon name="verified" /> Verified campus student</span>
        </div>
      </div>
      <div className={styles.avatarActions}>
        <label className={styles.fileChoice}>
          {url ? 'Change photo' : 'Choose photo'}
          <input id={inputId} type="file" aria-label={url ? 'Change photo' : 'Choose photo'} accept="image/png,image/jpeg" disabled={pending || loading} onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) void change('upload', file)
          }} />
        </label>
        {url && <button type="button" disabled={pending || loading} onClick={() => void change('remove')}>Remove photo</button>}
      </div>
      <p className={styles.photoHint}>PNG or JPG, up to 2 MB.</p>
      {pending && <p role="status">{preview ? 'Uploading avatar…' : 'Updating avatar…'}</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {error === 'Could not load your avatar.' && <button type="button" onClick={() => {
        setError('')
        setLoading(true)
        setReload(value => value + 1)
      }}>Retry avatar</button>}
    </div>
  )
}

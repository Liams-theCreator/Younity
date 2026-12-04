import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { formatLabels } from '../events/discovery.model'
import AdminIcon from './AdminIcon'
import { removalReasonLimit, type EventRemoval, type EventModerationService, type ModerationEventDetail, type ModerationEventSummary } from './eventModeration'
import { ReviewError } from './model'
import { ReviewDate } from './ReviewMetadata'
import { useReviewResource } from './useReviewResource'
import review from './review.module.css'
import styles from './eventModeration.module.css'

type Props = {
  id: string
  service: EventModerationService
  request: typeof fetch
  onPendingChange: (pending: boolean) => void
  onUpdate: (event: ModerationEventSummary) => void
  onRemoved: (event: EventRemoval) => void
}

const consequences = 'Removing this event hides it and closes registration. Existing booking history is retained.'
const removalErrors: Record<ReviewError['kind'], string> = {
  forbidden: 'You do not have permission to remove this event.',
  'not-found': 'This event is no longer available to remove.',
  conflict: 'This event changed before removal. Review the latest event status before trying again.',
  validation: 'The removal reason was rejected. Check it and try again.',
  unavailable: 'Could not confirm the removal. Review the latest event status before trying again.',
}

export default function AdminEventDetails({ id, service, request, onPendingChange, onUpdate, onRemoved }: Props) {
  const [snapshot, setSnapshot] = useState<ModerationEventDetail | null>(null)
  const [stage, setStage] = useState<'closed' | 'edit' | 'confirm'>('closed')
  const [reason, setReason] = useState('')
  const [invalidReason, setInvalidReason] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const requestInFlight = useRef<AbortController | null>(null)
  const reasonField = useRef<HTMLTextAreaElement>(null)
  const backToReason = useRef<HTMLButtonElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const reasonId = useId()
  const load = useCallback(async (signal: AbortSignal) => {
    const detail = await service.detail(id, { signal, request })
    if (!signal.aborted) onUpdate(detail)
    return detail
  }, [id, service, request, onUpdate])
  const { resource, reload } = useReviewResource(load)
  const detail = snapshot ?? (resource.status === 'ready' ? resource.data : null)
  const canRemove = detail?.canRemove === true && detail.status !== 'REMOVED'

  useEffect(() => () => requestInFlight.current?.abort(), [])

  useEffect(() => {
    if (!canRemove) return
    if (stage === 'edit') reasonField.current?.focus()
    if (stage === 'confirm') backToReason.current?.focus()
    if (stage === 'closed' && restoreFocus.current) {
      removeButton.current?.focus()
      restoreFocus.current = false
    }
  }, [stage, canRemove])

  function cancel() {
    restoreFocus.current = true
    setStage('closed')
    setReason('')
    setInvalidReason(false)
    setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (requestInFlight.current || !canRemove) return
    const trimmed = reason.trim()
    if (!trimmed) {
      setInvalidReason(true)
      reasonField.current?.focus()
      return
    }
    if (stage === 'edit') {
      setInvalidReason(false)
      setError('')
      setStage('confirm')
      return
    }
    if (stage !== 'confirm') return
    const controller = new AbortController()
    requestInFlight.current = controller
    setPending(true)
    onPendingChange(true)
    try {
      const removed = await service.remove(id, trimmed, { signal: controller.signal, request })
      if (controller.signal.aborted) return
      setSnapshot(removed)
      cancel()
      onRemoved(removed)
    } catch (cause) {
      if (controller.signal.aborted) return
      setStage('edit')
      const kind = cause instanceof ReviewError ? cause.kind : 'unavailable'
      setError(removalErrors[kind])
      if (kind !== 'validation') {
        // The write might have succeeded even if the response failed.
        setSnapshot(null)
        reload()
      }
    } finally {
      if (!controller.signal.aborted) {
        requestInFlight.current = null
        setPending(false)
        onPendingChange(false)
      }
    }
  }

  if (!detail) {
    return (
      <div className={styles.detailState}>
        {error && <p role="alert">{error}</p>}
        {resource.status === 'loading' && <p role="status">Loading event details…</p>}
        {resource.status === 'error' && (
          <>
            <p role={error ? undefined : 'alert'}>{
              resource.error.kind === 'forbidden' ? 'You do not have permission to review this event.'
                : resource.error.kind === 'not-found' ? 'This event could not be found.'
                  : 'Could not load event details.'
            }</p>
            {resource.error.kind === 'unavailable' && <button type="button" onClick={reload}>Retry event details</button>}
          </>
        )}
      </div>
    )
  }

  return (
    <section className={styles.details} aria-label={`Details for ${detail.title}`}>
      <div>
        <h2>Event details</h2>
        <dl className={`${review.facts} ${styles.facts}`}>
          <div><dt>Organizer</dt><dd>{detail.organizerName}</dd></div>
          <div><dt>Format</dt><dd>{detail.format ? formatLabels[detail.format] : 'Format unavailable'}</dd></div>
          <div><dt>Date and time</dt><dd>{detail.startDate ? <ReviewDate value={detail.startDate} /> : 'Date unavailable'}</dd></div>
          <div><dt>Location</dt><dd>{detail.location ?? (detail.format === 'ONLINE' ? 'Online event' : 'Location unavailable')}</dd></div>
          {detail.description && <div className={review.fullWidth}><dt>Description</dt><dd className={review.reason}>{detail.description}</dd></div>}
          {detail.status === 'REMOVED' && detail.removalReason && (
            <div className={review.fullWidth}><dt>Removal reason</dt><dd className={review.reason}>{detail.removalReason}</dd></div>
          )}
        </dl>
      </div>
      <div className={styles.actions}>
        {error && <p className={styles.actionError} role="alert">{error}</p>}
        {canRemove ? (
          <>
            <p>{consequences}</p>
            {stage === 'closed' ? (
              <button type="button" ref={removeButton} className={styles.danger} onClick={() => setStage('edit')}>
                <AdminIcon name="delete" />Remove event
              </button>
            ) : (
              <form aria-label="Event removal" className={styles.removalForm} onSubmit={(event) => { void submit(event) }} noValidate aria-busy={pending}>
                <label htmlFor={reasonId}>Removal reason</label>
                <textarea id={reasonId} ref={reasonField} rows={3} maxLength={removalReasonLimit} required value={reason}
                  readOnly={stage === 'confirm'} aria-invalid={invalidReason || undefined}
                  aria-describedby={invalidReason ? `${reasonId}-error` : undefined}
                  onChange={(event) => { setReason(event.target.value); setInvalidReason(false); setError('') }} />
                {invalidReason && <p id={`${reasonId}-error`} role="alert">Enter a reason for removing this event.</p>}
                {stage === 'confirm' && <p role="status">Confirm removal of {detail.title}?</p>}
                <div className={styles.formControls}>
                  {stage === 'confirm' ? (
                    <button type="button" ref={backToReason} disabled={pending} onClick={() => setStage('edit')}>Back to reason</button>
                  ) : <button type="button" onClick={cancel}>Cancel</button>}
                  <button type="submit" className={styles.danger} disabled={pending}>
                    {pending ? 'Removing event…' : stage === 'confirm' ? 'Confirm removal' : 'Review removal'}
                  </button>
                </div>
              </form>
            )}
          </>
        ) : <p>{detail.status === 'REMOVED' ? 'This event has been removed.' : 'Removal is unavailable for this event.'}</p>}
      </div>
    </section>
  )
}

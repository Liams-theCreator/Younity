import { bannerUploadRequest, hasBannerSignature, validBannerSelection } from './bannerUpload'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useAuth } from '../auth/useAuth'
import PreferenceIcon from '../components/PreferenceIcon'
import {
  baselineRules,
  emptyEvent,
  EventUiError,
  formatLabels,
  type CategoryOption,
  type EventDraft,
  type EventField,
  type EventServices,
  type EventValues,
  type FieldErrors,
} from './model'
import { safeImageUrl, validateEvent } from './validation'
import { useEventResource } from './useEventResource'
import { EventIcon, EventState } from './EventUi'
import styles from './reference-event.module.css'
import EventSuccessCard from './EventSuccessCard'
import PublicationConfirmation from './PublicationConfirmation'
import RegistrationDeadlinePicker from './RegistrationDeadlinePicker'
import SchedulePicker, { type SchedulePickerHandle } from './SchedulePicker'
import ReferencePreview, { ReferenceCover } from './ReferencePreview'

const categoryIcons = new Map([
  ['AI and Data', 'chart'],
  ['Career Fairs and Networking', 'balance'],
  ['Fintech', 'chart'],
  ['Hackathons', 'code'],
  ['Public Speaking', 'balance'],
  ['Robotics and IoT', 'tools'],
  ['Scientific Research', 'shield'],
  ['Social Impact and NGOs', 'leaf'],
  ['Startups and Entrepreneurship', 'chart'],
  ['UI and UX Design', 'palette'],
])

const editorSections: { id: string; label: string; icon: string; fields: EventField[] }[] = [
  { id: 'details', label: 'Details', icon: 'edit_note', fields: ['title', 'description', 'categoryIds'] },
  { id: 'venue', label: 'Venue & schedule', icon: 'calendar_month', fields: ['format', 'location', 'room', 'campus', 'onlineUrl', 'startDate', 'endDate'] },
  { id: 'registration', label: 'Registration', icon: 'confirmation_number', fields: ['capacity', 'registrationDeadline', 'externalRegistrationUrl'] },
  { id: 'banner', label: 'Banner', icon: 'image', fields: ['imageUrl'] },
]

function Editor({
  service,
  initial,
  reload,
}: {
  service: EventServices
  initial?: EventDraft
  reload?: () => void
}) {
  const { requestProtected, user, recovery } = useAuth()
  const owner = user?.id
  const snapshot = owner && recovery?.read(owner)
  const edit = snapshot && snapshot.event === initial?.id ? snapshot : undefined
  const conflict = edit && (edit.uncertain || edit.version !== initial?.updatedAt)
  const [values, setValues] = useState<EventValues>(() =>
    edit ? edit.values : initial
      ? { ...initial.values, categoryIds: [...initial.values.categoryIds] }
      : { ...emptyEvent, categoryIds: [], registrationMode: service.registrationMode ?? '' },
  )
  const guided = !initial
  const published = initial?.status === 'PUBLISHED'
  const canSave = published ? Boolean(service.savePublished) : Boolean(service.saveDraft)
  const eventsHref = published ? '/organizer/events?view=published' : '/organizer/events'
  const saveLabel = published ? 'Save changes' : 'Save draft'
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const nextFocus = useRef<(() => void) | null>(null)
  const finalStep = editorSections.length - 1
  const onVenueStep = editorSections[step].id === 'venue'
  const [id, setId] = useState(initial?.id)
  const [savedDraft, setSavedDraft] = useState<EventDraft | undefined>(() =>
    initial
      ? { ...initial, values: { ...initial.values, categoryIds: [...initial.values.categoryIds] } }
      : undefined,
  )
  const [errors, setErrors] = useState<FieldErrors>({})
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(
    edit ? { error: Boolean(conflict), text: conflict
      ? 'The saved event changed or a save was interrupted. Copy your edits before reloading the saved version.'
      : 'Your unsaved changes were restored. Review them before saving.' } : null,
  )
  const [pending, setPending] = useState<'draft' | 'publish' | null>(null)
  const [locked, setLocked] = useState(Boolean(conflict))
  const [denied, setDenied] = useState<EventUiError | null>(null)
  const [publication, setPublication] = useState<{ message: string; eventId?: string } | null>(null)
  const [dirty, setDirty] = useState(Boolean(edit))
  useLayoutEffect(() => {
    if (edit) recovery?.clear()
  }, [edit, recovery])
  useLayoutEffect(() => {
    if (!owner || !dirty || publication || denied) return
    return recovery?.track({
      owner, event: id, version: savedDraft?.updatedAt, values,
      uncertain: locked || pending !== null,
    })
  }, [owner, dirty, publication, denied, recovery, id, savedDraft, values, locked, pending])
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [schedulePending, setSchedulePending] = useState(false)
  const [resetNonce, setResetNonce] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<number>()
  const schedule = useRef<SchedulePickerHandle>(null)
  const uploadRequest = useRef<AbortController | null>(null)
  const stagedUpload = useRef<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const feedback = useRef<HTMLDivElement>(null)
  const rules = service.rules ?? {
    ...baselineRules,
    titleMaxLength: 100,
    descriptionMaxLength: 2000,
  }
  const loadCategories = useCallback(
    async (signal: AbortSignal) => {
      if (!service.categories) throw new EventUiError('unavailable')
      return service.categories({ request: requestProtected, signal })
    },
    [service, requestProtected],
  )
  const categories = useEventResource<CategoryOption[]>(loadCategories)
  useEffect(() => {
    title.current?.focus()
    return () => {
      request.current?.abort()
      uploadRequest.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (notice) feedback.current?.focus()
  }, [notice])
  useEffect(() => {
    nextFocus.current?.()
    nextFocus.current = null
  }, [step])
  const busy = pending !== null || uploading
  const availability =
    !service.saveDraft && !service.publish
      ? 'Saving and publishing are currently unavailable. Changes made here have not been saved.'
      : !service.publish
        ? 'Publishing is currently unavailable. You can still save a draft.'
        : 'Saving drafts is currently unavailable.'
  const fieldName = (field: EventField) => field === 'imageUrl' ? 'event-banner-heading' : `event-${field}`
  function update<K extends EventField>(field: K, value: EventValues[K]) {
    setValues((current) => ({
      ...current,
      [field]: value,
      ...(field === 'registrationMode' && value === 'AUTOMATIC' ? { externalRegistrationUrl: '' } : {}),
    }))
    setDirty(true)
    if (notice && !locked) setNotice(null)
    setErrors((current) => ({
      ...current,
      [field]: undefined,
      ...(field === 'format' ? { location: undefined, onlineUrl: undefined } : {}),
      ...(field === 'registrationMode'
        ? { registrationDeadline: undefined, externalRegistrationUrl: undefined }
        : {}),
    }))
  }
  function validateField(field: EventField) {
    const result = validateEvent(values, 'publish', rules)
    setErrors((current) => ({
      ...current,
      [field]: result[field],
      ...(field === 'startDate' || field === 'endDate'
        ? { endDate: result.endDate, registrationDeadline: result.registrationDeadline }
        : {}),
    }))
  }
  async function perform(intent: 'draft' | 'publish') {
    if (
      request.current ||
      uploadRequest.current ||
      locked ||
      publication ||
      (intent === 'draft' ? !canSave : !service.publish || published)
    )
      return
    if (intent === 'publish' && (!values.registrationMode || (service.publishSavedOnly && id && dirty))) return
    if (schedulePending) {
      setNotice({ text: 'Apply or cancel your schedule changes before continuing.', error: true })
      return
    }
    const validation = validateEvent(values, published ? 'publish' : intent, rules)
    setErrors(validation)
    if (Object.values(validation).some(Boolean)) {
      if (validation.categoryIds) setCategoriesOpen(true)
      setNotice({ text: 'Check the highlighted fields before continuing.', error: true })
      return
    }
    const controller = new AbortController()
    request.current = controller
    setPending(intent)
    setNotice(null)
    try {
      const input = {
        ...(id ? { id } : {}),
        values: { ...values, categoryIds: [...values.categoryIds] },
      }
      const context = { request: requestProtected, signal: controller.signal, version: savedDraft?.updatedAt }
      if (intent === 'draft') {
        const saved = published
          ? await service.savePublished!({ values: input.values, previous: savedDraft! }, context)
          : await service.saveDraft!(input, context)
        if (controller.signal.aborted) return
        if (
          !saved.id?.trim() ||
          (id && saved.id !== id) ||
          !Number.isFinite(Date.parse(saved.updatedAt))
        )
          throw new EventUiError('unavailable')
        if (saved.values.imageUrl === stagedUpload.current) stagedUpload.current = null
        if (guided) {
          void navigate('/organizer/events', { replace: true, state: { draftSaved: true } })
          return
        }
        setId(saved.id)
        setValues({ ...saved.values, categoryIds: [...saved.values.categoryIds] })
        setSavedDraft({
          ...saved,
          values: { ...saved.values, categoryIds: [...saved.values.categoryIds] },
        })
        setDirty(false)
        setResetNonce((value) => value + 1)
        setNotice({ text: published ? 'Event updated.' : 'Draft saved.', error: false })
      } else {
        const result = await service.publish!(input, context)
        if (controller.signal.aborted) return
        if (!result.message?.trim()) throw new EventUiError('unavailable')
        stagedUpload.current = null
        setPublication(result)
      }
    } catch (cause) {
      if (controller.signal.aborted) return
      if (
        cause instanceof EventUiError &&
        (cause.kind === 'forbidden' || cause.kind === 'not-found')
      )
        setDenied(cause)
      else if (cause instanceof EventUiError && cause.kind === 'validation') {
        setErrors(cause.fields)
        if (cause.fields.categoryIds) setCategoriesOpen(true)
        setNotice({ text: cause.message, error: true })
      } else {
        setLocked(true)
        setNotice({
          text:
            cause instanceof EventUiError && cause.kind === 'conflict'
              ? cause.message
              : 'We could not confirm this action. Check your saved events before trying again. Your entered values are still here.',
          error: true,
        })
      }
    } finally {
      if (!controller.signal.aborted) {
        request.current = null
        setPending(null)
      }
    }
  }

  function goToStep(index: number, focus?: () => void) {
    if (index === step) {
      focus?.()
      return
    }
    nextFocus.current = focus ?? (() => {
      document.getElementById(`event-${editorSections[index].id}-heading`)?.focus()
    })
    setStep(index)
  }

  function focusField(field: EventField) {
    const index = editorSections.findIndex(({ fields }) => fields.includes(field))
    if (guided && index >= 0 && index !== step) {
      goToStep(index, () => focusVisibleField(field))
      return
    }
    focusVisibleField(field)
  }

  function focusVisibleField(field: EventField) {
    if (field === 'startDate' || field === 'endDate') {
      schedule.current?.focus(field)
      return
    }
    if (field === 'categoryIds') setCategoriesOpen(true)
    document.getElementById(fieldName(field))?.focus()
  }
  function replaceStagedUpload(next: string | null) {
    const previous = stagedUpload.current
    stagedUpload.current = next
    if (!previous || previous === next || !service.removeBannerUpload) return
    void service.removeBannerUpload(previous, {
      request: requestProtected,
      signal: new AbortController().signal,
    }).catch(() => {
      setNotice({ text: 'The unused upload could not be cleaned up.', error: true })
    })
  }

  async function upload(file?: File) {
    if (!file || busy || locked || uploadRequest.current || !service.uploadBanner) return
    if (!validBannerSelection(file)) {
      setNotice({ text: 'Choose a PNG, JPG or WebP image up to 5 MB.', error: true })
      return
    }
    const controller = new AbortController()
    uploadRequest.current = controller
    setUploading(true)
    setUploadProgress(undefined)
    try {
      if (!await hasBannerSignature(file)) {
        if (!controller.signal.aborted) {
          setNotice({ text: 'The file content must match PNG, JPG or WebP.', error: true })
        }
        return
      }
      if (controller.signal.aborted) return
      const transport = bannerUploadRequest(setUploadProgress)
      const result = await service.uploadBanner(file, {
        request: (input, options) => requestProtected(input, options, transport),
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (!safeImageUrl(result.url)) throw new Error('Invalid image URL')
      update('imageUrl', result.url)
      replaceStagedUpload(result.url)
    } catch (cause) {
      if (controller.signal.aborted) return
      if (cause instanceof EventUiError && cause.kind === 'forbidden') setDenied(cause)
      else
        setNotice({
          text: 'The image upload could not be confirmed. Your event details are still here.',
          error: true,
        })
    } finally {
      if (!controller.signal.aborted) {
        uploadRequest.current = null
        setUploading(false)
        if (fileInput.current) fileInput.current.value = ''
      }
    }
  }
  function discard() {
    if (busy || locked) return
    if ((dirty || schedulePending) && !window.confirm('Discard your unsaved changes?')) return
    replaceStagedUpload(null)
    setValues(
      savedDraft
        ? { ...savedDraft.values, categoryIds: [...savedDraft.values.categoryIds] }
        : { ...emptyEvent, categoryIds: [], registrationMode: service.registrationMode ?? '' },
    )
    setErrors({})
    setNotice(null)
    setDirty(false)
    setSchedulePending(false)
    setResetNonce((value) => value + 1)
    if (guided) goToStep(0)
  }
  function field(
    field: Exclude<EventField, 'categoryIds' | 'format' | 'registrationMode' | 'description'>,
    label: string,
    options: {
      type?: string
      required?: boolean
      placeholder?: string
      icon?: string
      list?: string
      hint?: string
    } = {},
  ) {
    return (
      <div className={styles.field}>
        <label htmlFor={fieldName(field)}>
          <span>
            {label}
            {options.required && <span className={styles.required}> *</span>}
          </span>
          {field === 'title' && (
            <span className={styles.counter}>
              {Array.from(values.title).length} / {rules.titleMaxLength}
            </span>
          )}
        </label>
        <div className={options.icon ? styles.inputShell : undefined}>
          {options.icon && <EventIcon name={options.icon} />}
          <input
            id={fieldName(field)}
            name={field}
            aria-label={field === 'title' ? 'Event title' : undefined}
            value={values[field] ?? ''}
            type={options.type ?? 'text'}
            list={options.list}
            required={options.required}
            disabled={busy}
            placeholder={options.placeholder}
            inputMode={field === 'capacity' ? 'numeric' : undefined}
            aria-invalid={Boolean(errors[field])}
            aria-describedby={
              errors[field]
                ? `${fieldName(field)}-error`
                : options.hint
                  ? `${fieldName(field)}-hint`
                  : undefined
            }
            onChange={(event) => update(field, event.target.value)}
            onBlur={() => validateField(field)}
          />
        </div>
        {options.hint && (
          <p id={`${fieldName(field)}-hint`} className={styles.hint}>
            {options.hint}
          </p>
        )}
        {errors[field] && (
          <p id={`${fieldName(field)}-error`} className={styles.fieldError}>
            {errors[field]}
          </p>
        )}
      </div>
    )
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!guided || step === finalStep) {
      void perform(published ? 'draft' : 'publish')
      return
    }
    if (busy || locked || (onVenueStep && schedulePending)) return
    const validation = validateEvent(values, 'publish', rules)
    const stepErrors: FieldErrors = {}
    for (const field of editorSections[step].fields) {
      const message = validation[field]
      if (message) stepErrors[field] = message
    }
    setErrors(stepErrors)
    if (Object.keys(stepErrors).length) {
      if (stepErrors.categoryIds) setCategoriesOpen(true)
      setNotice({ text: 'Check the highlighted fields before continuing.', error: true })
      return
    }
    setNotice(null)
    goToStep(step + 1)
  }
  function actions(dock = false) {
    return (
      <>
        <button
          type="button"
          className={published ? styles.primary : styles.saveButton}
          aria-label={dock ? `${saveLabel} from action dock` : undefined}
          disabled={busy || locked || schedulePending || !canSave || (published && !dirty)}
          onClick={() => {
            void perform('draft')
          }}
        >
          {!dock && <EventIcon name="save" />}
          {pending === 'draft' ? 'Saving…' : saveLabel}
        </button>
        {!published && (guided && step < finalStep ? (
          dock && (
            <button
              type="submit"
              form="create-event-form"
              className={styles.primary}
              disabled={busy || locked || (onVenueStep && schedulePending)}
            >
              Continue <EventIcon name="arrow_forward" />
            </button>
          )
        ) : (
          <button
            type="submit"
            form="create-event-form"
            aria-label={dock ? 'Publish event from action dock' : undefined}
            className={styles.primary}
            disabled={
              busy || locked || schedulePending || !service.publish || !values.registrationMode || Boolean(service.publishSavedOnly && id && dirty)
            }
          >
            {!dock && <EventIcon name="publish" />}
            {pending === 'publish' ? 'Publishing…' : dock ? 'Publish Event' : 'Publish'}
          </button>
        ))}
      </>
    )
  }
  if (publication) return <PublicationConfirmation {...publication} values={values} />

  const accessError = denied ?? (categories.error?.kind === 'forbidden' ? categories.error : null)
  const selectedCategories =
    categories.data?.filter((option) => values.categoryIds.includes(option.id)) ?? []
  return (
    <div className={styles.workspace} data-organizer-workspace="">
      <main className={styles.page} data-organizer-page="">
        <header className={styles.pageHeader}>
          <div>
            <Link className={styles.back} to={eventsHref} aria-label="Back to my events">
              <EventIcon name="arrow_back" />
              My events
            </Link>
            <h1 ref={title} tabIndex={-1}>
              {guided ? 'Create Event' : 'Edit Event'}
            </h1>
            <p className={styles.introduction}>{published ? 'Changes apply to the live event. Confirmed attendees are emailed when the date, time, or venue changes.' : 'Set up your event and see how it will appear to students.'}</p>
          </div>
          {!accessError && (
            <div className={styles.actionRow} role="group" aria-label="Event actions">
              {actions()}
            </div>
          )}
        </header>
        {accessError ? (
          <EventState error={accessError} />
        ) : (
          <>
            {guided ? (
              <ol className={styles.progress} aria-label="Event creation steps">
                {editorSections.map(({ id, label }, index) => (
                  <li key={id} aria-current={index === step ? 'step' : undefined}>
                    <span>{index + 1}</span>
                    {label}
                  </li>
                ))}
              </ol>
            ) : (
              <nav className={styles.sectionNav} aria-label="Event editor sections">
                {editorSections.map(({ id, label, icon }) => (
                  <a key={id} href={`#event-${id}-heading`}>
                    <EventIcon name={icon} />
                    {label}
                  </a>
                ))}
                <a className={styles.previewJump} href="#event-preview">
                  <EventIcon name="visibility" />
                  Preview
                </a>
              </nav>
            )}
            {notice && (published && !notice.error && savedDraft ? (
              <EventSuccessCard
                title="Event updated"
                message={`Changes to “${savedDraft.values.title}” were saved.`}
                dismissLabel="Dismiss update confirmation"
                feedbackRef={feedback}
                onDismiss={() => {
                  setNotice(null)
                  title.current?.focus()
                }}
              />
            ) : (
              <div
                className={styles.notice}
                data-error={notice.error}
                ref={feedback}
                tabIndex={-1}
                role={notice.error ? 'alert' : 'status'}
              >
                <p>{notice.text}</p>
                {Object.values(errors).some(Boolean) && (
                  <ul>
                    {Object.entries(errors)
                      .filter(([, message]) => message)
                      .map(([key, message]) => (
                        <li key={key}>
                          {key === 'registrationMode' ||
                          (guided && editorSections.findIndex(({ fields }) => fields.includes(key as EventField)) > step) ? (
                            <span>{message}</span>
                          ) : (
                            <a
                              href={`#${fieldName(key as EventField)}`}
                              onClick={(event) => {
                                event.preventDefault()
                                focusField(key as EventField)
                              }}
                            >
                              {message}
                            </a>
                          )}
                        </li>
                      ))}
                  </ul>
                )}
                {savedDraft && !published && !notice.error && (
                  <Link to={`/organizer/events/${encodeURIComponent(savedDraft.id)}/edit`}>Open saved draft</Link>
                )}
                {locked && (
                  <div className={styles.actionRow}>
                    {reload && (
                      <button type="button" onClick={reload}>
                        Reload saved draft
                      </button>
                    )}
                    <Link to="/organizer/events">Check saved events</Link>
                  </div>
                )}
              </div>
            ))}
            <div className={styles.editorGrid}>
              <form
                id="create-event-form"
                className={styles.form}
                noValidate
                onSubmit={submit}
                aria-label="Event creation"
                aria-busy={pending !== null || uploading}
              >
                <section className={styles.card} aria-labelledby="event-details-heading" hidden={guided && step !== 0}>
                  <div className={styles.sectionHeader}>
                    <EventIcon name="edit_note" />
                    <div>
                      <h2 id="event-details-heading" tabIndex={-1}>Event Details</h2>
                      <p>Write the title and description students will see.</p>
                    </div>
                  </div>
                  {field('title', 'Event Title', {
                    required: true,
                    placeholder: 'Give your event a memorable name',
                  })}
                  <div className={styles.field}>
                    <label htmlFor="event-description">
                      Description <span className={styles.required}>*</span>
                    </label>
                    <textarea
                      id="event-description"
                      name="description"
                      rows={4}
                      value={values.description}
                      placeholder="Describe your event, agenda, speakers, prerequisites…"
                      required
                      disabled={busy}
                      aria-invalid={Boolean(errors.description)}
                      aria-describedby={errors.description ? 'event-description-error' : undefined}
                      onChange={(event) => update('description', event.target.value)}
                      onBlur={() => validateField('description')}
                    />
                    <div className={styles.descriptionHints}>
                      <span>
                        {Array.from(values.description).length}
                        {rules.descriptionMaxLength
                          ? ` / ${rules.descriptionMaxLength.toLocaleString('en-GB')}`
                          : ''}{' '}
                        characters
                      </span>
                    </div>
                    {errors.description && (
                      <p id="event-description-error" className={styles.fieldError}>
                        {errors.description}
                      </p>
                    )}
                  </div>
                  <fieldset
                    id="event-categoryIds"
                    className={styles.categories}
                    tabIndex={-1}
                    disabled={busy || categories.loading}
                    aria-describedby={errors.categoryIds ? 'event-categories-error' : undefined}
                  >
                    <legend>
                      Categories
                      {rules.categoryRequired && <span className={styles.required}> *</span>}
                    </legend>
                    <div className={styles.categoryPills}>
                      {selectedCategories.map((option) => (
                        <span key={option.id}>
                          {option.label}
                          <button
                            type="button"
                            aria-label={`Remove ${option.label}`}
                            onClick={() =>
                              update(
                                'categoryIds',
                                values.categoryIds.filter((id) => id !== option.id),
                              )
                            }
                          >
                            <EventIcon name="close" />
                          </button>
                        </span>
                      ))}
                      <button
                        type="button"
                        className={styles.addCategory}
                        disabled={!categories.data?.length}
                        aria-expanded={categoriesOpen}
                        aria-controls={categoriesOpen ? 'event-category-options' : undefined}
                        onClick={() => setCategoriesOpen((value) => !value)}
                      >
                        <EventIcon name="add" />
                        Add Category
                      </button>
                    </div>
                    {categories.loading ? (
                      <p className={styles.hint}>Loading categories…</p>
                    ) : categories.error ? (
                      <div className={styles.categoryError}>
                        <p className={styles.hint}>Categories are currently unavailable.</p>
                        {service.categories && (
                          <button type="button" onClick={categories.reload}>
                            Retry categories
                          </button>
                        )}
                      </div>
                    ) : categories.data?.length === 0 ? (
                      <p className={styles.hint}>No event categories available.</p>
                    ) : null}
                    {categoriesOpen && !!categories.data?.length && (
                      <div id="event-category-options" className={styles.categoryOptions}>
                        <div className={styles.categoryOptionsHeader}>
                          <span>Choose categories</span>
                          <span role="status">{selectedCategories.length} selected</span>
                        </div>
                        <div className={styles.categoryGrid}>
                          {categories.data.map((option) => (
                            <label key={option.id} className={styles.categoryOption}>
                              <input
                                className={styles.categoryInput}
                                type="checkbox"
                                checked={values.categoryIds.includes(option.id)}
                                onChange={(event) =>
                                  update(
                                    'categoryIds',
                                    event.target.checked
                                      ? [...values.categoryIds, option.id]
                                      : values.categoryIds.filter((id) => id !== option.id),
                                  )
                                }
                              />
                              <span className={styles.categoryIcon} aria-hidden="true">
                                <PreferenceIcon kind={categoryIcons.get(option.label) ?? 'tag'} />
                              </span>
                              <span>{option.label}</span>
                              {values.categoryIds.includes(option.id) && (
                                <span className={styles.categorySelection} aria-hidden="true">
                                  <EventIcon name="check" />
                                </span>
                              )}
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                    {errors.categoryIds && (
                      <p id="event-categories-error" className={styles.fieldError}>
                        {errors.categoryIds}
                      </p>
                    )}
                  </fieldset>
                </section>
                <section className={styles.card} aria-labelledby="event-venue-heading" hidden={guided && step !== 1}>
                  <div className={styles.sectionHeader}>
                    <EventIcon name="calendar_month" />
                    <div>
                      <h2 id="event-venue-heading" tabIndex={-1}>Format &amp; Venue</h2>
                      <p>Choose a place, a format, and a time to meet.</p>
                    </div>
                  </div>
                  <fieldset
                    id="event-format"
                    tabIndex={-1}
                    disabled={busy}
                    aria-describedby={errors.format ? 'event-format-error' : undefined}
                  >
                    <legend>
                      Event Format <span className={styles.required}>*</span>
                    </legend>
                    <div className={styles.formatChoices}>
                      {(['IN_PERSON', 'ONLINE', 'HYBRID'] as const).map((format) => (
                        <label key={format}>
                          <input
                            type="radio"
                            name="format"
                            aria-label={formatLabels[format]}
                            checked={values.format === format}
                            onChange={() => update('format', format)}
                          />
                          <EventIcon
                            name={
                              format === 'IN_PERSON'
                                ? 'domain'
                                : format === 'ONLINE'
                                  ? 'videocam'
                                  : 'sync_alt'
                            }
                          />
                          <span>{formatLabels[format]}</span>
                          {values.format === format && <EventIcon name="check_circle" />}
                        </label>
                      ))}
                    </div>
                    {errors.format && (
                      <p id="event-format-error" className={styles.fieldError}>
                        {errors.format}
                      </p>
                    )}
                  </fieldset>
                  {values.format !== 'ONLINE' && (
                    <div className={styles.venueFields}>
                      <div className={styles.fieldRow}>
                        {field('location', 'Building / Venue Name', {
                          required: values.format === 'IN_PERSON' || values.format === 'HYBRID',
                          icon: 'location_on',
                          placeholder: 'Building or venue name',
                        })}
                        {service.venueDetails !== false && field('room', 'Room / Space', {
                          icon: 'meeting_room',
                          placeholder: 'Room or space',
                        })}
                      </div>
                      {service.venueDetails !== false && field('campus', 'Campus Location', {
                        icon: 'account_balance',
                        list: 'event-campus-options',
                        placeholder: 'Campus location',
                      })}
                      <datalist id="event-campus-options">
                        {service.campuses?.map((campus) => (
                          <option key={campus.id} value={campus.label} />
                        ))}
                      </datalist>
                    </div>
                  )}
                  {(values.format === 'ONLINE' || values.format === 'HYBRID') &&
                    field('onlineUrl', 'Online event link', {
                      type: 'url',
                      required: published,
                      hint: published ? undefined : 'Optional for drafts. Add this link before publishing.',
                      icon: 'videocam',
                      placeholder: 'https://',
                    })}
                  <SchedulePicker
                    key={resetNonce}
                    ref={schedule}
                    start={values.startDate}
                    end={values.endDate}
                    disabled={busy}
                    errors={errors}
                    onEditingChange={setSchedulePending}
                    onApply={(start, end) => {
                      setValues((current) => ({ ...current, startDate: start, endDate: end }))
                      setDirty(true)
                      setErrors((current) => ({
                        ...current,
                        startDate: undefined,
                        endDate: undefined,
                      }))
                      if (!locked) setNotice(null)
                    }}
                  />
                </section>
                <section className={styles.card} aria-labelledby="event-registration-heading" hidden={guided && step !== 2}>
                  <div className={styles.sectionHeader}>
                    <EventIcon name="confirmation_number" />
                    <div>
                      <h2 id="event-registration-heading" tabIndex={-1}>Registration &amp; Ticketing</h2>
                      <p>Set the attendee limit and registration details.</p>
                    </div>
                  </div>
                  <div>
                    {field('capacity', 'Capacity (Max attendees)', {
                      icon: 'group',
                      placeholder: 'e.g. 120',
                      hint: published
                        ? 'Capacity is locked while the event has confirmed bookings.'
                        : rules.capacityMax ? `Up to ${rules.capacityMax.toLocaleString('en-GB')} attendees.` : undefined,
                    })}
                  </div>
                  {values.registrationMode && (
                    <label className={styles.registrationCheckbox}>
                      <input
                        id={fieldName('registrationMode')}
                        type="checkbox"
                        checked={values.registrationMode === 'EXTERNAL'}
                        disabled={busy || locked || published}
                        onChange={(event) => update('registrationMode', event.target.checked ? 'EXTERNAL' : 'AUTOMATIC')}
                      />
                      Use an external registration link
                    </label>
                  )}
                  {values.registrationMode &&
                    <RegistrationDeadlinePicker
                      value={values.registrationDeadline}
                      max={values.startDate.slice(0, 10)}
                      required
                      disabled={busy}
                      error={errors.registrationDeadline}
                      onChange={(value) => update('registrationDeadline', value)}
                    />}
                  {values.registrationMode === 'EXTERNAL' &&
                    field('externalRegistrationUrl', 'External registration link', {
                      type: 'url',
                      required: published,
                      hint: published ? undefined : 'Optional for drafts. Add this link before publishing.',
                      icon: 'link',
                      placeholder: 'https://',
                    })}
                </section>
                <section className={styles.card} aria-labelledby="event-banner-heading" hidden={guided && step !== 3}>
                  <div className={styles.sectionHeader}>
                    <EventIcon name="image" />
                    <div>
                      <h2 id="event-banner-heading" tabIndex={-1}>Event Banner Image</h2>
                      <p>Add a cover for your event listing.</p>
                    </div>
                  </div>
                  <div
                    className={styles.bannerPanel}
                    onDragOver={(event) => {
                      if (service.uploadBanner) event.preventDefault()
                    }}
                    onDrop={(event) => {
                      event.preventDefault()
                      void upload(event.dataTransfer.files[0])
                    }}
                  >
                    <div className={styles.bannerThumbnail}>
                      <ReferenceCover value={values.imageUrl} alt="Selected event banner" />
                    </div>
                    <div className={styles.bannerCopy}>
                      <h3>
                        <EventIcon name="cloud_upload" />
                        Upload a banner
                      </h3>
                      <p>
                        Drop an image here or browse your files. PNG, JPG or WebP up to 5 MB. Recommended size 1200 × 630 px.
                      </p>
                      <input
                        ref={fileInput}
                        className={styles.srOnly}
                        type="file"
                        aria-label="Select event banner"
                        tabIndex={-1}
                        accept="image/png,image/jpeg,image/webp"
                        disabled={busy || locked || !service.uploadBanner}
                        onChange={(event) => {
                          void upload(event.target.files?.[0])
                        }}
                      />
                      <div className={styles.bannerActions}>
                        <button
                          type="button"
                          disabled={busy || locked || !service.uploadBanner}
                          onClick={() => fileInput.current?.click()}
                        >
                          <EventIcon name="file_upload" />
                          {uploading ? 'Uploading…' : values.imageUrl ? 'Change photo' : 'Choose photo'}
                        </button>
                        <button
                          type="button"
                          className={styles.remove}
                          disabled={busy || !values.imageUrl}
                          aria-label="Remove banner"
                          onClick={() => {
                            update('imageUrl', '')
                            replaceStagedUpload(null)
                          }}
                        >
                          <EventIcon name="delete" />
                          Remove
                        </button>
                      </div>
                      {uploading && (
                        <progress aria-label="Event cover upload progress" max={100} value={uploadProgress} />
                      )}
                      {!service.uploadBanner && (
                        <p className={styles.hint}>
                          File upload is currently unavailable.
                        </p>
                      )}
                    </div>
                  </div>
                </section>
              </form>
              <ReferencePreview values={values} categories={categories.data ?? []} />
            </div>
            <aside className={styles.actionDock} aria-label="Action Dock">
              <div>
                <div className={styles.savedState}>
                  {(savedDraft || dirty) && (
                    <>
                      <span aria-hidden="true" data-saved={Boolean(savedDraft && !dirty)} />
                      {savedDraft
                        ? `Last saved ${new Date(savedDraft.updatedAt).toLocaleTimeString('en-GB')}${dirty ? ' · Unsaved changes' : ''}`
                        : 'Unsaved changes'}
                    </>
                  )}
                  {(!canSave || (!published && !service.publish)) && <p role="status">{availability}</p>}
                  {!published && service.publish && !values.registrationMode && (
                    <p role="status">
                      Publishing is unavailable until the event integration supplies registration
                      settings.
                    </p>
                  )}
                  {!published && service.publishSavedOnly && id && dirty && <p>Save your changes before publishing this draft.</p>}
                  {schedulePending && <p>Apply or cancel the schedule changes before saving.</p>}
                </div>
                <div className={styles.actionRow}>
                  {guided && step > 0 && (
                    <button
                      type="button"
                      disabled={busy || locked}
                      onClick={() => {
                        setNotice(null)
                        goToStep(step - 1)
                      }}
                    >
                      <EventIcon name="arrow_back" /> Back
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.discard}
                    disabled={busy || locked}
                    onClick={discard}
                  >
                    Discard
                  </button>
                  {actions(true)}
                </div>
              </div>
            </aside>
          </>
        )}
      </main>
    </div>
  )
}

function SavedEditor({ id, service }: { id: string; service: EventServices }) {
  const { requestProtected } = useAuth()
  const load = useCallback(
    async (signal: AbortSignal) => {
      const loadEvent = service.loadEditableEvent ?? service.draft
      if (!loadEvent) throw new EventUiError('unavailable')
      const snapshot = await loadEvent(id, { request: requestProtected, signal })
      if (snapshot.id !== id) throw new EventUiError('unavailable')
      return snapshot
    },
    [id, service, requestProtected],
  )
  const resource = useEventResource(load)
  if (!resource.data)
    return (
      <div className={styles.workspace} data-organizer-workspace="">
      <main className={styles.page} data-organizer-page="">
        <section className={styles.card}>
          <Link to="/organizer/events">My events</Link>
          <EventState loading={resource.loading} error={resource.error} retry={resource.reload} />
        </section>
      </main>
      </div>
    )
  return (
    <Editor
      key={`${resource.data.id}:${resource.data.updatedAt}`}
      service={service}
      initial={resource.data}
      reload={resource.reload}
    />
  )
}
export default function EventCreationPage({ service }: { service: EventServices }) {
  const { eventId } = useParams()
  const { user } = useAuth()
  return eventId ? (
    <SavedEditor key={JSON.stringify([user?.id, eventId])} id={eventId} service={service} />
  ) : (
    <Editor key={user?.id} service={service} />
  )
}

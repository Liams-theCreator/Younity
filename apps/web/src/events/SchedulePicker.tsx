import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useReducer,
  useRef,
  useState,
} from 'react'
import { EventIcon } from './EventUi'
import { dayKey, parseDay } from './schedule'
import EventCalendar from './EventCalendar'
import styles from './reference-event.module.css'

export type SchedulePickerHandle = { focus: (field: 'startDate' | 'endDate') => void }
function source(start: string, end: string) {
  return { day: start.slice(0, 10), endDay: end.slice(0, 10) }
}

function formatRange(start: string, end: string) {
  const format = (value: string) => parseDay(value)?.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  })
  const first = format(start)
  const last = format(end)
  return first && last && start !== end ? `${first} – ${last}` : first
}
const SchedulePicker = forwardRef<
  SchedulePickerHandle,
  {
    start: string
    end: string
    disabled: boolean
    errors?: { startDate?: string; endDate?: string }
    onApply: (start: string, end: string) => void
    onEditingChange: (dirty: boolean) => void
  }
>(function SchedulePicker({ start, end, disabled, errors, onApply, onEditingChange }, ref) {
  const [stage, setStage] = useState(() => source(start, end))
  const [open, setOpen] = useState(true)
  const [calendarAnchor, setCalendarAnchor] = useState(() => start.slice(0, 10))
  const [error, setError] = useState('')
  const [choosingEnd, setChoosingEnd] = useState(false)
  const [focusTick, bumpFocus] = useReducer((value: number) => value + 1, 0)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const focusRequest = useRef<string | null>(null)
  useImperativeHandle(ref, () => ({
    focus(field) {
      setOpen(true)
      focusRequest.current = field === 'startDate' ? 'event-startDate' : 'event-endDate'
      bumpFocus()
    },
  }))
  useEffect(() => {
    if (open && focusRequest.current) {
      root.current
        ?.querySelector<HTMLElement>(`#${focusRequest.current}`)
        ?.focus()
      focusRequest.current = null
    }
  }, [open, focusTick])
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  function update(next: typeof stage) {
    setStage(next)
    setError('')
    const original = source(start, end)
    onEditingChange(JSON.stringify(next) !== JSON.stringify(original))
  }
  function selectDay(date: Date) {
    const day = dayKey(date)
    update({
      ...stage,
      day,
      endDay: !stage.endDay || stage.endDay === stage.day ? day : stage.endDay,
    })
    setCalendarAnchor(day)
  }
  function selectCalendarDay(date: Date) {
    const day = dayKey(date)
    if (day === stage.day && day === stage.endDay) {
      update({ day: '', endDay: '' })
      setChoosingEnd(false)
      return
    }
    if (choosingEnd && day < stage.day) {
      setError('The end date must be on or after the start date.')
      return
    }

    update(choosingEnd ? { ...stage, endDay: day } : { day, endDay: day })
    setChoosingEnd(!choosingEnd)
  }
  function cancel() {
    setStage(source(start, end))
    setOpen(false)
    setChoosingEnd(false)
    setError('')
    onEditingChange(false)
    trigger.current?.focus()
  }
  function toggle() {
    if (open) {
      cancel()
      return
    }
    setStage(source(start, end))
    setCalendarAnchor(start.slice(0, 10))
    setError('')
    setOpen(true)
  }
  function apply() {
    if (!parseDay(stage.day) || !parseDay(stage.endDay)) {
      setError('Choose a start date and an end date.')
      return
    }
    if (stage.endDay < stage.day) {
      setError('The end date must be on or after the start date.')
      return
    }
    const original = source(start, end)
    if (stage.day === original.day && stage.endDay === original.endDay) {
      onApply(start, end)
    } else {
      onApply(`${stage.day}T00:00`, `${stage.endDay}T23:59:59.999`)
    }
    onEditingChange(false)
    setOpen(false)
    setChoosingEnd(false)
    setError('')
    trigger.current?.focus()
  }
  function dateControl(field: 'startDate' | 'endDate') {
    const isStart = field === 'startDate'
    const id = `event-${field}`
    return (
      <div className={styles.scheduleDateField}>
        <label htmlFor={id}>{isStart ? 'Start date' : 'End date'}</label>
        <div className={styles.inputShell}>
          <EventIcon name="calendar_month" />
          <input
            id={id}
            type="date"
            value={isStart ? stage.day : stage.endDay}
            min={isStart ? undefined : stage.day || undefined}
            required
            disabled={disabled}
            aria-invalid={Boolean(errors?.[field])}
            aria-describedby={errors?.[field] ? `${id}-error` : undefined}
            onChange={(event) => {
              const value = event.target.value
              if (!isStart) {
                update({ ...stage, endDay: value })
                setChoosingEnd(false)
                return
              }
              const date = parseDay(value)
              if (date) selectDay(date)
              else update({ ...stage, day: '' })
              setChoosingEnd(false)
            }}
          />
        </div>
      </div>
    )
  }
  return (
    <div
      ref={root}
      className={styles.schedule}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault()
          event.stopPropagation()
          cancel()
        }
      }}
    >
      <div className={styles.scheduleLabel}>
        <label htmlFor="event-schedule-trigger">
          Event Schedule <span className={styles.required}>*</span>
        </label>
        <span>
          <EventIcon name="schedule" />
          {zone}
        </span>
      </div>
      <button
        ref={trigger}
        type="button"
        id="event-schedule-trigger"
        className={styles.scheduleTrigger}
        aria-expanded={open}
        aria-controls="event-schedule-panel"
        disabled={disabled}
        onClick={toggle}
      >
        <span>
          <span className={styles.dateSummary}>
            <EventIcon name="calendar_month" />
            {formatRange(start.slice(0, 10), end.slice(0, 10)) ?? 'Choose start and end dates'}
          </span>
        </span>
        <span className={styles.changeSchedule}>
          Change
          <EventIcon name={open ? 'expand_less' : 'expand_more'} />
        </span>
      </button>
      {open && (
        <section
          id="event-schedule-panel"
          className={styles.schedulePanel}
          aria-label="Schedule picker"
        >
          <div className={styles.scheduleGrid}>
            <EventCalendar
              key={calendarAnchor}
              anchor={calendarAnchor}
              selected={stage.day}
              rangeEnd={stage.endDay}
              instruction={choosingEnd ? 'Choose a later end date, or select the same date again to clear.' : 'Choose the start date'}
              disabled={disabled}
              onSelect={selectCalendarDay}
            />
            <div className={styles.scheduleDateRange}>
              {dateControl('startDate')}
              {dateControl('endDate')}
            </div>
          </div>
          {error && (
            <p className={styles.fieldError} role="alert">
              {error}
            </p>
          )}
          <div className={styles.scheduleFooter}>
            <span>
              {formatRange(stage.day, stage.endDay) ?? 'Select a date range'}
            </span>
            <div>
              <button type="button" disabled={disabled} onClick={cancel}>
                Cancel
              </button>
              <button type="button" className={styles.primary} disabled={disabled} onClick={apply}>
                <EventIcon name="done" />
                Apply Schedule
              </button>
            </div>
          </div>
        </section>
      )}
      <p className={styles.hint}>Apply your schedule to confirm the event dates.</p>
      {errors?.startDate && (
        <p id="event-startDate-error" className={styles.fieldError}>
          {errors.startDate}
        </p>
      )}
      {errors?.endDate && (
        <p id="event-endDate-error" className={styles.fieldError}>
          {errors.endDate}
        </p>
      )}
    </div>
  )
})
export default SchedulePicker

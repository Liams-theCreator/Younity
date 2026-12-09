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
  return {
    day: start.slice(0, 10),
    endDay: end.slice(0, 10),
    startTime: start.slice(11, 16) || '00:00',
    endTime: end.slice(11, 16) || '23:59',
  }
}

function formatRange({ day, endDay, startTime, endTime }: ReturnType<typeof source>) {
  const format = (value: string) => parseDay(value)?.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  })
  const first = format(day)
  const last = format(endDay)
  if (!first || !last || !startTime || !endTime) return null
  return day === endDay
    ? `${first} · ${startTime} – ${endTime}`
    : `${first}, ${startTime} – ${last}, ${endTime}`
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
      update({ ...stage, day: '', endDay: '' })
      setChoosingEnd(false)
      return
    }
    if (choosingEnd && day < stage.day) {
      setError('The end date must be on or after the start date.')
      return
    }

    update(choosingEnd ? { ...stage, endDay: day } : { ...stage, day, endDay: day })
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
    if (!stage.startTime || !stage.endTime) {
      setError('Choose a start time and an end time.')
      return
    }
    const original = source(start, end)
    const startClock = stage.startTime === original.startTime ? start.slice(11) || stage.startTime : stage.startTime
    const endClock = stage.endTime === original.endTime ? end.slice(11) || '23:59:59.999' : stage.endTime
    const nextStart = `${stage.day}T${startClock}`
    const nextEnd = `${stage.endDay}T${endClock}`
    const startInstant = new Date(nextStart)
    const endInstant = new Date(nextEnd)
    if (
      dayKey(startInstant) !== stage.day || dayKey(endInstant) !== stage.endDay ||
      [startInstant, endInstant].some((instant, index) => {
        const clock = `${String(instant.getHours()).padStart(2, '0')}:${String(instant.getMinutes()).padStart(2, '0')}`
        return clock !== (index === 0 ? stage.startTime : stage.endTime)
      })
    ) {
      setError('Choose times that exist in the displayed time zone.')
      return
    }
    if (endInstant <= startInstant) {
      setError('The end time must be after the start time.')
      return
    }
    onApply(nextStart, nextEnd)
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
  function timeControl(field: 'startTime' | 'endTime') {
    const id = `event-${field}`
    return (
      <div className={styles.scheduleDateField}>
        <label htmlFor={id}>{field === 'startTime' ? 'Start time' : 'End time'}</label>
        <div className={styles.inputShell}>
          <EventIcon name="schedule" />
          <input id={id} type="time" value={stage[field]} required disabled={disabled}
            onChange={event => update({ ...stage, [field]: event.target.value })} />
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
            {formatRange(source(start, end)) ?? 'Choose dates and times'}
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
              <div className={styles.scheduleMoment}>
                {dateControl('startDate')}
                {timeControl('startTime')}
              </div>
              <div className={styles.scheduleMoment}>
                {dateControl('endDate')}
                {timeControl('endTime')}
              </div>
            </div>
          </div>
          {error && (
            <p className={styles.fieldError} role="alert">
              {error}
            </p>
          )}
          <div className={styles.scheduleFooter}>
            <span>
              {formatRange(stage) ?? 'Select dates and times'}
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
      <p className={styles.hint}>Apply your schedule to confirm the event dates and times.</p>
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

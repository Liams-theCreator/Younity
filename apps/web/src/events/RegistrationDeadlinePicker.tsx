import { useRef, useState } from 'react'
import EventCalendar from './EventCalendar'
import { EventIcon } from './EventUi'
import { dayKey, parseDay } from './schedule'
import styles from './reference-event.module.css'

export default function RegistrationDeadlinePicker({ value, max, required, disabled, error, onChange }: {
  value: string
  max: string
  required: boolean
  disabled: boolean
  error?: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const selected = value.slice(0, 10)
  const displayed = parseDay(selected)?.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric',
  })
  const anchor = max && (!selected || selected > max) ? max : selected

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <div
      className={styles.field}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
    >
      <label id="registration-deadline-label" htmlFor="event-registrationDeadline">
        <span>Registration deadline{required ? <span className={styles.required} aria-hidden="true"> *</span> : ' (optional)'}</span>
      </label>
      <button
        ref={trigger}
        type="button"
        id="event-registrationDeadline"
        className={styles.deadlineTrigger}
        disabled={disabled}
        aria-labelledby="registration-deadline-label registration-deadline-value registration-deadline-action"
        aria-expanded={open}
        aria-controls={open ? 'registration-deadline-calendar' : undefined}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? 'registration-deadline-error' : undefined}
        data-selected={Boolean(displayed)}
        onClick={() => setOpen(!open)}
      >
        <EventIcon name="calendar_month" />
        <span id="registration-deadline-value">{displayed ?? 'Choose a date'}</span>
        {' '}<span className={styles.deadlineAction} id="registration-deadline-action">
          {open ? 'Close calendar' : displayed ? 'Change date' : 'Open calendar'}
          <EventIcon name={open ? 'expand_less' : 'expand_more'} />
        </span>
      </button>
      {open && (
        <div id="registration-deadline-calendar" className={styles.deadlineCalendar}>
          <EventCalendar
            anchor={anchor}
            selected={selected}
            max={max}
            disabled={disabled}
            focusOnOpen
            onSelect={(date) => {
              const next = dayKey(date)
              if (next !== selected || error) onChange(next)
              close()
            }}
          />
          {selected && !required && (
            <button type="button" onClick={() => { onChange(''); close() }}>Clear date</button>
          )}
        </div>
      )}
      {error && <p id="registration-deadline-error" className={styles.fieldError}>{error}</p>}
    </div>
  )
}

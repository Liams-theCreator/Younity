import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { EventIcon } from './EventUi'
import { dayKey, parseDay } from './schedule'
import styles from './reference-event.module.css'

function moveDay(date: Date, days: number) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}
function moveMonth(date: Date, months: number) {
  const next = new Date(date)
  const day = next.getDate()
  next.setDate(1)
  next.setMonth(next.getMonth() + months)
  next.setDate(Math.min(day, new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()))
  return next
}
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export default function EventCalendar({ anchor, selected, rangeEnd, max, instruction, disabled, focusOnOpen, onSelect }: {
  anchor: string
  selected: string
  rangeEnd?: string
  max?: string
  instruction?: string
  disabled: boolean
  focusOnOpen?: boolean
  onSelect: (date: Date) => void
}) {
  const [today] = useState(() => new Date())
  const [focused, setFocused] = useState(() => parseDay(anchor) ?? today)
  const root = useRef<HTMLDivElement>(null)
  const focusRequest = useRef<string | null>(focusOnOpen ? dayKey(focused) : null)
  useEffect(() => {
    if (!focusRequest.current) return
    root.current?.querySelector<HTMLButtonElement>(`[data-day="${focusRequest.current}"]`)?.focus()
    focusRequest.current = null
  }, [focused])
  const first = new Date(focused.getFullYear(), focused.getMonth(), 1, 12)
  const offset = (first.getDay() + 6) % 7
  const firstCell = moveDay(first, -offset)
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const rows = Math.ceil((offset + last) / 7)
  function navigate(event: KeyboardEvent<HTMLButtonElement>, date: Date) {
    let next: Date | undefined
    const day = (date.getDay() + 6) % 7
    switch (event.key) {
      case 'ArrowLeft':
        next = moveDay(date, -1)
        break
      case 'ArrowRight':
        next = moveDay(date, 1)
        break
      case 'ArrowUp':
        next = moveDay(date, -7)
        break
      case 'ArrowDown':
        next = moveDay(date, 7)
        break
      case 'Home':
        next = moveDay(date, -day)
        break
      case 'End':
        next = moveDay(date, 6 - day)
        break
      case 'PageUp':
        next = moveMonth(date, event.shiftKey ? -12 : -1)
        break
      case 'PageDown':
        next = moveMonth(date, event.shiftKey ? 12 : 1)
        break
    }
    if (next) {
      event.preventDefault()
      if (max && dayKey(next) > max) return
      setFocused(next)
      focusRequest.current = dayKey(next)
    }
  }
  return (
    <div ref={root} className={styles.calendar}>
      <div className={styles.monthHeading}>
        <strong aria-live="polite">
          {focused.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
        </strong>
        <div>
          <button
            type="button"
            aria-label="Previous calendar month"
            disabled={disabled}
            onClick={() => setFocused(moveMonth(focused, -1))}
          >
            <EventIcon name="chevron_left" />
          </button>
          <button
            type="button"
            aria-label="Next calendar month"
            disabled={disabled || Boolean(max && dayKey(moveMonth(first, 1)) > max)}
            onClick={() => setFocused(moveMonth(focused, 1))}
          >
            <EventIcon name="chevron_right" />
          </button>
        </div>
      </div>
      {instruction && <p className={styles.hint} aria-live="polite">{instruction}</p>}
      <table
        role="grid"
        className={styles.calendarGrid}
        aria-label={focused.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
      >
        <thead>
          <tr>
            {weekdays.map((day) => (
              <th key={day} scope="col" aria-label={day}>
                {day.slice(0, 2)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, week) => (
            <tr key={week}>
              {Array.from({ length: 7 }, (_, day) => {
                const date = moveDay(firstCell, week * 7 + day)
                const key = dayKey(date)
                const endpoint = key === selected || key === rangeEnd
                const inRange = key > selected && Boolean(rangeEnd && key < rangeEnd)
                return (
                  <td key={key} role="gridcell" aria-selected={endpoint || inRange}>
                    <button
                      type="button"
                      disabled={disabled || Boolean(max && key > max)}
                      data-day={key}
                      data-selected={endpoint}
                      data-in-range={inRange}
                      data-other-month={date.getMonth() !== focused.getMonth()}
                      aria-label={date.toLocaleDateString('en-GB', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                      aria-current={key === dayKey(today) ? 'date' : undefined}
                      tabIndex={key === dayKey(focused) ? 0 : -1}
                      onKeyDown={(event) => navigate(event, date)}
                      onClick={() => { setFocused(date); onSelect(date) }}
                    >
                      {date.getDate()}
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

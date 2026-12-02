import type { Ref } from 'react'
import { EventIcon } from './EventUi'
import styles from './events.module.css'

type Props = {
  title: string
  message: string
  dismissLabel: string
  onDismiss: () => void
  feedbackRef?: Ref<HTMLDivElement>
}

export default function EventSuccessCard({ title, message, dismissLabel, onDismiss, feedbackRef }: Props) {
  return (
    <div className={styles.successCard}>
      <span className={styles.successIcon}>
        <EventIcon name="check" />
      </span>
      <div className={styles.successMessage} role="status" ref={feedbackRef} tabIndex={feedbackRef ? -1 : undefined}>
        <strong>{title}</strong>
        <p>{message}</p>
      </div>
      <button type="button" className={styles.dismissSuccess} aria-label={dismissLabel} onClick={onDismiss}>
        <EventIcon name="close" />
      </button>
    </div>
  )
}

import styles from './YounityLogo.module.css'

export default function YounityLogo({
  onDark = false,
  wordmarkClassName,
}: {
  onDark?: boolean
  wordmarkClassName?: string
}) {
  return (
    <span className={styles.logo} data-on-dark={onDark} role="img" aria-label="Younity">
      <img className={styles.mark} src="/younity-mark.webp" alt="" />
      <span className={wordmarkClassName}>
        <img className={styles.wordmark} src="/younity-wordmark.webp" alt="" />
      </span>
    </span>
  )
}

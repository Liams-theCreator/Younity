import { useState } from 'react'
import ReferenceIcon from '../components/ReferenceIcon'
import styles from './studentSocial.module.css'

export default function StudentAvatar({ url, label }: { url?: string | null; label: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <span className={styles.avatar} role="img" aria-label={label}>
      {url && url !== failed
        ? <img src={url} alt="" onError={() => setFailed(url)} />
        : <ReferenceIcon name="person" />}
    </span>
  )
}

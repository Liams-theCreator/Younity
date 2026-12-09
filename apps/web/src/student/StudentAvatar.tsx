import { useState } from 'react'
import ReferenceIcon from '../components/ReferenceIcon'
import styles from './studentSocial.module.css'

export default function StudentAvatar({ url, label, className = styles.avatar }: { url?: string | null; label: string; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  return (
    <span className={className} role="img" aria-label={label}>
      {url && url !== failed
        ? <img src={url} alt="" onError={() => setFailed(url)} />
        : <ReferenceIcon name="person" />}
    </span>
  )
}

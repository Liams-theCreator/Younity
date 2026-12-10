import { useState } from 'react'
import { EventIcon } from './EventUi'
import styles from './events.module.css'

export default function EventCardArtwork({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false)

  return (
    <div className={styles.draftArtwork}>
      {url && !failed ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className={styles.draftPlaceholder} aria-hidden="true">
          <EventIcon name="image" />
          <span>{failed ? 'Artwork unavailable' : 'No artwork'}</span>
        </div>
      )}
    </div>
  )
}

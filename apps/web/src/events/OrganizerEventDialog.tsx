import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import ReferenceIcon from '../components/ReferenceIcon'
import { EventUiError, type CheckInResult, type DraftSummary, type EventServices } from './model'
import styles from './events.module.css'

type Props = {
  event: DraftSummary
  action: 'delete' | 'scan'
  service: EventServices
  onClose: () => void
  onDeleted: () => void
}

type ScanState = 'idle' | 'starting' | 'scanning' | 'submitting' | 'permission' | 'camera' |
  'invalid' | 'restricted' | 'failed' | CheckInResult['result']

const scanResults = {
  CHECKED_IN: { title: 'Ticket accepted.', icon: 'check_circle', tone: 'accepted' },
  ALREADY_CHECKED_IN: { title: 'Already checked in.', icon: 'history', tone: 'duplicate' },
  invalid: { title: 'Invalid ticket.', icon: 'cancel', tone: 'error' },
  restricted: { title: 'Ticket could not be checked in.', icon: 'lock', tone: 'error' },
  failed: { title: 'Check-in not confirmed.', icon: 'cloud_off', tone: 'error' },
  permission: { title: 'Camera access needed.', icon: 'videocam_off', tone: 'error' },
  camera: { title: 'Camera unavailable.', icon: 'videocam_off', tone: 'error' },
} as const

export default function OrganizerEventDialog({ event, action, service, onClose, onDeleted }: Props) {
  const { requestProtected } = useAuth()
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const operation = useRef<AbortController | null>(null)
  const token = useRef<string | null>(null)
  const [scan, setScan] = useState<ScanState>('idle')
  const [message, setMessage] = useState('')
  const [deleting, setDeleting] = useState(false)
  const name = event.title.trim() || 'Untitled event'

  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => {
      operation.current?.abort()
      token.current = null
      element?.close()
    }
  }, [])

  function close() {
    dialog.current?.close()
    onClose()
  }

  async function submitScan(value: string, controller: AbortController) {
    token.current = value
    setScan('submitting')
    setMessage('')
    try {
      const result = await service.checkIn!(event.id, value, { request: requestProtected, signal: controller.signal })
      if (controller.signal.aborted) return
      token.current = null
      setScan(result.result)
      setMessage(new Date(result.checkedInAt).toLocaleString())
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof EventUiError && error.kind !== 'unavailable') {
        token.current = null
        setScan(error.kind === 'invalid-ticket' || error.kind === 'validation' ? 'invalid' : 'restricted')
        setMessage(error.message)
      } else {
        setScan('failed')
        setMessage('Check-in could not be confirmed. Retry this ticket or scan another one.')
      }
    } finally {
      if (operation.current === controller) operation.current = null
    }
  }

  async function startCamera() {
    if (operation.current || !service.checkIn) return
    const controller = new AbortController()
    operation.current = controller
    token.current = null
    setScan('starting')
    setMessage('')
    let stream: MediaStream | undefined
    let frame = 0
    const preview = video.current
    function stop() {
      cancelAnimationFrame(frame)
      stream?.getTracks().forEach(track => track.stop())
      if (preview && preview.srcObject === stream) preview.srcObject = null
    }
    controller.signal.addEventListener('abort', stop, { once: true })
    function cameraFailed(error?: unknown) {
      stop()
      if (operation.current === controller) operation.current = null
      if (controller.signal.aborted) return
      const denied = error instanceof DOMException && error.name === 'NotAllowedError'
      setScan(denied ? 'permission' : 'camera')
      setMessage(denied
        ? 'Camera permission denied. Allow camera access in your browser settings and try again.'
        : 'Camera unavailable. Open this page over HTTPS and check that your camera is available.')
    }
    try {
      if (!preview || !navigator.mediaDevices?.getUserMedia) throw new Error('Camera unavailable')
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      if (controller.signal.aborted) {
        stop()
        return
      }
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => cameraFailed(), { once: true })
      }
      preview.srcObject = stream
      await preview.play()
      const { default: decode } = await import('jsqr')
      if (controller.signal.aborted || operation.current !== controller) return
      const canvas = document.createElement('canvas')
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('Camera frame unavailable')
      setScan('scanning')
      let lastFrame = -Infinity
      function readFrame(now: number) {
        if (!preview || !context || controller.signal.aborted) return
        try {
          if (now - lastFrame >= 100 && preview.readyState >= 2 && preview.videoWidth) {
            lastFrame = now
            const scale = Math.min(1, 960 / Math.max(preview.videoWidth, preview.videoHeight))
            canvas.width = Math.round(preview.videoWidth * scale)
            canvas.height = Math.round(preview.videoHeight * scale)
            context.drawImage(preview, 0, 0, canvas.width, canvas.height)
            const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
            const qr = decode(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'dontInvert' })
            if (qr?.data) {
              stop()
              void submitScan(qr.data, controller)
              return
            }
          }
          frame = requestAnimationFrame(readFrame)
        } catch (error) {
          cameraFailed(error)
        }
      }
      frame = requestAnimationFrame(readFrame)
    } catch (error) {
      cameraFailed(error)
    }
  }

  function retryTicket() {
    if (!token.current || operation.current) return
    const controller = new AbortController()
    operation.current = controller
    void submitScan(token.current, controller)
  }

  async function remove() {
    if (operation.current || !service.deleteEvent) return
    const controller = new AbortController()
    operation.current = controller
    setDeleting(true)
    setMessage('')
    try {
      await service.deleteEvent(event.id, { request: requestProtected, signal: controller.signal })
      if (!controller.signal.aborted) {
        dialog.current?.close()
        onDeleted()
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessage(error instanceof EventUiError ? error.message : 'Deletion could not be confirmed. Refresh My Events to check its status.')
      }
    } finally {
      operation.current = null
      if (!controller.signal.aborted) setDeleting(false)
    }
  }

  const scanResult = scan in scanResults ? scanResults[scan as keyof typeof scanResults] : null
  const resultDetail = scan === 'CHECKED_IN' ? `Checked in at ${message}.`
    : scan === 'ALREADY_CHECKED_IN' ? `First checked in at ${message}.` : message
  const resultCard = scanResult && (
    <div className={`${styles.successCard} ${styles.scanResult}`} data-tone={scanResult.tone}
      role={scanResult.tone === 'error' ? 'alert' : undefined}>
      <span className={styles.successIcon}><ReferenceIcon name={scanResult.icon} /></span>
      <div className={styles.successMessage}>
        <strong>{scanResult.title}</strong>
        <p>{resultDetail}</p>
      </div>
    </div>
  )
  const cameraActive = scan === 'starting' || scan === 'scanning'
  return (
    <dialog
      ref={dialog}
      className={styles.eventDialog}
      aria-labelledby="organizer-event-dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!deleting) close()
      }}
    >
      <h2 id="organizer-event-dialog-title">{action === 'delete' ? 'Delete event?' : 'Scan tickets'}</h2>
      <p>{name}</p>
      {action === 'delete' ? (
        <>
          <p>This permanently deletes the draft.</p>
          {message && <p role="alert">{message}</p>}
          <div className={styles.eventActions}>
            <button type="button" onClick={close} disabled={deleting}>Keep event</button>
            <button className={styles.dangerAction} type="button" onClick={() => void remove()} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete draft'}
            </button>
          </div>
        </>
      ) : (
        <>
          <video ref={video} hidden={scan !== 'scanning'} muted playsInline aria-label="Camera preview" />
          <div role="status">
            {scan === 'idle' && 'Point the camera at a participant’s ticket QR code.'}
            {scan === 'starting' && 'Starting camera…'}
            {scan === 'scanning' && 'Position the QR code inside the camera preview.'}
            {scan === 'submitting' && 'Checking ticket…'}
            {scanResult?.tone !== 'error' && resultCard}
          </div>
          {scanResult?.tone === 'error' && resultCard}
          <div className={styles.eventActions}>
            <button type="button" onClick={close}>Close scanner</button>
            {!cameraActive && scan !== 'submitting' && (
              <button type="button" className={styles.primaryLink} onClick={() => void startCamera()}>
                {scan === 'idle' ? 'Start camera' : scan === 'permission' || scan === 'camera' ? 'Retry camera' : 'Scan another ticket'}
              </button>
            )}
            {scan === 'failed' && <button type="button" onClick={retryTicket}>Retry check-in</button>}
          </div>
        </>
      )}
    </dialog>
  )
}

import { useId, useRef } from 'react'
import { proofAccept, proofSelectionError } from '../organizer/proof'
import ReferenceIcon from './ReferenceIcon'

export default function OrganizerProofField({
  file, onChange, savedName, disabled, onRemoveSaved, contentError,
}: {
  file: File | null
  onChange: (file: File | null) => void
  savedName?: string
  disabled?: boolean
  onRemoveSaved?: () => void
  contentError?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const hint = useId()
  const error = proofSelectionError(file) || contentError

  function select(next: File | undefined) {
    if (!next || disabled) return
    onChange(next)
    if (input.current) input.current.value = ''
  }

  return (
    <div
      className="document-dropzone"
      role="group"
      aria-label="Upload affiliation document"
      onClick={(event) => {
        if (disabled || (event.target instanceof Element && event.target.closest('button, input'))) return
        input.current?.click()
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        select(event.dataTransfer.files[0])
      }}
    >
      <span className="document-icon"><ReferenceIcon name="upload_file" /></span>
      <p>Drop an affiliation or authorization document here</p>
      <p className="document-browse-line">
        or{' '}
        <button className="document-browse" type="button" disabled={disabled} onClick={() => input.current?.click()}>
          {file || savedName ? 'Replace document' : 'Browse files'}
        </button>
      </p>
      <input
        ref={input}
        type="file"
        hidden
        disabled={disabled}
        accept={proofAccept}
        aria-label="Affiliation or authorization document"
        aria-describedby={error ? `${hint} ${hint}-error` : hint}
        aria-invalid={Boolean(error)}
        onChange={(event) => select(event.currentTarget.files?.[0])}
      />
      <p className="document-note" id={hint}>PDF, PNG, or JPEG up to 10 MB.</p>
      {savedName && (
        <div className="document-selection">
          <span>Saved proof: {savedName}</span>
          {onRemoveSaved && !file && (
            <button className="secondary" type="button" disabled={disabled} onClick={onRemoveSaved}>Remove saved proof</button>
          )}
        </div>
      )}
      {file && (
        <div className="document-selection" aria-live="polite">
          <span>Selected: {file.name}</span>
          <button className="secondary" type="button" disabled={disabled} onClick={() => onChange(null)}>
            Remove document
          </button>
        </div>
      )}
      {error && <p className="field-error" id={`${hint}-error`} role="alert">{error}</p>}
    </div>
  )
}

import { useState } from 'react'

const STORAGE_KEY = 'family-tree-note-invite-dismissed'

export function NoteInvite({ onSend }: { onSend: () => void }) {
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })

  if (hidden) return null

  const dismiss = () => {
    try {
      sessionStorage.setItem(STORAGE_KEY, '1')
    } catch {
      /* ignore quota or private-mode failures */
    }
    setHidden(true)
  }

  return (
    <div className="note-invite" role="region" aria-label="Send a note">
      <p className="note-invite__copy">Spotted a mistake, know a story, or have an old photo?</p>
      <button type="button" className="note-invite__send" onClick={onSend}>
        Send a note
      </button>
      <button type="button" className="note-invite__dismiss" onClick={dismiss} aria-label="Dismiss">
        <span aria-hidden="true">×</span>
      </button>
    </div>
  )
}

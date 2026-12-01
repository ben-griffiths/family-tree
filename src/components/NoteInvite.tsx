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
        <svg className="note-invite__send-icon" viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
          <path
            d="M4.5 4.5h11v8.2h-3.6L8.2 15.6v-2.9H4.5V4.5Z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path d="M7 8h6M7 10.2h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        Send a note
      </button>
      <button type="button" className="note-invite__dismiss" onClick={dismiss} aria-label="Dismiss">
        <span aria-hidden="true">×</span>
      </button>
    </div>
  )
}

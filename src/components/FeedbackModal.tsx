import { useEffect, useId, useRef, useState } from 'react'

export function buildFeedbackMessage(about: string, details: string) {
  const who = about.trim()
  const subject = who ? `Family tree note: ${who}` : 'Family tree note'
  return { subject, body: details }
}

export function mailtoHref(email: string, subject: string, body: string) {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function clipboardText(email: string, body: string) {
  const text = body.trim()
  return text ? `${email}\n\n${text}` : email
}

export function FeedbackModal({
  email,
  initialAbout,
  onClose,
}: {
  email: string
  initialAbout: string
  onClose: () => void
}) {
  const titleId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const [details, setDetails] = useState('')
  const [copied, setCopied] = useState(false)
  const about = initialAbout.trim()
  const { subject, body } = buildFeedbackMessage(about, details)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    const t = window.setTimeout(() => textRef.current?.focus(), 20)
    const onCancel = (e: Event) => {
      e.preventDefault()
      onClose()
    }
    d.addEventListener('cancel', onCancel)
    return () => {
      window.clearTimeout(t)
      d.removeEventListener('cancel', onCancel)
    }
  }, [onClose])

  const openMail = () => {
    window.location.href = mailtoHref(email, subject, body)
  }

  const copyAll = async () => {
    const text = clipboardText(email, body)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.left = '-9999px'
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    setCopied(true)
    window.setTimeout(() => setCopied(false), 2000)
  }

  return (
    <dialog
      ref={ref}
      className="feedback"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <form
        className="feedback__sheet"
        onSubmit={(e) => {
          e.preventDefault()
          openMail()
        }}
      >
        <header className="feedback__head">
          <div>
            <h2 id={titleId}>Send a note</h2>
            {about ? <p className="feedback__about">About {about}</p> : null}
          </div>
          <button type="button" className="icon-btn feedback__close" onClick={onClose} aria-label="Close">
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className="feedback__body">
          <label className="feedback__field">
            <span className="visually-hidden">Your note</span>
            <textarea
              ref={textRef}
              rows={7}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Spotted a mistake, know a story, or want to share a photo? Just jot it down..."
            />
          </label>
        </div>

        <footer className="feedback__foot">
          <div className="feedback__actions">
            <button type="submit" className="btn btn--primary">
              Send
            </button>
            <button type="button" className="feedback__copy" onClick={() => void copyAll()}>
              {copied ? 'Copied' : 'Copy instead'}
            </button>
          </div>
          <p className="feedback__note">You can attach photos once your email opens.</p>
        </footer>
      </form>
    </dialog>
  )
}

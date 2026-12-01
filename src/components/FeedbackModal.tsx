import { useEffect, useId, useRef, useState } from 'react'

export const FEEDBACK_TYPES = [
  'Correction',
  'Missing info',
  'Share a photo',
  'Story or memory',
  'Other',
] as const

export type FeedbackType = (typeof FEEDBACK_TYPES)[number]

const GENERAL = 'General / whole tree'

export interface FeedbackDraft {
  about: string
}

function isGeneral(about: string) {
  const t = about.trim()
  return t === '' || t.toLowerCase() === GENERAL.toLowerCase()
}

export function buildFeedbackMessage(input: {
  about: string
  type: FeedbackType
  from: string
  details: string
}) {
  const about = isGeneral(input.about) ? GENERAL : input.about.trim()
  const subject = about === GENERAL ? `[Family Tree] ${input.type}` : `[Family Tree] ${input.type}: ${about}`
  const lines = [
    input.from.trim() ? `From: ${input.from.trim()}` : 'From: (not given)',
    `About: ${about}`,
    `Type: ${input.type}`,
    '',
    input.details.trim() || '(No details written.)',
  ]
  return { subject, body: lines.join('\n') }
}

export function mailtoHref(email: string, subject: string, body: string) {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}

export function clipboardText(email: string, subject: string, body: string) {
  return `To: ${email}\nSubject: ${subject}\n\n${body}\n`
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
  const firstRef = useRef<HTMLInputElement>(null)
  const [about, setAbout] = useState(initialAbout)
  const [type, setType] = useState<FeedbackType>('Correction')
  const [from, setFrom] = useState('')
  const [details, setDetails] = useState('')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    const t = window.setTimeout(() => firstRef.current?.focus(), 20)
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

  const { subject, body } = buildFeedbackMessage({ about, type, from, details })

  const openMail = () => {
    window.location.href = mailtoHref(email, subject, body)
  }

  const copyAll = async () => {
    const text = clipboardText(email, subject, body)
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
          <h2 id={titleId}>Send feedback</h2>
          <button type="button" className="icon-btn feedback__close" onClick={onClose} aria-label="Close feedback">
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <div className="feedback__body">
          <p className="feedback__lede">
            Corrections, missing details, stories and photographs all help the family tree. A message will open in your
            email app, addressed to Family Historian.
          </p>

          <label className="feedback__field">
            <span>About</span>
            <input
              ref={firstRef}
              type="text"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder={GENERAL}
              autoComplete="off"
            />
          </label>
          <button
            type="button"
            className="linkish feedback__general"
            onClick={() => setAbout(GENERAL)}
          >
            Use “{GENERAL}”
          </button>

          <fieldset className="feedback__types">
            <legend>Type</legend>
            <div className="feedback__pills">
              {FEEDBACK_TYPES.map((t) => (
                <label key={t} className={type === t ? 'is-on' : undefined}>
                  <input
                    type="radio"
                    name="feedback-type"
                    value={t}
                    checked={type === t}
                    onChange={() => setType(t)}
                  />
                  {t}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="feedback__field">
            <span>Your name <em>(optional)</em></span>
            <input
              type="text"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              placeholder="For example, Uncle Pete or Mum"
              autoComplete="name"
            />
          </label>

          <label className="feedback__field">
            <span>Details</span>
            <textarea
              rows={6}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="What should be added, changed, or remembered?"
            />
          </label>

          <p className="feedback__note">Photos welcome — you can attach them right in the email that opens.</p>
        </div>

        <footer className="feedback__foot">
          <button type="submit" className="btn btn--primary">
            Open in email app
          </button>
          <button type="button" className="btn" onClick={() => void copyAll()}>
            {copied ? 'Copied!' : 'Copy message & address'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

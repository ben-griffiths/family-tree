import { useEffect, useRef, useState, type FormEvent } from 'react'
import { SITE_TITLE } from '../site'

interface Props {
  busy?: boolean
  error: string | null
  onUnlock: (password: string, remember: boolean) => Promise<void>
}

export function PasswordGate({ busy, error, onUnlock }: Props) {
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [pending, setPending] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!password || pending || busy) return
    setPending(true)
    try {
      await onUnlock(password, remember)
    } finally {
      setPending(false)
    }
  }

  const working = pending || !!busy

  return (
    <main className="gate">
      <div className="gate__plate">
        <div className="gate__mark" aria-hidden="true">
          G
        </div>
        <p className="gate__kicker">A private family atlas</p>
        <h1>{SITE_TITLE} is locked</h1>
        <p className="gate__lead">Enter the password to open it on this device.</p>
        <form className="gate__form" onSubmit={submit}>
          <label htmlFor="family-tree-password">Password</label>
          <input
            ref={inputRef}
            id="family-tree-password"
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={working}
            required
          />
          <label className="gate__remember">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              disabled={working}
            />
            <span>
              Remember on this device
              <small>Stores an unlock key in this browser, not the password itself.</small>
            </span>
          </label>
          {error ? (
            <p className="gate__error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={working || !password}>
            {working ? 'Unlocking…' : 'Open the tree'}
          </button>
        </form>
      </div>
    </main>
  )
}

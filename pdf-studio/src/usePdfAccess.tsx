import { useState } from 'react'
import type { AccessMode, RequestAccess } from './pdf'

type Access = {
  name: string
  mode: AccessMode
  resolve: (password: string | null) => void
}

export function usePdfAccess() {
  const [access, setAccess] = useState<Access | null>(null)
  const request: RequestAccess = (name, mode) =>
    new Promise(resolve => setAccess({ name, mode, resolve }))

  function finish(password: string | null) {
    access?.resolve(password)
    setAccess(null)
  }

  const dialog = access && (
    <dialog
      className="pdf-access"
      ref={element => { element?.showModal() }}
      aria-labelledby="access-title"
      onCancel={() => finish(null)}
    >
      <form onSubmit={event => {
        event.preventDefault()
        const password = new FormData(event.currentTarget).get('password')
        finish(String(password ?? ''))
      }}>
        <h2 id="access-title">Encrypted PDF</h2>
        <strong>{access.name}</strong>
        <p>
          Only continue if you have permission to modify this document.
          It stays in your browser. Exported copies will be unencrypted.
        </p>
        {access.mode === 'retry' && <p role="alert">Incorrect password. Try again.</p>}
        {access.mode !== 'confirm' && (
          <label>
            PDF password
            <input type="password" name="password" autoComplete="off" autoFocus required />
          </label>
        )}
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={() => finish(null)}>Cancel</button>
          <button type="submit" className="primary">Open PDF</button>
        </div>
      </form>
    </dialog>
  )

  return { request, dialog }
}

import { useState } from 'react'
import type { RequestAccess } from './pdf'

type Access = {
  name: string
  mode: Parameters<RequestAccess>[1]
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
      className="text-edit-dialog pdf-access"
      ref={element => { element?.showModal() }}
      aria-labelledby="access-title"
      onCancel={() => finish(null)}
    >
      <form onSubmit={event => {
        event.preventDefault()
        const password = new FormData(event.currentTarget).get('password')
        finish(String(password ?? ''))
      }}>
        <h3 id="access-title">Encrypted PDF</h3>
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
        <div className="text-edit-actions">
          <button type="button" className="editor-button" onClick={() => finish(null)}>Cancel</button>
          <button type="submit" className="apply-edit-button">Open PDF</button>
        </div>
      </form>
    </dialog>
  )

  return { request, dialog }
}

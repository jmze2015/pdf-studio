import { useRef, useState, type ReactNode } from 'react'
import {
  ArrowRight, CircleHelp, FilePenLine, Files, Layers, LoaderCircle,
  LockKeyhole, Plus, ShieldCheck, X,
} from 'lucide-react'
import { createSample } from './sample'

type Workspace = 'organize' | 'edit'

export function StudioHeader({ workspace, onChange, busy }: {
  workspace: Workspace
  onChange: (workspace: Workspace) => void
  busy: boolean
}) {
  const help = useRef<HTMLDialogElement>(null)
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}studio.svg`} alt="" width="36" height="36" />
          PDF Studio
        </div>
        <nav aria-label="Workspace">
          <button disabled={busy} aria-pressed={workspace === 'organize'} onClick={() => onChange('organize')}>
            <Layers /> Organize &amp; Combine
          </button>
          <button disabled={busy} aria-pressed={workspace === 'edit'} onClick={() => onChange('edit')}>
            <FilePenLine /> Edit PDF
          </button>
        </nav>
        <div className="utilities">
          <span><ShieldCheck /> Files stay local</span>
          <button className="icon-button" title="Help" aria-label="Help" onClick={() => help.current?.showModal()}>
            <CircleHelp />
          </button>
        </div>
      </div>
      <dialog ref={help} aria-labelledby="help-heading">
        <div className="dialog-heading">
          <h2 id="help-heading">Using PDF Studio</h2>
          <button className="icon-button" aria-label="Close help" onClick={() => help.current?.close()}><X /></button>
        </div>
        <h3>Organize &amp; Combine</h3>
        <p>Add one or more files. Drag pages to reorder them, or use the arrows under each page.
          On a touch screen, press and hold to drag. Choose Arrange PDF to review the output order before exporting.</p>
        <h3>Edit PDF</h3>
        <p>Double-click or tap text on the page or use Text list to find small fragments.
          Press Enter to apply, Shift + Enter for a line break, or Escape to cancel.
          Save a copy before closing or reloading the tab.</p>
        <p>Only isolated standard WinAnsi text is editable. Original data can remain in the file. Never use this tool for redaction.</p>
        <h3>Privacy</h3>
        <p>Documents and passwords stay in this browser. Only modify files you have permission to use.
          Exports are unencrypted and digital signatures may become invalid.</p>
      </dialog>
    </header>
  )
}

export function FileButton({ onFiles, multiple = false, disabled, className, children }: {
  onFiles: (files: File[]) => void
  multiple?: boolean
  disabled: boolean
  className: string
  children: ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={input} type="file" accept=".pdf,application/pdf" multiple={multiple}
        hidden disabled={disabled} onChange={event => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length) onFiles(files)
        }} />
      <button className={className} disabled={disabled} onClick={() => input.current?.click()}>
        {children}
      </button>
    </>
  )
}

export function DropZone({ onFiles, disabled, children, compact = false }: {
  onFiles: (files: File[]) => void
  disabled: boolean
  children: ReactNode
  compact?: boolean
}) {
  const [over, setOver] = useState(false)
  return (
    <div className={`drop-zone${compact ? ' compact' : ''}${over ? ' over' : ''}`}
      onDragOver={event => {
        event.preventDefault()
        if (!disabled && event.dataTransfer.types.includes('Files')) setOver(true)
      }}
      onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={event => {
        event.preventDefault()
        setOver(false)
        if (!disabled && event.dataTransfer.files.length) onFiles(Array.from(event.dataTransfer.files))
      }}>
      {children}
    </div>
  )
}

export function StartWorkspace({ edit = false, busy, onFiles }: {
  edit?: boolean
  busy: boolean
  onFiles: (files: File[]) => void
}) {
  const [creating, setCreating] = useState(false)
  const disabled = busy || creating
  async function trySample() {
    setCreating(true)
    try {
      onFiles([await createSample()])
    } catch {
      alert('Could not create the sample. Please choose a PDF instead.')
    } finally {
      setCreating(false)
    }
  }

  return (
    <section className="start">
      <h1>{edit ? 'Edit PDF' : 'Organize & Combine'}</h1>
      <p>{edit ? 'Select text on a page, make changes, and save a new copy.'
        : 'Reorder, remove, and combine pages into a single PDF.'}</p>
      <DropZone onFiles={onFiles} disabled={disabled}>
        <img className="paper-art" src={`${import.meta.env.BASE_URL}${edit ? 'edit' : 'organize'}.svg`} alt="" draggable={false} />
        <h2>{edit ? 'Drop a PDF here' : 'Drop your PDFs here'}</h2>
        <span className="browse-hint">or choose {edit ? 'a file' : 'files'} from your device</span>
        <FileButton multiple={!edit} className="primary large" disabled={disabled} onFiles={onFiles}>
          {disabled ? <><LoaderCircle className="spinner" /> Opening…</> :
            edit ? <><FilePenLine /> Open PDF</> : <><Plus /> Add PDFs</>}
        </FileButton>
        <span className="local-note"><LockKeyhole /> Your files stay on your device</span>
      </DropZone>
      <button className="sample" onClick={trySample} disabled={disabled}>
        <Files /> Try a sample PDF <ArrowRight />
      </button>
    </section>
  )
}

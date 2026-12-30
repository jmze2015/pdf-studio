import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { Download, Eye, EyeOff, FolderOpen, List, FileText, Minus, Plus, X } from 'lucide-react'
import { FileButton, StartWorkspace } from '../Studio'
import * as pdfjsLib from 'pdfjs-dist'

import { inspectRuns, rewrite, type Run, type Change } from '../textStreams'
import { preview, loadForExport, openPdf, pdfMessage, thumbnails as renderThumbnails, type RequestAccess } from '../pdf'
import { savePdf } from '../savePdf'

type TextRegion = {
  id: string
  pageNumber: number
  text: string

  run?: Run
  x: number
  y: number
  angle: number
  width: number
  fontSize: number
}

type PageThumbnail = {
  pageNumber: number
  imageUrl: string
}

type TextEdit = Change & { regionId: string }

type EditPageProps = {
  active: boolean
  isSaving: boolean
  setIsSaving: (saving: boolean) => void
  request: RequestAccess
  isLoading: boolean
  setIsLoading: (loading: boolean) => void
}

export default function EditPage({ active, request, isLoading, setIsLoading, isSaving, setIsSaving }: EditPageProps) {
  const [source, setSource] = useState<{
    file: File
    pdf: pdfjsLib.PDFDocumentProxy
    encrypted: boolean
  } | null>(null)
  const file = source?.file
  const pdfDocument = source?.pdf

  useEffect(() => () => { void pdfDocument?.loadingTask.destroy() }, [pdfDocument])

  const [selectedPage, setSelectedPage] =
    useState(1)

  const [thumbnails, setThumbnails] =
    useState<PageThumbnail[]>([])

  const [textRegions, setTextRegions] =
    useState<TextRegion[]>([])

  const [showTextRegions, setShowTextRegions] =
    useState(false)

  const [listView, setListView] = useState(false)
  const opener = useRef<HTMLButtonElement | null>(null)
  const [zoom, setZoom] = useState(1)
  const [available, setAvailable] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)


  const [pageWidth, setPageWidth] =
    useState(0)

  const [pageHeight, setPageHeight] =
    useState(0)

  const [edits, setEdits] =
    useState<TextEdit[]>([])

  const [selectedRegion, setSelectedRegion] =
    useState<TextRegion | null>(null)

  const [editValue, setEditValue] =
    useState('')

  const canvasRef =
    useRef<HTMLCanvasElement | null>(
      null,
    )

  /*
   * Keep this identical to the scale used
   * when rendering the large editor page.
   */
  const editorScale = 1.35

  const closeDocument = () => {
    if (edits.length && !confirm('Close the document and discard the current edits?')) return
    setSource(null)
    setThumbnails([])
    setTextRegions([])
    resetHistory()
  }

  const handleOpenPdf = async (files: File[]) => {
    if (files.length > 1) {
      alert('Open one file at a time in Edit PDF.')
      return
    }
    const selectedFile = files[0]
    if (!selectedFile || isLoading || isSaving) return
    setIsLoading(true)
    try {
      const opened = await openPdf(selectedFile, request)
      if (!opened) return
      let previews: PageThumbnail[]
      // Keep the previous document and edits intact until every preview succeeds.
      try {
        const images = await renderThumbnails(opened.pdf, 240)
        previews = images.map((imageUrl, index) => ({ pageNumber: index + 1, imageUrl }))
      } catch (error) {
        await opened.pdf.loadingTask.destroy()
        throw error
      }
      if (edits.length && !confirm('Opening this PDF will replace your current edits. Continue?')) {
        await opened.pdf.loadingTask.destroy()
        return
      }
      setListView(false)
      setZoom(1)
      setThumbnails(previews)
      setSource(opened)
      setSelectedPage(1)
      setTextRegions([])
      resetHistory()
      setSelectedRegion(null)
      setEditValue('')
    } catch (error) {
      alert(`${selectedFile.name} — ${pdfMessage(error)}`)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    const container = scrollRef.current
    if (!active || !container) return
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width))
    observer.observe(container)
    container.scrollTo(0, 0)
    return () => observer.disconnect()
  }, [active, pdfDocument, selectedPage])

  const [past, setPast] = useState<TextEdit[][]>([])
  const [future, setFuture] = useState<TextEdit[][]>([])
  const [notice, setNotice] = useState('')
  const input = useRef<HTMLTextAreaElement>(null)

  function resetHistory() {
    setPast([])
    setFuture([])
    setEdits([])
    setNotice('')
  }

  function record(next: TextEdit[]) {
    setPast([...past, edits])
    setFuture([])
    setEdits(next)
  }

  function history(redo: boolean) {
    const stack = redo ? future : past
    const next = stack.at(-1)
    if (!next) return
    if (redo) {
      setPast([...past, edits])
      setFuture(future.slice(0,-1))
    } else {
      setFuture([...future, edits])
      setPast(past.slice(0,-1))
    }
    setEdits(next)
    setNotice('')
  }

  useEffect(() => {
    if (!active || selectedRegion) return
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z'
        && !(event.target instanceof HTMLInputElement)) {
        event.preventDefault()
        history(event.shiftKey)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  useLayoutEffect(() => {
    if (selectedRegion) {
      input.current?.focus()
      input.current?.select()
    }
  }, [selectedRegion])

  // Keep hit targets tied to original text even after shortening or deleting it.
  useEffect(() => {
    if (!pdfDocument || !file || !active) return
    let cancelled = false
    async function discover() {
      const page = await pdfDocument!.getPage(selectedPage)
      const viewport = page.getViewport({ scale: editorScale })
      const content = await page.getTextContent()
      const runs = inspectRuns((await loadForExport(file!)).getPage(selectedPage - 1))
      const regions: TextRegion[] = []
      content.items.forEach((item, index) => {
        if (!('str' in item) || !item.str.trim()) return
        const t = pdfjsLib.Util.transform(viewport.transform, item.transform)
        const fontSize = Math.hypot(t[2], t[3])
        const angle = Math.atan2(t[1], t[0])
        const matches = runs.filter(r => r.text === item.str &&
          Math.abs(r.x - item.transform[4]) < .01 && Math.abs(r.y - item.transform[5]) < .01)
        regions.push({
          id: selectedPage + '-' + index, pageNumber: selectedPage, text: item.str,
          x: t[4], y: t[5], angle, width: item.width * viewport.scale,
          fontSize, run: matches.length === 1 ? matches[0] : undefined,
        })
      })
      if (!cancelled) {
        setPageWidth(Math.ceil(viewport.width))
        setPageHeight(Math.ceil(viewport.height))
        setTextRegions(regions)
      }
    }
    discover().catch(error => { if (!cancelled) alert(pdfMessage(error)) })
    return () => { cancelled = true }
  }, [active, pdfDocument, file, selectedPage])

  useEffect(() => {
    if (!active || !file || !pdfDocument) return
    let cancelled = false
    let task: pdfjsLib.RenderTask | undefined
    async function draw() {
      const changes: Change[] = edits.filter(e => e.pageNumber === selectedPage && e.regionId !== selectedRegion?.id)
      if (selectedRegion?.run) changes.push({ pageNumber: selectedPage, run: selectedRegion.run, replacementText: '' })
      const copy = changes.length ? await preview(new File([
        await rewrite(file!, changes, selectedPage) as BlobPart,
      ], 'preview.pdf')) : undefined
      try {
        if (cancelled) return
        const page = await (copy ?? pdfDocument!).getPage(copy ? 1 : selectedPage)
        if (cancelled) return
        const viewport = page.getViewport({ scale: editorScale * Math.max(1, zoom) })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        task = page.render({ canvas, viewport })
        await task.promise
        const target = canvasRef.current
        if (!cancelled && target) {
          target.width = canvas.width
          target.height = canvas.height
          target.getContext('2d')?.drawImage(canvas, 0, 0)
          target.dataset.render = String(Number(target.dataset.render ?? 0) + 1)
        }
      } finally {
        await copy?.loadingTask.destroy()
      }
    }
    draw().catch(error => { if (!cancelled) setNotice(pdfMessage(error)) })
    return () => { cancelled = true; task?.cancel() }
  }, [active, file, pdfDocument, selectedPage, edits, selectedRegion, zoom])

  const findEdit = (id: string) => edits.find(e => e.regionId === id)
  function openTextEditor(region: TextRegion, button: HTMLButtonElement) {
    if (!region.run) {
      setNotice('Read-only text. This font, encoding or page structure cannot be safely rewritten.')
      return
    }
    setNotice('')
    opener.current = button
    setEditValue(findEdit(region.id)?.replacementText ?? region.text)
    setSelectedRegion(region)
  }

  function finish(restore = false) {
    if (!selectedRegion?.run) return
    const { id, text, pageNumber, run } = selectedRegion
    const replacementText = restore ? text : editValue
    if ((findEdit(id)?.replacementText ?? text) !== replacementText) {
      const next = edits.filter(e => e.regionId !== id)
      if (replacementText !== text) {
        try {
          const lines = replacementText.split('\n')
          const wider = lines.some(line => run.font.widthOfTextAtSize(line, run.size) >
            run.font.widthOfTextAtSize(text, run.size))
          if ((wider || lines.length > 1) && !confirm('This text extends beyond the original line and may overlap other content or be clipped. Apply and review?')) {
            input.current?.focus()
            return
          }
        } catch {
          setNotice('The original font cannot display these characters. Change the text or press Escape.')
          input.current?.focus()
          return
        }
        next.push({ regionId: id, pageNumber, run, replacementText })
      }
      record(next)
    }
    setSelectedRegion(null)
    setNotice('')
  }

  const saveEdits = async () => {
    if (!file || !edits.length || isSaving || isLoading) return
    setIsSaving(true)
    try {
      const name = file.name.replace(/\.pdf$/i, '')
      await savePdf(`${name}-edited.pdf`, () => rewrite(file, edits))
    } finally {
      setIsSaving(false)
    }
  }

  function field(region: TextRegion) {
    const font = region.run!.font.fontName
    const lines = editValue.split('\n')
    return <textarea ref={input} aria-label="Replacement" className={listView ? 'list-input' : 'inline-input'}
      wrap="off" value={editValue} onChange={event => setEditValue(event.target.value)}
      style={listView ? undefined : {
        left: region.x, top: region.y, transform: `rotate(${region.angle}rad) translateY(-.96em)`,
        width: Math.max(region.width + 8, ...lines.map(line => line.length * region.fontSize * .68 + 12)),
        height: Math.max(26 / scale, region.fontSize * (lines.length * 1.2 + .15)),
        fontSize: region.fontSize, fontFamily: font.includes('Times') ? 'Times New Roman, serif'
          : font.includes('Courier') ? 'Courier New, monospace' : 'Arial, sans-serif',
        fontWeight: font.includes('Bold') ? 700 : 400,
        fontStyle: /Italic|Oblique/.test(font) ? 'italic' : 'normal', color: region.run?.color,
      }}
      onBlur={() => finish()}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) {
          event.preventDefault()
          if (event.key === 'Escape') {
            setNotice('')
            setSelectedRegion(null)
          } else finish()
          requestAnimationFrame(() => { if (!input.current) opener.current?.focus() })
        }
      }} />
  }

  // Keep the editor state alive when the user visits Organize & Combine.
  if (!active) return null
  const busy = isLoading || isSaving
  if (!pdfDocument) return <StartWorkspace edit busy={busy} onFiles={handleOpenPdf} />

  // Scale the preview and its hit targets together. Export stays in PDF coordinates.
  const scale = (pageWidth && available ? Math.min(1, available / pageWidth) : 1) * zoom

  return (
    <section className="edit-page">
      <header className="workspace-header">
        <div>
          <div className="editor-title">
            <h1>Edit PDF</h1>
            <button className="icon-button" title="Close PDF" aria-label="Close PDF" disabled={busy}
              onClick={closeDocument}><X /></button>
          </div>
          <p className="file-name">{file?.name}
            {source?.encrypted && <small>Exports unencrypted</small>}
          </p>
        </div>
        <div className="actions">
          <span className="edit-counter" role="status">{edits.length} {edits.length === 1 ? 'edit' : 'edits'}</span>
          <FileButton className="secondary" disabled={busy} onFiles={handleOpenPdf}>
            <FolderOpen /> {isLoading ? 'Opening…' : 'Open another PDF'}
          </FileButton>
          <button className="primary" disabled={!edits.length || busy} onClick={saveEdits}>
            <Download /> {isSaving ? 'Saving…' : 'Save PDF'}
          </button>
        </div>
      </header>

      <div className="edit-hints">
        <button disabled={!past.length || !!selectedRegion} onClick={() => history(false)}>Undo</button>
        <button disabled={!future.length || !!selectedRegion} onClick={() => history(true)}>Redo</button>
        {selectedRegion && findEdit(selectedRegion.id) && <button
          onPointerDown={e => e.preventDefault()} onClick={() => finish(true)}>Restore original</button>}
        <span role="status">{notice || (selectedRegion ? 'Enter to apply · Shift+Enter for a new line · Esc to cancel'
          : 'Double-click or tap text to edit · Standard WinAnsi fonts only · Never use for redaction')}</span>
      </div>
      <div className="editor-layout">
        <aside aria-label="Pages">
          <h2>Pages <span>{pdfDocument.numPages}</span></h2>
          <div className="editor-thumbnails">
            {thumbnails.map(({ pageNumber, imageUrl }) => (
              <button key={pageNumber} className="editor-thumbnail"
                aria-current={selectedPage === pageNumber ? 'page' : undefined}
                onClick={() => {
                  if (selectedPage === pageNumber) return
                  setTextRegions([])
                  setSelectedPage(pageNumber)
                }}>
                <img src={imageUrl} alt="" />
                Page {pageNumber}
              </button>
            ))}
          </div>
        </aside>
        <section className="editor-workspace" aria-label="PDF preview">
          <div className="editor-toolbar">
            <span className="text-count" role="status">
              Page {selectedPage} of {pdfDocument.numPages} · {textRegions.length} text areas
            </span>
            <button className="view-mode" onClick={() => setListView(value => !value)}>
              {listView ? <><FileText /> Page view</> : <><List /> Text list</>}
            </button>
            <button className="toggle-text" aria-pressed={showTextRegions} hidden={listView}
              title={showTextRegions ? 'Hide text outlines' : 'Show text outlines'}
              onClick={() => setShowTextRegions(value => !value)}>
              {showTextRegions ? <Eye /> : <EyeOff />} <span>Outlines</span>
            </button>
            <div className="zoom" hidden={listView}>
              <button className="icon-button" aria-label="Zoom out" disabled={zoom <= 0.5}
                onClick={() => setZoom(value => value - 0.25)}><Minus /></button>
              <button onClick={() => setZoom(1)} title="Reset zoom" aria-label={`Reset zoom, currently ${zoom * 100}%`}>
                {zoom * 100}%
              </button>
              <button className="icon-button" aria-label="Zoom in" disabled={zoom >= 3}
                onClick={() => setZoom(value => value + 0.25)}><Plus /></button>
            </div>
          </div>
          {listView && (
            <div className="text-list">
              {textRegions.length === 0 && <p>No selectable text on this page.</p>}
              {textRegions.map(region => {
                const edit = findEdit(region.id)
                return (
                  selectedRegion?.id === region.id ? <div key={region.id}>{field(region)}</div> : <button key={region.id} onClick={event => openTextEditor(region, event.currentTarget)}>
                    <span>{edit ? edit.replacementText || '(Empty)' : region.text}</span>
                    <small>{edit ? 'Edited' : 'Edit'}</small>
                  </button>
                )
              })}
            </div>
          )}
          <div hidden={listView} ref={scrollRef} className="page-stage-scroll" tabIndex={0} aria-label="Page preview" role="region">
            <div className="paper" style={{ width: pageWidth * scale, height: pageHeight * scale }}>
              <div className="page-stage" style={{ width: pageWidth, height: pageHeight, transform: `scale(${scale})` }}>
                <canvas ref={canvasRef} aria-hidden="true" />
                {textRegions.map(region => {
                  const edit = findEdit(region.id)
                  const text = edit?.replacementText ?? region.text
                  const activeRegion = selectedRegion?.id === region.id && !listView
                  const width = Math.max(region.width, 26 / scale)
                  const height = Math.max(region.fontSize * 1.2, 26 / scale)
                  const dx = (width - region.width) / 2
                  const dy = (height - region.fontSize * 1.2) / 2
                  return (
                    <div key={region.id}>
                      <button hidden={!!selectedRegion} title={text} aria-label={`Edit text: ${text || 'empty replacement'}`}
                        className={`text-region ${showTextRegions ? '' : 'hidden-region'}`}
                        style={{ left: region.x, top: region.y, width, height, transformOrigin: '0 0',
                          transform: `rotate(${region.angle}rad) translate(${-dx}px, ${-region.fontSize * .96 - dy}px)` }}
                        onDoubleClick={event => openTextEditor(region, event.currentTarget)}
                        onClick={event => {
                          if (!event.detail || event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'touch')
                            openTextEditor(region, event.currentTarget)
                        }}>
                        <span className="highlight" style={{ inset: `${dy}px ${dx}px` }} />
                      </button>
                      {activeRegion && field(region)}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </section>
      </div>

    </section>
  )
}

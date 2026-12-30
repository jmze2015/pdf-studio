import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { Download, Eye, EyeOff, FolderOpen, List, FileText, Minus, Plus, X } from 'lucide-react'
import { FileButton, StartWorkspace } from '../Studio'
import * as pdfjsLib from 'pdfjs-dist'

import { StandardFonts, rgb } from 'pdf-lib'
import { loadForExport, openPdf, pdfMessage, thumbnails as renderThumbnails, type RequestAccess } from '../pdf'
import { savePdf } from '../savePdf'

type TextRegion = {
  id: string
  pageNumber: number
  text: string

  /*
   * Coordinates used by the browser preview.
   */
  x: number
  y: number
  width: number
  height: number
  fontSize: number

  /*
   * Original PDF coordinates.
   * These are used when exporting.
   */
  pdfX: number
  pdfY: number
  pdfWidth: number
  pdfHeight: number
  pdfFontSize: number
}

type PageThumbnail = {
  pageNumber: number
  imageUrl: string
}

type TextEdit = {
  regionId: string
  pageNumber: number
  originalText: string
  replacementText: string

  x: number
  y: number
  width: number
  height: number
  fontSize: number

  pdfX: number
  pdfY: number
  pdfWidth: number
  pdfHeight: number
  pdfFontSize: number
}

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
    useState(true)

  const [listView, setListView] = useState(false)
  const opener = useRef<HTMLButtonElement | null>(null)
  const [zoom, setZoom] = useState(1)
  const [available, setAvailable] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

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
    setEdits([])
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
      setEdits([])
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

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    if (!selectedRegion) {
      opener.current?.focus()
      opener.current = null
      return
    }
    if (!dialog) return
    dialog.showModal()
    dialog.querySelector('textarea')?.select()
    return () => dialog.close()
  }, [selectedRegion])

  useEffect(() => {
    if (!pdfDocument || !active) return

    let cancelled = false
    let rendering: pdfjsLib.RenderTask | undefined

    const renderSelectedPage =
      async () => {
        const page =
          await pdfDocument.getPage(
            selectedPage,
          )

        const viewport =
          page.getViewport({
            scale: editorScale,
          })

        const canvas =
          canvasRef.current

        if (!canvas || cancelled) return

        const context =
          canvas.getContext('2d')

        if (!context) return

        canvas.width =
          Math.ceil(
            viewport.width,
          )

        canvas.height =
          Math.ceil(
            viewport.height,
          )

        setPageWidth(
          Math.ceil(
            viewport.width,
          ),
        )

        setPageHeight(
          Math.ceil(
            viewport.height,
          ),
        )

        rendering = page.render({
          canvas,
          canvasContext: context,
          viewport,
        })
        await rendering.promise

        const textContent =
          await page.getTextContent()

        const regions:
          TextRegion[] = []

        textContent.items.forEach(
          (item, index) => {
            if (!('str' in item)) {
              return
            }

            if (!item.str.trim()) {
              return
            }

            /*
             * Browser coordinates.
             */
            const transform =
              pdfjsLib.Util.transform(
                viewport.transform,
                item.transform,
              )

            const x =
              transform[4]

            const fontSize =
              Math.sqrt(
                transform[2] *
                  transform[2] +
                  transform[3] *
                    transform[3],
              )

            const height =
              Math.max(
                fontSize,
                4,
              )

            const y =
              transform[5] -
              height

            const width =
              Math.max(
                item.width *
                  editorScale,
                2,
              )

            /*
             * Original PDF coordinates.
             *
             * item.transform[4] and [5]
             * give us the text origin in
             * PDF-space coordinates.
             */
            const pdfX =
              item.transform[4]

            const pdfY =
              item.transform[5]

            const pdfFontSize =
              Math.sqrt(
                item.transform[2] *
                  item.transform[2] +
                  item.transform[3] *
                    item.transform[3],
              )

            const pdfHeight =
              Math.max(
                pdfFontSize,
                1,
              )

            const pdfWidth =
              Math.max(
                item.width,
                1,
              )

            regions.push({
              id:
                `${selectedPage}-${index}`,

              pageNumber:
                selectedPage,

              text: item.str,

              x,
              y,
              width,
              height,
              fontSize,

              pdfX,
              pdfY,
              pdfWidth,
              pdfHeight,
              pdfFontSize,
            })
          },
        )

        if (!cancelled) {
          setTextRegions(
            regions,
          )
        }
      }

    renderSelectedPage().catch(error => {
      if (!cancelled) alert(pdfMessage(error))
    })

    return () => {
      cancelled = true
      rendering?.cancel()
    }
  }, [active, pdfDocument, selectedPage])

  const findEdit = (
    regionId: string,
  ) => {
    return edits.find(
      (edit) =>
        edit.regionId ===
        regionId,
    )
  }

  const openTextEditor = (region: TextRegion, button: HTMLButtonElement) => {
    opener.current = button
    const existingEdit =
      findEdit(region.id)

    setSelectedRegion(
      region,
    )

    setEditValue(
      existingEdit
        ? existingEdit.replacementText
        : region.text,
    )
  }

  const cancelTextEdit = () => {
    setSelectedRegion(null)
    setEditValue('')
  }

  const applyTextEdit = () => {
    if (!selectedRegion) {
      return
    }

    const replacement =
      editValue

    const newEdit: TextEdit = {
      regionId:
        selectedRegion.id,

      pageNumber:
        selectedRegion.pageNumber,

      originalText:
        selectedRegion.text,

      replacementText:
        replacement,

      x: selectedRegion.x,
      y: selectedRegion.y,
      width:
        selectedRegion.width,
      height:
        selectedRegion.height,
      fontSize:
        selectedRegion.fontSize,

      pdfX:
        selectedRegion.pdfX,
      pdfY:
        selectedRegion.pdfY,
      pdfWidth:
        selectedRegion.pdfWidth,
      pdfHeight:
        selectedRegion.pdfHeight,
      pdfFontSize:
        selectedRegion.pdfFontSize,
    }

    setEdits(
      (current) => {
        const withoutOld =
          current.filter(
            (edit) =>
              edit.regionId !==
              newEdit.regionId,
          )

        /*
         * If the user changes the text
         * back to exactly what it was,
         * remove the edit.
         */
        if (
          replacement ===
          selectedRegion.text
        ) {
          return withoutOld
        }

        return [
          ...withoutOld,
          newEdit,
        ]
      },
    )

    setSelectedRegion(null)
    setEditValue('')
  }

  const removeEdit = (
    regionId: string,
  ) => {
    setEdits(
      (current) =>
        current.filter(
          (edit) =>
            edit.regionId !==
            regionId,
        ),
    )

    setSelectedRegion(null)
    setEditValue('')
  }

  const saveEdits = async () => {
    if (!file || !edits.length || isSaving || isLoading) return
    setIsSaving(true)
    try {
      const name = file.name.replace(/\.pdf$/i, '')
      await savePdf(`${name}-edited.pdf`, async () => {
        const outputPdf = await loadForExport(file)

        /*
         * Helvetica is our first-pass
         * replacement font.
         *
         * Later we'll improve this by
         * matching the source font.
         */
        const replacementFont =
          await outputPdf.embedFont(
            StandardFonts.Helvetica,
          )

        for (
          let pageIndex = 0;
          pageIndex <
          outputPdf.getPageCount();
          pageIndex++
        ) {
          const pageNumber =
            pageIndex + 1

          const page =
            outputPdf.getPage(
              pageIndex,
            )

          const pageEdits =
            edits.filter(
              (edit) =>
                edit.pageNumber ===
                pageNumber,
            )

          for (
            const edit
            of pageEdits
          ) {
            /*
             * Cover the old text.
             *
             * The extra padding helps
             * hide antialiased edges.
             */
            const padding = 1.5

            page.drawRectangle({
              x:
                edit.pdfX -
                padding,

              y:
                edit.pdfY -
                padding,

              width:
                edit.pdfWidth +
                padding * 2,

              height:
                edit.pdfHeight +
                padding * 2,

              color: rgb(
                1,
                1,
                1,
              ),
            })

            /*
             * Draw the replacement.
             *
             * PDF text coordinates use
             * the baseline, so pdfY is
             * appropriate here.
             */
            if (
              edit.replacementText
                .length > 0
            ) {
              page.drawText(
                edit.replacementText,
                {
                  x:
                    edit.pdfX,

                  y:
                    edit.pdfY,

                  size:
                    Math.max(
                      edit.pdfFontSize,
                      1,
                    ),

                  font:
                    replacementFont,

                  color: rgb(
                    0,
                    0,
                    0,
                  ),
                },
              )
            }
          }
        }

        return outputPdf.save()
      })
    } finally {
      setIsSaving(false)
    }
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
                  <button key={region.id} onClick={event => openTextEditor(region, event.currentTarget)}>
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
                  // Keep the highlight aligned to the glyphs and expand only the
                  // interactive area. The list provides separate targets in dense text.
                  const width = Math.max(region.width, 26 / scale)
                  const height = Math.max(region.height, 26 / scale)
                  const dx = (width - region.width) / 2
                  const dy = (height - region.height) / 2
                  return (
                    <button key={region.id} title={text} aria-label={`Edit text: ${text || 'empty replacement'}`}
                      className={`text-region ${edit ? 'edited' : showTextRegions ? '' : 'hidden-region'}`}
                      style={{ left: region.x - dx, top: region.y - dy, width, height }}
                      onClick={event => openTextEditor(region, event.currentTarget)}>
                      <span className="highlight" style={{ inset: `${dy}px ${dx}px` }}>
                        {edit && <span className="replacement-preview" style={{ fontSize: region.fontSize }}>{text}</span>}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </section>
      </div>

      {selectedRegion && (
        <dialog ref={dialogRef} aria-labelledby="edit-heading" onCancel={cancelTextEdit}>
          <div className="dialog-heading">
            <h2 id="edit-heading">Edit text</h2>
            <button className="icon-button" aria-label="Close editor" onClick={cancelTextEdit}><X /></button>
          </div>
          <p className="text-label">Original · Page {selectedPage}</p>
          <div className="original-text-preview">{selectedRegion.text}</div>
          <label htmlFor="replacement-text">Replacement</label>
          <textarea id="replacement-text" value={editValue} onChange={event => setEditValue(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) applyTextEdit()
            }} />
          <p className="edit-help">The original text stays in the PDF. Avoid using edits to hide sensitive information.</p>
          <div className="dialog-actions">
            {findEdit(selectedRegion.id) && (
              <button className="restore" onClick={() => removeEdit(selectedRegion.id)}>Restore original</button>
            )}
            <button className="secondary" onClick={cancelTextEdit}>Cancel</button>
            <button className="primary" onClick={applyTextEdit}>Apply</button>
          </div>
        </dialog>
      )}
    </section>
  )
}

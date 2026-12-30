import { useState } from 'react'
import { loadForExport, openPdf, pdfMessage, thumbnails } from './pdf'
import { savePdf } from './savePdf'
import { usePdfAccess } from './usePdfAccess'
import { PDFDocument } from 'pdf-lib'
import { ArrowLeft, ArrowRight, ChevronDown, Download, FileText, GripVertical, Plus, Trash2, X } from 'lucide-react'
import { DropZone, FileButton, StartWorkspace, StudioHeader } from './Studio'
import EditPage from './pages/EditPage'

import {
  DndContext,
  KeyboardSensor, MouseSensor, TouchSensor, useSensors, useSensor,
  closestCenter,
  useDroppable,
  type DragEndEvent,
} from '@dnd-kit/core'

import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'

import { CSS } from '@dnd-kit/utilities'

type PdfPage = {
  id: string
  sourcePdfId: string
  originalPageIndex: number
  thumbnail: string
  sourceName: string
}

type PdfFileItem = {
  id: string
  file: File
  encrypted: boolean
  expanded: boolean
  pages: PdfPage[]
}

type PageActions = {
  onDelete: (pageId: string) => void
  onMove: (pageId: string, direction: -1 | 1) => void
  first?: string
  last?: string
}

function SortablePage({ page, onDelete, onMove, first, last }: PageActions & { page: PdfPage }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: page.id,
  })

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  }

  const label = `page ${page.originalPageIndex + 1}`
  return (
    <div ref={setNodeRef} style={style} data-card={page.id} className="page-card" role="group" aria-label={`${page.sourceName}, ${label}`}>
      <div ref={setActivatorNodeRef} className="page-drag-surface"
        {...attributes} {...listeners} aria-label={`Reorder ${label}`}>
        <img src={page.thumbnail} alt="" draggable={false} />
        <span><GripVertical /> Page {page.originalPageIndex + 1}</span>
      </div>
      <div className="page-controls">
        <button className="icon-button" aria-label={`Move ${label} earlier`} title="Move earlier"
          disabled={page.id === first} onClick={() => onMove(page.id, -1)}><ArrowLeft /></button>
        <button className="icon-button" aria-label={`Move ${label} later`} title="Move later"
          disabled={page.id === last} onClick={() => onMove(page.id, 1)}><ArrowRight /></button>
        <button className="icon-button danger" aria-label={`Remove ${label}`} title="Remove page"
          onClick={() => onDelete(page.id)}><Trash2 /></button>
      </div>
    </div>
  )
}

function PdfPageArea({ pdf, ...actions }: PageActions & { pdf: PdfFileItem }) {
  const { setNodeRef, isOver } = useDroppable({
    id: `container-${pdf.id}`,
  })

  return (
    <SortableContext
      items={pdf.pages.map((page) => page.id)}
      strategy={rectSortingStrategy}
    >
      <div
        ref={setNodeRef}
        className={
          isOver
            ? 'thumbnail-grid thumbnail-grid-over'
            : 'thumbnail-grid'
        }
      >
        {pdf.pages.map((page) => (
          <SortablePage
            key={page.id}
            page={page}
            {...actions}
          />
        ))}

        {pdf.pages.length === 0 && (
          <div className="empty-pdf">
            Drop pages here
          </div>
        )}
      </div>
    </SortableContext>
  )
}

export default function App() {
  const [workspace, setWorkspace] =
  useState<'organize' | 'edit'>('organize')

  const [pdfFiles, setPdfFiles] = useState<PdfFileItem[]>([])
  const [isExporting, setIsExporting] = useState(false)

  const [isOpening, setIsOpening] = useState(false)
  const { request, dialog } = usePdfAccess()

  const sensors = useSensors(
    useSensor(MouseSensor),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const [message, setMessage] = useState('')
  // Identity also invalidates an in-flight assembly if a pending drop changes the files.
  const [assembled, setAssembled] = useState<PdfFileItem[]>()
  const [arranging, setArranging] = useState(false)
  const [current, setCurrent] = useState(0)
  const ready = assembled === pdfFiles
  const arrange = async () => {
    setCurrent(0)
    setArranging(true)
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const cards = new Map(Array.from(document.querySelectorAll<HTMLElement>('[data-card]'),
        element => [element.dataset.card, element]))
      const groups = document.querySelectorAll('.pdf-header')
      let start = 0
      const origins = pdfFiles.map((file, i) => {
        start += file.pages.length
        return { end: start, rect: groups[i].getBoundingClientRect() }
      })
      const width = Math.min(innerWidth * .48, innerHeight * .34, 260)
      // Bound concurrent layers and total duration even for thousands of pages.
      const count = Math.min(36, pages.length)
      const flights = Array.from({ length: count }, (_, i) => {
        const index = Math.round(i * (pages.length - 1) / Math.max(1, count - 1))
        const page = pages[index]
        const rect = cards.get(page.id)?.getBoundingClientRect() ?? origins.find(g => g.end > index)!.rect
        const x = rect.left + rect.width / 2 - innerWidth / 2
        const y = Math.min(innerHeight + 80, rect.top + rect.height / 2) - innerHeight / 2
        return { page, x, y, i }
      })
      await Promise.all(flights.map(async ({ page, x, y, i }) => {
        const image = new Image()
        image.src = page.thumbnail
        image.className = 'flying-card'
        image.style.width = width + 'px'
        image.style.zIndex = String(100 + count - i)
        document.body.append(image)
        await image.animate([
          { transform: `translate(${x}px,${y}px) scale(.5) rotate(-10deg)` },
          { transform: `rotate(${Math.min(i, 5) * 2}deg)` },
        ], { duration: 490, delay: 420 * i / count, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'forwards' }).finished
        return image
      })).then(images => images.forEach(image => image.remove()))
    }
    setAssembled(pdfFiles)
    setArranging(false)
  }
  const busy = isOpening || isExporting || arranging

  const handleFiles = async (files: File[]) => {
    if (!files.length || busy) return

    setMessage('')
    setIsOpening(true)
    const loadedFiles: PdfFileItem[] = []
    const failures: string[] = []
    try {
      for (const input of files) {
        try {
          const opened = await openPdf(input, request)
          if (!opened) continue
          const { file, pdf, encrypted } = opened
          try {
            const id = crypto.randomUUID()
            const images = await thumbnails(pdf, 360)
            loadedFiles.push({
              id, file, encrypted, expanded: true,
              pages: images.map((thumbnail, originalPageIndex) => ({
                id: crypto.randomUUID(),
                sourcePdfId: id,
                sourceName: file.name,
                originalPageIndex,
                thumbnail,
              })),
            })
          } finally {
            await pdf.loadingTask.destroy()
          }
        } catch (error) {
          failures.push(`${input.name} — ${pdfMessage(error)}`)
        }
      }
      setPdfFiles(current => [...current, ...loadedFiles])
      if (failures.length) alert(failures.join('\n'))
    } finally {
      setIsOpening(false)
    }
  }

  const toggleExpanded = (id: string) => {
    setPdfFiles((current) =>
      current.map((pdf) =>
        pdf.id === id
          ? {
              ...pdf,
              expanded: !pdf.expanded,
            }
          : pdf,
      ),
    )
  }

  const findContainerForPage = (
    files: PdfFileItem[],
    pageId: string,
  ) => {
    return files.find((pdf) =>
      pdf.pages.some((page) => page.id === pageId),
    )
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event

    if (!over) return

    setPdfFiles((current) => {
      const activeContainer = findContainerForPage(
        current,
        String(active.id),
      )

      if (!activeContainer) {
        return current
      }

      let overContainer: PdfFileItem | undefined
      let targetIndex = 0

      const overId = String(over.id)

      if (overId.startsWith('container-')) {
        const containerId = overId.replace(
          'container-',
          '',
        )

        overContainer = current.find(
          (pdf) => pdf.id === containerId,
        )

        if (overContainer) {
          targetIndex = overContainer.pages.length
        }
      } else {
        overContainer = findContainerForPage(
          current,
          overId,
        )

        if (overContainer) {
          targetIndex = overContainer.pages.findIndex(
            (page) => page.id === overId,
          )
        }
      }

      if (!overContainer) {
        return current
      }

      const oldIndex =
        activeContainer.pages.findIndex(
          (page) => page.id === active.id,
        )

      if (oldIndex === -1) {
        return current
      }

      if (activeContainer.id === overContainer.id) {
        if (overId.startsWith('container-')) {
          targetIndex =
            activeContainer.pages.length - 1
        }

        if (oldIndex === targetIndex) {
          return current
        }

        return current.map((pdf) =>
          pdf.id === activeContainer.id
            ? {
                ...pdf,
                pages: arrayMove(
                  pdf.pages,
                  oldIndex,
                  targetIndex,
                ),
              }
            : pdf,
        )
      }

      const movingPage =
        activeContainer.pages[oldIndex]

      return current.map((pdf) => {
        if (pdf.id === activeContainer.id) {
          return {
            ...pdf,
            pages: pdf.pages.filter(
              (page) =>
                page.id !== movingPage.id,
            ),
          }
        }

        if (pdf.id === overContainer.id) {
          const nextPages = [...pdf.pages]

          nextPages.splice(
            targetIndex,
            0,
            movingPage,
          )

          return {
            ...pdf,
            pages: nextPages,
          }
        }

        return pdf
      })
    })
  }

  const deletePage = (pageId: string) => {
    setMessage('Page removed.')
    setPdfFiles((current) =>
      current.map((pdf) => ({
        ...pdf,
        pages: pdf.pages.filter(
          (page) => page.id !== pageId,
        ),
      })),
    )
  }

  const pages = pdfFiles.flatMap(pdf => pdf.pages)
  const totalPages = pages.length

  // Swap adjacent positions in export order, including across file boundaries.
  const movePage = (pageId: string, direction: -1 | 1) => {
    const index = pages.findIndex(page => page.id === pageId)
    const target = index + direction
    if (index < 0 || !pages[target]) return
    const ordered = arrayMove(pages, index, target)
    let offset = 0
    setPdfFiles(pdfFiles.map(pdf => {
      const group = ordered.slice(offset, offset + pdf.pages.length)
      offset += group.length
      return { ...pdf, pages: group, expanded: pdf.expanded || group.some(page => page.id === pageId) }
    }))
    setMessage(`Moved to position ${target + 1} of ${totalPages}.`)
  }

  const exportCombinedPdf = async () => {
    if (!ready || busy) {
      return
    }

    try {
      setIsExporting(true)

      await savePdf('combined.pdf', async () => {
        const output = await PDFDocument.create()
        const sources = new Map<string, PDFDocument>()
        for (const { id, file } of pdfFiles) {
          sources.set(id, await loadForExport(file))
        }

          for (const page of pages) {
            const source = sources.get(page.sourcePdfId)
            if (!source) throw new Error('Missing source document')
            const [copy] = await output.copyPages(source, [page.originalPageIndex])
            output.addPage(copy)
          }
        return output.save()
      })
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <>
      {dialog}
      <StudioHeader workspace={workspace} onChange={setWorkspace} busy={busy} />
      <main className="app-shell">
        <EditPage active={workspace === 'edit'} request={request}
          isLoading={isOpening} setIsLoading={setIsOpening}
          isSaving={isExporting} setIsSaving={setIsExporting} />
        {workspace === 'organize' && (pdfFiles.length === 0 ? (
          <StartWorkspace busy={busy} onFiles={handleFiles} />
        ) : (
          <section className="organizer">
            <header className="workspace-header">
              <div>
                <h1>Organize &amp; Combine</h1>
                <p role="status">
                  {pdfFiles.length} {pdfFiles.length === 1 ? 'file' : 'files'} · {totalPages} {totalPages === 1 ? 'page' : 'pages'}
                  <span className="sr-only">{message}</span>
                </p>
              </div>
              <div className="actions">
                {!ready && <FileButton className="secondary" multiple disabled={busy} onFiles={handleFiles}>
                  <Plus /> {isOpening ? 'Opening…' : 'Add PDFs'}
                </FileButton>}
                <button className={ready ? 'secondary' : 'primary'} disabled={!totalPages || busy}
                  onClick={() => ready ? setAssembled(undefined) : arrange()}>
                  {ready ? 'Rearrange' : arranging ? 'Arranging…' : 'Arrange PDF'}
                </button>
                <button className="primary export-button" disabled={!ready || busy} onClick={exportCombinedPdf}>
                  <Download /> {isExporting ? 'Exporting…' : `Export PDF (${totalPages})`}
                </button>
              </div>
            </header>
            {ready ? (
              <div className="deck" role="region" aria-label="Output order" tabIndex={0}
                onKeyDown={event => {
                  if (event.key === 'ArrowLeft') setCurrent(i => Math.max(0, i - 1))
                  if (event.key === 'ArrowRight') setCurrent(i => Math.min(totalPages - 1, i + 1))
                }}>
                <div className="deck-controls">
                  <button className="secondary" aria-label="Previous output page" disabled={!current} onClick={() => setCurrent(current - 1)}><ArrowLeft /></button>
                  <strong aria-live="polite">Page {current + 1} of {totalPages}</strong>
                  <button className="secondary" aria-label="Next output page" disabled={current === totalPages - 1} onClick={() => setCurrent(current + 1)}><ArrowRight /></button>
                </div>
                <img className="deck-top" src={pages[current].thumbnail} alt={`Output page ${current + 1}`} />
                <p>{pages[current].sourceName} · Page {pages[current].originalPageIndex + 1}</p>
                <div className="deck-strip">
                  {pages.map((page, i) => <button key={page.id} aria-current={current === i ? 'page' : undefined}
                    ref={current === i ? node => { node?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) } : undefined}
                    onClick={() => setCurrent(i)}><img loading="lazy" src={page.thumbnail} alt="" />{i + 1}</button>)}
                </div>
              </div>
            ) : <div inert={arranging}>
            <DropZone compact disabled={busy} onFiles={handleFiles}>
              <Plus /> Drop more PDFs here
            </DropZone>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <div className="file-list">
                {pdfFiles.map(pdf => (
                  <article key={pdf.id} className="pdf-card" aria-label={pdf.file.name}>
                    <div className="file-row">
                      <button className="pdf-header" aria-expanded={pdf.expanded} onClick={() => toggleExpanded(pdf.id)}>
                        <FileText />
                        <span className="file-name">{pdf.file.name}
                          {pdf.encrypted && <small>Exports unencrypted</small>}
                        </span>
                        <span className="page-count">{pdf.pages.length} {pdf.pages.length === 1 ? 'page' : 'pages'}</span>
                        <ChevronDown />
                      </button>
                    </div>
                    {pdf.expanded && <PdfPageArea pdf={pdf} onDelete={deletePage} onMove={movePage}
                      first={pages[0]?.id} last={pages.at(-1)?.id} />}
                  </article>
                ))}
              </div>
            </DndContext>
            <button className="clear" disabled={busy} onClick={() => {
              if (totalPages && !confirm('Clear all files and the current page order?')) return
              setPdfFiles([])
            }}><X /> Clear all files</button>
            </div>}
          </section>
        ))}
      </main>
    </>
  )
}

import { useState } from 'react'
import { loadForExport, openPdf, pdfMessage, thumbnails } from './pdf'
import { savePdf } from './savePdf'
import { usePdfAccess } from './usePdfAccess'
import { PDFDocument } from 'pdf-lib'
import EditPage from './pages/EditPage'

import {
  DndContext,
  closestCenter,
  useDroppable,
  type DragEndEvent,
} from '@dnd-kit/core'

import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable'

import { CSS } from '@dnd-kit/utilities'

type PdfPage = {
  id: string
  sourcePdfId: string
  originalPageIndex: number
  thumbnail: string
}

type PdfFileItem = {
  id: string
  file: File
  encrypted: boolean
  expanded: boolean
  pages: PdfPage[]
}

type SortablePageProps = {
  page: PdfPage
  onDelete: (pageId: string) => void
}

function SortablePage({
  page,
  onDelete,
}: SortablePageProps) {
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

  return (
    <div
      ref={setNodeRef}
      style={style}
      className="page-card"
    >
      <button
        className="page-delete-button"
        type="button"
        title="Remove page"
        aria-label={`Remove page ${page.originalPageIndex + 1}`}
        onPointerDown={(event) => {
          event.stopPropagation()
        }}
        onClick={(event) => {
          event.stopPropagation()
          onDelete(page.id)
        }}
      >
        ×
      </button>

      <div
        ref={setActivatorNodeRef}
        className="page-drag-surface"
        {...attributes}
        {...listeners}
      >
        <img
          src={page.thumbnail}
          alt={`Page ${page.originalPageIndex + 1}`}
          draggable={false}
        />

        <span>
          Page {page.originalPageIndex + 1}
        </span>
      </div>
    </div>
  )
}

type PdfPageAreaProps = {
  pdf: PdfFileItem
  onDelete: (pageId: string) => void
}

function PdfPageArea({
  pdf,
  onDelete,
}: PdfPageAreaProps) {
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
            onDelete={onDelete}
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

  const handleFiles = async (files: FileList | null) => {
    if (!files || isOpening || isExporting) return

    setIsOpening(true)
    const loadedFiles: PdfFileItem[] = []
    const failures: string[] = []
    try {
      for (const input of Array.from(files)) {
        try {
          const opened = await openPdf(input, request)
          if (!opened) continue
          const { file, pdf, encrypted } = opened
          try {
            const id = crypto.randomUUID()
            const images = await thumbnails(pdf, 0.25)
            loadedFiles.push({
              id, file, encrypted, expanded: true,
              pages: images.map((thumbnail, originalPageIndex) => ({
                id: crypto.randomUUID(),
                sourcePdfId: id,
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
    setPdfFiles((current) =>
      current.map((pdf) => ({
        ...pdf,
        pages: pdf.pages.filter(
          (page) => page.id !== pageId,
        ),
      })),
    )
  }

  const totalPages = pdfFiles.reduce(
    (total, pdf) => total + pdf.pages.length,
    0,
  )

  const exportCombinedPdf = async () => {
    if (totalPages === 0 || isExporting) {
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

        for (const { pages } of pdfFiles) {
          for (const page of pages) {
            const source = sources.get(page.sourcePdfId)
            if (!source) throw new Error('Missing source document')
            const [copy] = await output.copyPages(source, [page.originalPageIndex])
            output.addPage(copy)
          }
        }
        return output.save()
      })
    } finally {
      setIsExporting(false)
    }
  }

return (
  <main className="app-shell">
    {dialog}
    <nav className="workspace-nav">
      <button
        type="button"
        className={
          workspace === 'organize'
            ? 'workspace-tab active'
            : 'workspace-tab'
        }
        disabled={isOpening || isExporting}
        onClick={() => setWorkspace('organize')}
      >
        Organize & Combine
      </button>

      <button
        type="button"
        className={
          workspace === 'edit'
            ? 'workspace-tab active'
            : 'workspace-tab'
        }
        disabled={isOpening || isExporting}
        onClick={() => setWorkspace('edit')}
      >
        Edit PDF
      </button>
    </nav>

    {workspace === 'edit' ? (
      <EditPage request={request} isLoading={isOpening} setIsLoading={setIsOpening} />
    ) : (
      <>
        <header className="app-header">
          <div>
            <h1>PDF Studio</h1>

            <p>
              Organize and combine PDFs directly in your browser.
            </p>
          </div>

          <div className="header-actions">
            <label className="add-button">
              {isOpening ? 'Opening...' : 'Add PDFs'}

              <input
                type="file"
                accept="application/pdf"
                multiple
                disabled={isOpening || isExporting}
                onChange={event => {
                  void handleFiles(event.target.files)
                  event.target.value = ''
                }}
                hidden
              />
            </label>

            <button
              type="button"
              className="export-button"
              disabled={
                totalPages === 0 || isOpening ||
                isExporting
              }
              onClick={exportCombinedPdf}
            >
              {isExporting
                ? 'Exporting...'
                : `Export PDF (${totalPages})`}
            </button>
          </div>
        </header>

        <section
          className="drop-zone"
          onDragOver={(event) =>
            event.preventDefault()
          }
          onDrop={(event) => {
            event.preventDefault()
            handleFiles(event.dataTransfer.files)
          }}
        >
          <strong>Drop PDFs here</strong>

          <span>
            or click “Add PDFs”
          </span>
        </section>

        <DndContext
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <section className="file-list">
            {pdfFiles.map((pdf) => (
              <article
                key={pdf.id}
                className="pdf-card"
              >
                <button
                  className="pdf-header"
                  onClick={() =>
                    toggleExpanded(pdf.id)
                  }
                >
                  <span>
                    {pdf.expanded
                      ? '▼'
                      : '▶'}
                  </span>

                  <span className="file-name">
                    {pdf.file.name}{pdf.encrypted && ' · Exports unencrypted'}
                  </span>

                  <span className="page-count">
                    {pdf.pages.length}{' '}
                    {pdf.pages.length === 1
                      ? 'page'
                      : 'pages'}
                  </span>
                </button>

                {pdf.expanded && (
                  <PdfPageArea
                    pdf={pdf}
                    onDelete={deletePage}
                  />
                )}
              </article>
            ))}

            {pdfFiles.length === 0 && (
              <div className="empty-state">
                No PDFs loaded yet.
              </div>
            )}
          </section>
        </DndContext>
      </>
    )}
  </main>
)
}
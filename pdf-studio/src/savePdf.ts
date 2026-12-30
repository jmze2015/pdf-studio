declare global {
  interface Window {
    showSaveFilePicker?: (options: {
      suggestedName: string
      types: { description: string; accept: Record<string, string[]> }[]
    }) => Promise<FileSystemFileHandle>
  }
}

export async function savePdf(suggestedName: string, generate: () => Promise<Uint8Array>) {
  try {
    // Invoke the picker before a slow export can expire the user gesture.
    const handle = await window.showSaveFilePicker?.({
      suggestedName,
      types: [{ description: 'PDF Document', accept: { 'application/pdf': ['.pdf'] } }],
    })
    const bytes = await generate()
    const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
    if (handle) {
      const writable = await handle.createWritable()
      await writable.write(blob)
      await writable.close()
    } else {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = suggestedName
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return
    if (error instanceof Error && /cannot encode/i.test(error.message)) {
      alert('The replacement contains characters the editing font cannot display. Try different text.')
    } else if (error instanceof DOMException) {
      alert('Could not save the PDF. Check file permissions and available disk space.')
    } else {
      alert('Could not export the PDF. Check for damaged pages or unsupported PDF features.')
    }
  }
}

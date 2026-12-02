/**
 * The meta viewport of a page while a drawing is shown at full size.
 *
 * The overlay of the drawing of the information view (`SbmlsimApp`) is panned
 * and pinch-zoomed with a finger. A page which forbids the zoom of its
 * viewport (`user-scalable=no`, a `maximum-scale` of 1) would forbid it there
 * as well, so while the overlay is open its viewport allows the zoom, and when
 * it closes the page gets its own content back (`allowZoom`).
 */

/** The largest scale a page may forbid the zoom with: a `maximum-scale` up to it allows none worth a pinch. */
const NO_ZOOM_SCALE = 1

/**
 * Get the content of a meta viewport which allows the zoom of a page.
 *
 * It drops `user-scalable=no` (and `0`) and a `maximum-scale` of at most 1, and
 * keeps every other entry as it is written, in its order.
 *
 * @param content the content of the meta viewport of the page
 * @returns the content which allows the zoom, `null` for a content which allows it already
 */
export function zoomableViewport(content: string): string | null {
  const entries = content
    .split(/[,;]/)
    .map((one) => one.trim())
    .filter((one) => one !== '')
  const kept = entries.filter((entry) => {
    const [name = '', value = ''] = entry.split('=').map((one) => one.trim().toLowerCase())
    if (name === 'user-scalable') {
      return !['no', '0'].includes(value)
    }
    if (name === 'maximum-scale') {
      const scale = Number.parseFloat(value)
      return !(Number.isFinite(scale) && scale <= NO_ZOOM_SCALE)
    }
    return true
  })
  return kept.length === entries.length ? null : kept.join(', ')
}

/**
 * Let a document be zoomed while a drawing is shown at full size.
 *
 * @param document the document of the page
 * @returns the function which gives every meta viewport its own content back,
 *   which does nothing where none forbade the zoom
 */
export function allowZoom(document: Document): () => void {
  const changed: [HTMLMetaElement, string][] = []
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="viewport"]')) {
    const content = meta.getAttribute('content') ?? ''
    const zoomable = zoomableViewport(content)
    if (zoomable !== null) {
      changed.push([meta, content])
      meta.setAttribute('content', zoomable)
    }
  }
  return () => {
    for (const [meta, content] of changed) {
      meta.setAttribute('content', content)
    }
  }
}

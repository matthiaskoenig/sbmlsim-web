/**
 * The page of an app in the address of the document it is shown in.
 *
 * An `<sbmlsim-app address>` (`SbmlsimApp`) opens on the page the query of the address of its
 * document names (`?page=<id>`, the id of an `AppPage` or `information`) and keeps the page a
 * reader switches to there, so a link, a bookmark, a reload and an iframe of the app open on a
 * page of it. The address is rewritten in place (`history.replaceState`): a switch of the page adds
 * no entry to the history, so the back button of the reader leaves the app as it always does, and
 * an app in an iframe changes the address of its own frame and never the one of the page around
 * it. Every other part of the address, the rest of the query and the fragment, stays as it is.
 */

/** The parameter of the query which names the page. */
export const PAGE_PARAMETER = 'page'

/**
 * Get the page the query of an address names.
 *
 * @param search the query of the address, with or without its `?`
 * @returns the id of the page, `null` where the query names none or an empty one
 */
export function pageOfAddress(search: string): string | null {
  const page = new URLSearchParams(search).get(PAGE_PARAMETER)
  return page === null || page === '' ? null : page
}

/**
 * Get an address with the page in its query.
 *
 * @param href the address as it is
 * @param page the id of the page, empty for none, which takes the parameter out of the query
 * @returns the address with the page, every other part of it as it was
 */
export function addressWithPage(href: string, page: string): string {
  const url = new URL(href)
  if (page === '') {
    url.searchParams.delete(PAGE_PARAMETER)
  } else {
    url.searchParams.set(PAGE_PARAMETER, page)
  }
  return url.href
}

/**
 * Keep the page in the address of a document, without an entry of its history.
 *
 * A document whose address cannot be rewritten (an `about:srcdoc` frame, a sandbox of an opaque
 * origin) keeps the one it has, and the app shows the page all the same.
 *
 * @param page the id of the page, empty for none
 * @param view the window of the document
 */
export function keepPageInAddress(page: string, view: Window = window): void {
  try {
    const next = addressWithPage(view.location.href, page)
    if (next !== view.location.href) {
      view.history.replaceState(view.history.state, '', next)
    }
  } catch {
    // the address of this document is not to be rewritten; the page is shown without it
  }
}

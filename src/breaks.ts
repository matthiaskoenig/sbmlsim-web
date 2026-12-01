/**
 * Where a text of the shell may break onto a new line.
 *
 * A browser breaks a line at a space and after a hyphen, and nowhere in a url,
 * which has neither: a url longer than the line is broken by `overflow-wrap`
 * at the last character which fits, inside a number of a DOI where it falls
 * there (`https://doi.org/10.5281/zenodo.154274` and `18` on a phone of
 * 320 px, #62). A title of a tab is broken at its hyphen as well (`Whole-` and
 * `body model`, #63).
 *
 * The functions here cut a text into the pieces the template draws: a url
 * into the segments between which it may break, after a slash or a dot, which
 * the template separates with `<wbr>`, and a title into its words, which the
 * template keeps whole and separates with a space.
 */

/** A piece of a text: plain text, or a url drawn in its segments. */
export interface TextPiece {
  /** The text of the piece. */
  text: string
  /** The segments of a url, which join to its text, or `null` for plain text. */
  segments: string[] | null
}

/** A url in a text, up to the first space. */
const URL = /https?:\/\/\S+/g

/** The scheme and the host of a url, which are no place to break it. */
const HOST = /^[a-z][a-z\d+.-]*:\/\/[^/]*/i

/** The punctuation which ends a sentence after a url and is no part of it. */
const TRAILING = /[.,;:!?)\]}'"]+$/

/** Whether a character is a decimal digit. */
function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9'
}

/**
 * Cut a url, or a path such as a DOI, into the segments between which it may
 * break: after a slash of its path, or after the last of a run of them, and
 * after a dot of its path, except a dot between two digits, so a number such
 * as `10.5281` is never broken. The scheme and the host of a url are kept
 * whole with the slash after them (`https://doi.org/`, and not `https://`,
 * `doi.` and `org/`). A segment is never empty, and the segments join to the
 * text.
 *
 * @param text the url
 * @returns the segments, one for a text which has no place to break
 */
export function urlSegments(text: string): string[] {
  const segments: string[] = []
  const path = HOST.exec(text)?.[0].length ?? 0
  let start = 0
  for (let index = 0; index < text.length - 1; index += 1) {
    const char = text[index]
    const next = text[index + 1]
    const breaks =
      index >= path &&
      ((char === '/' && next !== '/') ||
        (char === '.' && !(isDigit(text[index - 1]) && isDigit(next))))
    if (breaks) {
      segments.push(text.slice(start, index + 1))
      start = index + 1
    }
  }
  segments.push(text.slice(start))
  return segments
}

/**
 * Cut a text into its plain pieces and its urls, a url without the
 * punctuation which ends the sentence after it.
 *
 * @param text the text, e.g. a citation
 * @returns the pieces, which join to the text
 */
export function textPieces(text: string): TextPiece[] {
  const pieces: TextPiece[] = []
  let start = 0
  for (const match of text.matchAll(URL)) {
    const url = match[0].replace(TRAILING, '')
    if (url.length <= 'https://'.length) {
      continue
    }
    if (match.index > start) {
      pieces.push({ text: text.slice(start, match.index), segments: null })
    }
    pieces.push({ text: url, segments: urlSegments(url) })
    start = match.index + url.length
  }
  if (start < text.length) {
    pieces.push({ text: text.slice(start), segments: null })
  }
  return pieces
}

/**
 * The words of a title, split at its spaces, which the tab keeps whole: a
 * title breaks between its words and never at a hyphen inside one.
 *
 * @param title the title
 * @returns the words, none empty
 */
export function titleWords(title: string): string[] {
  return title.split(/\s+/).filter((word) => word !== '')
}

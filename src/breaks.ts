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
 * the template separates with `<wbr>`, a title into its words, which the
 * template keeps whole and separates with a space, and a license into its scope
 * and its name, whose words the template keeps whole.
 *
 * A url and the name of a license are each one token of their line (`WrappedText`): the line
 * breaks before or after them and never inside, and moves a token which does not fit to the
 * next line whole. Only a token longer than a whole line breaks inside, a url after a slash or a
 * dot and a name between its words.
 */

/** A piece of a text: plain text, or a url drawn in its segments. */
export interface TextPiece {
  /** The text of the piece. */
  text: string
  /** The segments of a url, which join to its text, or `null` for plain text. */
  segments: string[] | null
  /**
   * The punctuation right after a url which ends its sentence, e.g. its full stop, which is no
   * part of the url but stays on its line, so a line never starts with it; empty without.
   */
  tail?: string
}

/** A url in a text, up to the first space. */
const URL = /https?:\/\/\S+/g

/** The scheme and the host of a url, which are no place to break it. */
const HOST = /^[a-z][a-z\d+.-]*:\/\/[^/]*/i

/** The punctuation which ends a sentence after a url and is no part of it. */
const TRAILING = /[.,;:!?)\]}'"]+$/

/** The punctuation at the start of a text, which ends the sentence of a url before it. */
const LEADING = /^[.,;:!?)\]}'"]+/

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
 * Give the punctuation which ends the sentence of a url to the url, as its `tail`: the url is
 * one token of its line (`WrappedText`), and a line may break after a token, so a full stop of
 * its own would start the next line where the url ends a line.
 *
 * @param pieces the pieces of a text (`textPieces`)
 * @returns the pieces, every url with the punctuation after it as its tail, which join to the
 *   text with their tails
 */
export function tailedPieces(pieces: readonly TextPiece[]): TextPiece[] {
  const out: TextPiece[] = []
  for (const piece of pieces) {
    const last = out[out.length - 1]
    const tail = piece.segments === null ? (LEADING.exec(piece.text)?.[0] ?? '') : ''
    if (last !== undefined && last.segments !== null && tail !== '') {
      out[out.length - 1] = { ...last, tail }
      if (piece.text.length > tail.length) {
        out.push({ text: piece.text.slice(tail.length), segments: null })
      }
    } else {
      out.push(piece)
    }
  }
  return out
}

/** A license as the template draws it: its scope, which wraps as text, and its name. */
export interface LicensePieces {
  /** The scope, up to and with the colon and the space after it, e.g. `Models: `; empty without. */
  scope: string
  /** The words of the name, e.g. `CC`, `BY-SA` and `4.0`, which the template keeps whole. */
  words: string[]
}

/**
 * Cut a license into its scope and the words of its name, at the last colon followed by a space:
 * `Models: CC BY-SA 4.0` is the scope `Models: ` and the name `CC BY-SA 4.0`, a license without
 * a scope its name alone. The name is one token of its line, never broken at its hyphen (`CC BY-`
 * and `SA 4.0`), and breaks between its words only where it is longer than a whole line.
 *
 * @param license the license, e.g. an entry of the licenses of an app
 * @returns the scope and the words of the name, which join with single spaces to the license
 *   without its white space at the ends
 */
export function licensePieces(license: string): LicensePieces {
  const text = license.trim()
  const colon = text.lastIndexOf(': ')
  const scope = colon < 0 ? '' : text.slice(0, colon + 2)
  return {
    scope,
    words: text
      .slice(scope.length)
      .split(/\s+/)
      .filter((word) => word !== ''),
  }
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

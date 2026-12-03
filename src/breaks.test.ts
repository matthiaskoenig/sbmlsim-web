import { describe, expect, it } from 'vitest'

import { licensePieces, tailedPieces, textPieces, titleWords, urlSegments } from './breaks'

/** The citation of the HCTZ app of hctz-model 0.15.1, whose url broke inside its DOI (#62). */
const CITATION =
  'Schwaiger, A. & König, M. (2026). Physiologically based pharmacokinetic/pharmacodynamic ' +
  '(PBPK/PD) model of hydrochlorothiazide. Zenodo. https://doi.org/10.5281/zenodo.15427418'

describe('urlSegments', () => {
  it('breaks a url after a slash or a dot of its path, never inside a number', () => {
    expect(urlSegments('https://doi.org/10.5281/zenodo.15427418')).toEqual([
      'https://doi.org/',
      '10.5281/',
      'zenodo.',
      '15427418',
    ])
  })

  it('keeps the scheme and the host whole, with the slash after them', () => {
    expect(urlSegments('https://matthiaskoenig.github.io/sbmlsim-web/')).toEqual([
      'https://matthiaskoenig.github.io/',
      'sbmlsim-web/',
    ])
    expect(urlSegments('http://example.org')).toEqual(['http://example.org'])
  })

  it('breaks a DOI, which has no scheme, at its path', () => {
    expect(urlSegments('10.5281/zenodo.15427418')).toEqual(['10.5281/', 'zenodo.', '15427418'])
  })

  it('takes a run of slashes as one place to break, after its last', () => {
    expect(urlSegments('https://a.org/b//c')).toEqual(['https://a.org/', 'b//', 'c'])
  })

  it('never ends a segment on a number which goes on after a dot', () => {
    for (const text of [
      'https://doi.org/10.5281/zenodo.15427418',
      'https://example.org/v1.2.3/file.tar.gz',
      '10.1371/journal.pcbi.1008786',
    ]) {
      const segments = urlSegments(text)
      expect(segments.join('')).toBe(text)
      for (const [index, segment] of segments.slice(0, -1).entries()) {
        const next = segments[index + 1] ?? ''
        expect(segment).toMatch(/[/.]$/)
        expect(/\d\.$/.test(segment) && /^\d/.test(next), `${segment}|${next}`).toBe(false)
        expect(segment).not.toBe('')
      }
    }
  })

  it('keeps a text without a place to break as one segment', () => {
    expect(urlSegments('zenodo')).toEqual(['zenodo'])
    expect(urlSegments('')).toEqual([''])
    // a slash or a dot at the end is no place to break: nothing follows it
    expect(urlSegments('a/')).toEqual(['a/'])
  })
})

describe('textPieces', () => {
  it('cuts a citation into its text and its url', () => {
    const pieces = textPieces(CITATION)
    expect(pieces.map((one) => one.text).join('')).toBe(CITATION)
    expect(pieces).toHaveLength(2)
    expect(pieces[0]?.segments).toBeNull()
    expect(pieces[1]).toEqual({
      text: 'https://doi.org/10.5281/zenodo.15427418',
      segments: ['https://doi.org/', '10.5281/', 'zenodo.', '15427418'],
    })
  })

  it('leaves the punctuation which ends a sentence out of a url', () => {
    const text = 'See https://doi.org/10.5281/zenodo.1. And (https://example.org/a), b.'
    const pieces = textPieces(text)
    expect(pieces.map((one) => one.text).join('')).toBe(text)
    expect(pieces.filter((one) => one.segments !== null).map((one) => one.text)).toEqual([
      'https://doi.org/10.5281/zenodo.1',
      'https://example.org/a',
    ])
  })

  it('gives a text without a url as one plain piece, and an empty text none', () => {
    expect(textPieces('Beermann et al. (1976)')).toEqual([
      { text: 'Beermann et al. (1976)', segments: null },
    ])
    expect(textPieces('')).toEqual([])
  })

  it('takes a scheme without a host as text', () => {
    expect(textPieces('see https://.')).toEqual([{ text: 'see https://.', segments: null }])
  })
})

describe('tailedPieces', () => {
  it('gives the full stop after a url to the url, so a line never starts with it', () => {
    const pieces = tailedPieces(textPieces(`${CITATION}.`))
    expect(pieces).toHaveLength(2)
    expect(pieces[1]).toEqual({
      text: 'https://doi.org/10.5281/zenodo.15427418',
      segments: ['https://doi.org/', '10.5281/', 'zenodo.', '15427418'],
      tail: '.',
    })
  })

  it('keeps the text after the punctuation as text, and a text without it as it is', () => {
    const text = 'See (https://example.org/a), and https://example.org/b c'
    const pieces = tailedPieces(textPieces(text))
    expect(pieces.map((one) => `${one.text}${one.tail ?? ''}`).join('')).toBe(text)
    expect(pieces.map((one) => one.tail ?? '')).toEqual(['', '),', '', '', ''])
    expect(pieces[2]).toEqual({ text: ' and ', segments: null })
    expect(tailedPieces(textPieces(CITATION))).toEqual(textPieces(CITATION))
  })
})

describe('licensePieces', () => {
  it('cuts a license into its scope and the words of its name', () => {
    expect(licensePieces('Models: CC BY-SA 4.0')).toEqual({
      scope: 'Models: ',
      words: ['CC', 'BY-SA', '4.0'],
    })
    expect(licensePieces('Source Code: MIT')).toEqual({ scope: 'Source Code: ', words: ['MIT'] })
    expect(licensePieces(' CC BY-SA 4.0 ')).toEqual({ scope: '', words: ['CC', 'BY-SA', '4.0'] })
    // the last colon with a space is the end of the scope, a colon inside a word is none
    expect(licensePieces('Data: urn:x CC0')).toEqual({ scope: 'Data: ', words: ['urn:x', 'CC0'] })
  })
})

describe('titleWords', () => {
  it('keeps a word with a hyphen whole (#63)', () => {
    expect(titleWords('Whole-body model')).toEqual(['Whole-body', 'model'])
    expect(titleWords('  Renal   impairment ')).toEqual(['Renal', 'impairment'])
    expect(titleWords('Information')).toEqual(['Information'])
  })
})

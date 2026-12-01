import { describe, expect, it } from 'vitest'

import { textPieces, titleWords, urlSegments } from './breaks'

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

describe('titleWords', () => {
  it('keeps a word with a hyphen whole (#63)', () => {
    expect(titleWords('Whole-body model')).toEqual(['Whole-body', 'model'])
    expect(titleWords('  Renal   impairment ')).toEqual(['Renal', 'impairment'])
    expect(titleWords('Information')).toEqual(['Information'])
  })
})

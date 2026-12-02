import { describe, expect, it } from 'vitest'

import type { PanelAxis } from './contract'
import {
  scanAttribute,
  scanChipText,
  scanLabel,
  scanOf,
  scanShares,
  scanState,
  scanText,
} from './scan'

/** A range knob of a unit with named stops, the creatinine clearance of the HCTZ demo. */
const CLEARANCE: PanelAxis = {
  id: 'crcl',
  label: 'creatinine clearance',
  target: null,
  unit: 'ml/min',
  kind: 'range',
  min: 10,
  max: 150,
  steps: 8,
  choices: [
    { label: 'normal', value: 110 },
    { label: 'severe impairment', value: 20 },
  ],
  default: 110,
}

/** A choice knob whose choices carry their unit. */
const DOSE: PanelAxis = {
  id: 'dose',
  label: 'dose',
  target: 'PODOSE',
  unit: 'mg',
  kind: 'choice',
  min: null,
  max: null,
  steps: 4,
  choices: [
    { label: '12.5 mg', value: 12.5 },
    { label: '25 mg', value: 25 },
  ],
  default: 25,
}

describe('the colours of a scan', () => {
  it('spreads the values over the ramp, a lone value at its start', () => {
    expect(scanShares(3)).toEqual([0, 0.5, 1])
    expect(scanShares(1)).toEqual([0])
    expect(scanShares(0)).toEqual([])
  })

  it('keeps the colour of every value when values are switched off', () => {
    const scan = scanState({ knob: 'crcl', values: [110, 75, 20] }, CLEARANCE, new Set([110, 20]))
    expect(scan.values).toEqual([110, 20])
    expect(scan.shares).toEqual([0, 1])
    expect(scan.shown).toBe(110)
  })

  it('shows the value it is asked to show where it is on, else the first one', () => {
    const declared = { knob: 'crcl', values: [110, 75, 20] }
    expect(scanState(declared, CLEARANCE, undefined, 75).shown).toBe(75)
    expect(scanState(declared, CLEARANCE, new Set([110, 20]), 75).shown).toBe(110)
  })
})

describe('the legend of a scan', () => {
  it('writes a value with its unit, a named one with its name before it', () => {
    expect(scanLabel(CLEARANCE, 45)).toBe('45 ml/min')
    expect(scanLabel(CLEARANCE, 110)).toBe('normal · 110 ml/min')
    // a choice which carries its number says it once
    expect(scanLabel(DOSE, 12.5)).toBe('12.5 mg')
    expect(scanLabel({ ...CLEARANCE, unit: 'dimensionless', choices: [] }, 0.4)).toBe('0.4')
  })

  it('writes a named value of a knob without a unit as its label alone', () => {
    const stages: PanelAxis = {
      ...DOSE,
      id: 'stage',
      unit: null,
      choices: [
        { label: 'none', value: 0 },
        { label: 'at 60 min', value: 1 },
      ],
    }
    expect(scanLabel(stages, 0)).toBe('none')
    expect(scanLabel(stages, 1)).toBe('at 60 min')
    expect(scanLabel({ ...stages, unit: 'dimensionless' }, 1)).toBe('at 60 min')
    // a number which no choice names is its number
    expect(scanLabel({ ...stages, kind: 'range', min: 0, max: 2, choices: [] }, 0.5)).toBe('0.5')
  })
})

describe('the attribute `scan`', () => {
  it('is absent for no text', () => {
    expect(scanAttribute(undefined)).toEqual({ kind: 'absent' })
    expect(scanAttribute('')).toEqual({ kind: 'absent' })
  })

  it.each([
    ['not json', 'is no JSON'],
    ['[1, 2]', 'is no JSON object'],
    ['{"values": [1, 2]}', 'names no knob'],
    ['{"knob": "a", "values": []}', 'gives no list of finite numbers'],
    ['{"knob": "a", "values": [1, "2"]}', 'gives no list of finite numbers'],
    ['{"knob": "a", "values": [1, 1]}', 'gives a value twice'],
  ])('refuses %s', (text, reason) => {
    expect(scanAttribute(text)).toEqual({ kind: 'malformed', reason })
  })

  it('reads the scan a shell writes back as it was', () => {
    const scan = scanState({ knob: 'crcl', values: [110, 75, 20] }, CLEARANCE, undefined, 75)
    expect(scanAttribute(scanText(scan))).toEqual({ kind: 'given', scan })
  })

  it('works out the colours and the texts of a scan of a knob and its values alone', () => {
    expect(scanAttribute('{"knob": "a", "values": [1, 2.5, 4]}')).toEqual({
      kind: 'given',
      scan: {
        knob: 'a',
        values: [1, 2.5, 4],
        shares: [0, 0.5, 1],
        labels: ['1', '2.5', '4'],
        shown: 1,
      },
    })
  })
})

describe('the scan a part runs', () => {
  const given = scanState({ knob: 'crcl', values: [110, 75, 20] }, CLEARANCE, undefined, 75)

  it('is the scan of its attribute over a knob it declares', () => {
    expect(scanOf({ kind: 'given', scan: given }, [DOSE, CLEARANCE])).toEqual(given)
  })

  it('is none without a scan, of a knob it does not declare or of no value its knob takes', () => {
    expect(scanOf({ kind: 'absent' }, [CLEARANCE])).toBeNull()
    expect(scanOf({ kind: 'malformed', reason: 'is no JSON' }, [CLEARANCE])).toBeNull()
    expect(scanOf({ kind: 'given', scan: given }, [DOSE])).toBeNull()
    const outside = { ...given, values: [500, 600], shares: [0, 1], labels: ['a', 'b'] }
    expect(scanOf({ kind: 'given', scan: outside }, [CLEARANCE])).toBeNull()
  })

  it('leaves out a value its knob does not take, with its colour and its text', () => {
    const some = { ...given, values: [110, 500, 20], shown: 500 }
    expect(scanOf({ kind: 'given', scan: some }, [CLEARANCE])).toEqual({
      knob: 'crcl',
      values: [110, 20],
      shares: [0, 1],
      labels: [given.labels[0], given.labels[2]],
      // a value shown which is left out shows the first value which is run
      shown: 110,
    })
  })
})

describe('the text of a chip of a scan', () => {
  it('is the number of a value without its unit, and the label of a named one', () => {
    const flow: PanelAxis = {
      id: 'flow',
      label: 'perfusate flow',
      target: 'Q',
      unit: 'ml/min',
      kind: 'range',
      min: 0.25,
      max: 2,
      steps: 8,
      choices: [{ label: 'reference', value: 1 }],
      default: 1,
    }
    expect(scanChipText(flow, 0.5)).toBe('0.5')
    expect(scanChipText(flow, 1)).toBe('reference')
    expect(scanLabel(flow, 0.5)).toBe('0.5 ml/min')
  })
})

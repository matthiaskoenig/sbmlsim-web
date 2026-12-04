import { describe, expect, it } from 'vitest'

import type { PanelAxis } from './contract'
import {
  choiceAt,
  drivesText,
  keyedValue,
  knobLabel,
  knobValueText,
  nearestValue,
  rangeStep,
  readoutChars,
  readoutText,
  shortNumber,
  snapValue,
  stopsOf,
  stopNumber,
  thinnedLabels,
  thumbCentres,
  tickLabelBoxes,
  tickText,
  ticksFit,
  validValue,
} from './knob'

/** A range knob of a clearance, with the stops of a renal impairment. */
function clearance(more: Partial<PanelAxis> = {}): PanelAxis {
  return {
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
      { label: 'mild impairment', value: 75 },
      { label: 'severe impairment', value: 20 },
    ],
    default: 110,
    ...more,
  }
}

/** A range knob of a GFR as the hctz panels have it: 0 to 150 ml/min, stops off a ladder of 1. */
function gfr(more: Partial<PanelAxis> = {}): PanelAxis {
  return clearance({
    min: 0,
    max: 150,
    default: 125,
    choices: [
      { label: 'reference, 125 ml/min', value: 125 },
      { label: 'Beermann 1976 II, 63.1 ml/min', value: 63.125 },
      { label: 'severe, 19.5 ml/min', value: 19.5 },
    ],
    ...more,
  })
}

describe('the stops of a range knob', () => {
  it('are the choices of a range knob within its bounds, and none of a choice knob', () => {
    expect(stopsOf(clearance()).map((one) => one.value)).toEqual([110, 75, 20])
    expect(stopsOf(clearance({ choices: [{ label: 'beyond', value: 200 }] }))).toEqual([])
    expect(stopsOf(clearance({ kind: 'choice' }))).toEqual([])
  })

  it('leave the step of the slider a nice step of its span, whatever their decimals', () => {
    // a stop of 63.125 does not make a knob of 150 ml/min move in thousandths
    expect(rangeStep(gfr())).toBe(1)
    expect(rangeStep(gfr())).toBe(rangeStep(gfr({ choices: [] })))
    expect(rangeStep(clearance({ min: 0.2, max: 1 }))).toBeCloseTo(0.01, 12)
    expect(rangeStep(clearance({ min: 5, max: 5 }))).toBe(1)
  })

  it('are reached exactly by a drag, as the default and the bounds are', () => {
    const axis = gfr()
    // the nearest of the ladder and the declared values
    expect(nearestValue(axis, 19.4)).toBe(19.5)
    expect(nearestValue(axis, 19.8)).toBe(20)
    expect(nearestValue(axis, 63.1)).toBe(63.125)
    expect(nearestValue(axis, 63.05)).toBe(63)
    expect(nearestValue(axis, 63.6)).toBe(64)
    expect(nearestValue(axis, 47.3)).toBe(47)
    expect(nearestValue(axis, -3)).toBe(0)
    expect(nearestValue(axis, 151)).toBe(150)
    // a default which lies on no ladder is a value of its own
    const third = clearance({ min: 0, max: 1, default: 1 / 3, choices: [] })
    expect(nearestValue(third, 0.333)).toBe(1 / 3)
    expect(nearestValue(third, 0.3)).toBe(0.3)
    // the ladder is written without the bits of its arithmetic
    expect(nearestValue(clearance({ min: 0.1, max: 0.9, choices: [] }), 0.3)).toBe(0.3)
  })

  it('are stopped at by the arrow keys, which move along the ladder in between', () => {
    const axis = gfr()
    expect(keyedValue(axis, 20, 'ArrowLeft')).toBe(19.5)
    expect(keyedValue(axis, 19.5, 'ArrowLeft')).toBe(19)
    expect(keyedValue(axis, 19.5, 'ArrowRight')).toBe(20)
    expect(keyedValue(axis, 19, 'ArrowUp')).toBe(19.5)
    expect(keyedValue(axis, 63, 'ArrowRight')).toBe(63.125)
    expect(keyedValue(axis, 63.125, 'ArrowDown')).toBe(63)
    expect(keyedValue(axis, 63.125, 'ArrowUp')).toBe(64)
    expect(keyedValue(axis, 125, 'ArrowRight')).toBe(126)
    // the ends stay where they are
    expect(keyedValue(axis, 150, 'ArrowRight')).toBe(150)
    expect(keyedValue(axis, 0, 'ArrowLeft')).toBe(0)
  })

  it('move by ten steps onto the ladder on Page Up and Page Down, and to the bounds on Home and End', () => {
    const axis = gfr()
    expect(keyedValue(axis, 19.5, 'PageUp')).toBe(29)
    expect(keyedValue(axis, 19.5, 'PageDown')).toBe(10)
    expect(keyedValue(axis, 145, 'PageUp')).toBe(150)
    expect(keyedValue(axis, 4, 'PageDown')).toBe(0)
    expect(keyedValue(axis, 63.125, 'Home')).toBe(0)
    expect(keyedValue(axis, 63.125, 'End')).toBe(150)
    // a key the knob does not act on is the browser's and the page's
    expect(keyedValue(axis, 63.125, 'Tab')).toBeNull()
    expect(keyedValue(axis, 63.125, 'n')).toBeNull()
  })

  it('end on the bound of a span which is no whole number of steps', () => {
    const axis = clearance({ min: 0, max: 1.234, default: 1, choices: [] })
    expect(keyedValue(axis, 1.23, 'ArrowRight')).toBe(1.234)
    expect(nearestValue(axis, 1.233)).toBe(1.234)
  })

  it('finds the stop a value is at to the last bits of a slider', () => {
    const stops = clearance().choices
    expect(choiceAt(stops, 75)?.label).toBe('mild impairment')
    expect(choiceAt(stops, 75 + 1e-12)?.label).toBe('mild impairment')
    expect(choiceAt(stops, 76)).toBeNull()
  })

  it('takes a value within the bounds of a range knob and a choice of a choice knob', () => {
    expect(validValue(clearance(), 52)).toBe(true)
    expect(validValue(clearance(), 9)).toBe(false)
    expect(validValue(clearance(), Number.NaN)).toBe(false)
    const choice = clearance({ kind: 'choice', min: null, max: null })
    expect(validValue(choice, 75)).toBe(true)
    expect(validValue(choice, 52)).toBe(false)
  })
})

describe('the label of a knob', () => {
  it('carries the unit of a range knob, and no unit which is none to a reader', () => {
    expect(knobLabel(clearance())).toBe('creatinine clearance [ml/min]')
    for (const unit of ['dimensionless', '1', '', null]) {
      expect(knobLabel(clearance({ label: 'cirrhosis degree', unit }))).toBe('cirrhosis degree')
    }
  })
})

describe('the value of a knob as a reader reads it', () => {
  it('is the stop of a range knob it stands on, else its number and its unit', () => {
    expect(knobValueText(clearance(), 110)).toBe('normal')
    expect(knobValueText(clearance(), 75.00000000000001)).toBe('mild impairment')
    expect(knobValueText(clearance(), 52.25)).toBe('52.25 ml/min')
    for (const unit of ['dimensionless', '1', '', null]) {
      expect(knobValueText(clearance({ unit }), 52.25)).toBe('52.25')
    }
  })

  it('is the choice of a choice knob, which carries its unit itself', () => {
    const dose: PanelAxis = {
      id: 'dose',
      label: 'dose',
      target: 'PODOSE',
      unit: 'mg',
      kind: 'choice',
      min: null,
      max: null,
      steps: 0,
      choices: [
        { label: '12.5 mg', value: 12.5 },
        { label: '25 mg', value: 25 },
      ],
      default: 25,
    }
    expect(knobValueText(dose, 25)).toBe('25 mg')
    // a value which is none of its choices is its number, which a page refuses to simulate
    expect(knobValueText(dose, 30)).toBe('30 mg')
  })
})

describe('the value a knob is sent at', () => {
  it('is the bound or the choice a value is to the last bits, and the value otherwise', () => {
    expect(snapValue(clearance(), 150.00000000000003)).toBe(150)
    expect(snapValue(clearance(), 9.999999999999998)).toBe(10)
    expect(snapValue(clearance(), 75.00000000000001)).toBe(75)
    expect(snapValue(clearance(), 52.3)).toBe(52.3)
    const choice = clearance({ kind: 'choice', min: null, max: null })
    expect(snapValue(choice, 0.30000000000000004 + 74.7)).toBe(75)
    expect(snapValue(choice, 52)).toBe(52)
  })
})

describe('the description of a shared control', () => {
  it('names the titles of a few panels as before', () => {
    expect(drivesText(['Plasma', 'Urine'], 2)).toBe('Sets Plasma, Urine')
    expect(drivesText(['Plasma'], 4)).toBe('Sets Plasma')
  })

  it('names a title of several panels once', () => {
    expect(drivesText(['blood sample', 'blood sample', 'liver', 'blood sample'], 9)).toBe(
      'Sets blood sample, liver',
    )
  })

  it('counts the plots of a page whose every panel it sets', () => {
    // the whole-body page of a model: two panels per organ, some of one title
    const titles = ['lung', 'hydrochlorothiazide, lung', 'heart', 'hydrochlorothiazide, heart']
    titles.push('blood sample', 'blood sample', 'urine', 'urine', 'feces')
    expect(drivesText(titles, titles.length)).toBe('Sets all 9 plots of this page')
  })

  it('names the first titles and counts the other plots of a control which sets some', () => {
    expect(drivesText(['liver', 'kidney', 'heart', 'lung', 'lung', 'brain'], 10)).toBe(
      'Sets liver, kidney, heart and 3 other plots',
    )
    expect(drivesText(['liver', 'kidney', 'heart', 'lung'], 10)).toBe(
      'Sets liver, kidney, heart and 1 other plot',
    )
  })
})

describe('the width of the readout of a range knob', () => {
  it('holds every value of the bounds at its longest, whatever value is shown', () => {
    // a warm ischemia time of 0 to 60 min, which an example sets to 21.17 min
    const wit = clearance({ min: 0, max: 60, default: 31, choices: [] })
    const chars = readoutChars(wit, 4)
    for (const value of [0, 3, 21, 21.17, 31, 59.99, 60, 0.5, 0.1234]) {
      expect(shortNumber(value, 4).length).toBeLessThanOrEqual(chars)
    }
  })

  it('counts the sign of a negative range and the digits of a small one', () => {
    const negative = clearance({ min: -40, max: 40, default: 0, choices: [] })
    expect(readoutChars(negative, 4)).toBeGreaterThanOrEqual('-11.11'.length)
    // a tiny value is written in exponent form, so its readout is short and bounded
    const small = clearance({ min: 0.6e-5, max: 2.4e-5, default: 1.2e-5, choices: [] })
    expect(readoutText(1.2e-5, 4)).toBe('1.2e-5')
    expect(readoutChars(small, 4)).toBe('1.111e-6'.length)
  })

  it('writes the values of the readout to four digits, in exponent form when tiny or huge', () => {
    expect(readoutText(21.1749, 4)).toBe('21.17')
    expect(readoutText(0.00123456, 4)).toBe('0.001235')
    expect(readoutText(0.000123456, 4)).toBe('1.235e-4')
    expect(readoutText(123456, 4)).toBe('1.235e+5')
    expect(readoutText(0, 4)).toBe('0')
    expect(readoutText(Number.NaN, 4)).toBe('')
  })

  it('holds a value an example sets in a decade the ladder does not reach', () => {
    // a knob of 0 to 100 has rungs of 1; an example at 0.1234 is reserved for
    const knob = clearance({ min: 0, max: 100, default: 50, choices: [] })
    expect(readoutChars(knob, 4)).toBeLessThan('0.1234'.length)
    expect(readoutChars(knob, 4, [0.1234])).toBe('0.1234'.length)
  })

  it('reserves the longest text of four significant digits and no more', () => {
    // the ladder is whole numbers, but an example may set 123.4 ml, the longest of the bounds
    const volume = clearance({ min: 100, max: 1000, default: 480, choices: [] })
    expect(readoutChars(volume, 4)).toBe('123.4'.length)
  })
})

describe('the ticks of the stops of a slider', () => {
  it('are labelled with the number alone where a stop is its number and the unit of the knob', () => {
    const flow = clearance({ unit: 'ml/min/g' })
    expect(tickText(flow, { label: '1\u00a0ml/min/g', value: 1 })).toBe('1')
    expect(tickText(flow, { label: '2.5 ml/min/g', value: 2.5 })).toBe('2.5')
    // a stop named in words keeps its label
    expect(tickText(flow, { label: 'normal', value: 1 })).toBe('normal')
    // a label which rounds its value reads as the number it writes, so every tick of a card which
    // is a number reads alike (`2200` of 2197.955 mg beside `3000` of 3000 mg)
    const dose = clearance({ unit: 'mg' })
    expect(tickText(dose, { label: '2200 mg', value: 2197.955079 })).toBe('2200')
    expect(tickText(dose, { label: '3000 mg', value: 3000 })).toBe('3000')
    // a label of another unit, or which is no number, keeps its label
    expect(tickText(dose, { label: '2.2 g', value: 2200 })).toBe('2.2 g')
    expect(tickText(dose, { label: 'loading mg', value: 2200 })).toBe('loading mg')
    expect(tickText(clearance({ unit: null }), { label: '3 ml/min/g', value: 3 })).toBe(
      '3 ml/min/g',
    )
  })

  it('sit at the centre of the thumb, which travels half a thumb inside either end', () => {
    expect(thumbCentres([0, 0.5, 1], 216, 16)).toEqual([8, 108, 208])
    // a thumb of WebKit, 19 px, travels less
    expect(thumbCentres([0, 1], 216, 19)).toEqual([9.5, 206.5])
    expect(thumbCentres([-1, 2], 100, 20)).toEqual([10, 90])
  })

  it('are drawn where every two of them are a target of 24 px apart', () => {
    expect(ticksFit([10, 34, 58])).toBe(true)
    expect(ticksFit([58, 10, 34])).toBe(true)
    expect(ticksFit([10, 33, 80])).toBe(false)
    expect(ticksFit([10])).toBe(true)
    expect(ticksFit([])).toBe(true)
  })

  it('name the number of a stop, which the readout of the knob shows at it', () => {
    const dose = clearance({ unit: 'mg' })
    expect(stopNumber(dose, { label: '4400 mg', value: 4395.910158 })).toBe('4400')
    expect(stopNumber(dose, { label: '4400\u00a0mg', value: 4395.910158 })).toBe('4400')
    expect(stopNumber(dose, { label: 'standard', value: 4400 })).toBeNull()
    expect(stopNumber(dose, { label: '4.4 g', value: 4400 })).toBeNull()
    expect(stopNumber(clearance({ unit: null }), { label: '4400 mg', value: 4400 })).toBeNull()
  })

  it('are shifted inside the track where they would reach past one of its ends', () => {
    // a track of 200 px whose labels may cover 2 to 198 px, labels 60 px wide
    const boxes = tickLabelBoxes([10, 30, 100, 190], [60, 60, 60, 60], 2, 198)
    // the label of the first tick is aligned to the start, and so is the one of the second, whose
    // centred box would start at 0
    expect(boxes[0]).toEqual([2, 62])
    expect(boxes[1]).toEqual([2, 62])
    // a label with room on both sides is centred on its tick
    expect(boxes[2]).toEqual([70, 130])
    // the label of the last tick is aligned to the end
    expect(boxes[3]).toEqual([138, 198])
    // a label wider than the track starts at its start
    expect(tickLabelBoxes([100], [300], 2, 198)).toEqual([[2, 302]])
  })

  it('label the ends first, then the stop farthest from those taken, every label that fits', () => {
    // five stops 30 px apart, labels 40 px wide centred on their ticks: the ends, then the middle
    const centres = [20, 50, 80, 110, 140]
    const boxes = centres.map((one): [number, number] => [one - 20, one + 20])
    expect([...thinnedLabels(centres, boxes)].sort((a, b) => a - b)).toEqual([0, 2, 4])
    // labels which fit are all drawn
    const narrow = centres.map((one): [number, number] => [one - 10, one + 10])
    expect([...thinnedLabels(centres, narrow)].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4])
    // the order of the stops does not matter, the positions do
    const shuffled = [140, 20, 80]
    const shuffledBoxes = shuffled.map((one): [number, number] => [one - 20, one + 20])
    expect([...thinnedLabels(shuffled, shuffledBoxes)].sort((a, b) => a - b)).toEqual([0, 1, 2])
    expect(thinnedLabels([], [])).toEqual(new Set())
  })
})

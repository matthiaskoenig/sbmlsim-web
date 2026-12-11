import { describe, expect, it } from 'vitest'

import { MAP_FAILED, PANEL_FAILED, failedRunLine } from './failed'

describe('the line of the points of a run which did not integrate', () => {
  it('says nothing for a run whose every point integrated', () => {
    expect(failedRunLine({ failed: [], points: 3, scan: null, drawn: true }, PANEL_FAILED)).toBe('')
    const scan = ['a', 'b', 'c']
    expect(failedRunLine({ failed: [], points: 3, scan, drawn: true }, MAP_FAILED)).toBe('')
  })

  it('says that nothing ran at these settings where nothing is drawn, and nothing elsewhere', () => {
    // a failed point of a grid the state of the knobs does not reach leaves the figure as it is
    expect(failedRunLine({ failed: [1], points: 3, scan: null, drawn: true }, PANEL_FAILED)).toBe(
      '',
    )
    expect(failedRunLine({ failed: [1], points: 3, scan: null, drawn: false }, PANEL_FAILED)).toBe(
      'The simulation did not run at these settings; no curve is drawn.',
    )
    expect(failedRunLine({ failed: [0], points: 1, scan: null, drawn: false }, MAP_FAILED)).toBe(
      'The simulation did not run at these settings; the maps show no value.',
    )
  })

  it('names the values of a scan which did not run, one, some or all', () => {
    const scan = ['0.5 ml/min', '1 ml/min', '2 ml/min']
    const one = { failed: [1], points: 3, scan, drawn: true }
    const two = { ...one, failed: [2, 0] }
    const all = { ...one, failed: [0, 1, 2], drawn: false }
    expect(failedRunLine(one, PANEL_FAILED)).toBe(
      'One of the 3 values of the scan did not run (1 ml/min); its line is not drawn.',
    )
    // in the order of the scan, whatever the order of the answer
    expect(failedRunLine(two, PANEL_FAILED)).toBe(
      '2 of the 3 values of the scan did not run (0.5 ml/min, 2 ml/min); their lines are not drawn.',
    )
    expect(failedRunLine(all, PANEL_FAILED)).toBe(
      'None of the 3 values of the scan ran; no line is drawn.',
    )
    expect(failedRunLine(one, MAP_FAILED)).toBe(
      'One of the 3 values of the scan did not run (1 ml/min); its maps show no value.',
    )
    expect(failedRunLine(two, MAP_FAILED)).toBe(
      '2 of the 3 values of the scan did not run (0.5 ml/min, 2 ml/min); their maps show no value.',
    )
    expect(failedRunLine(all, MAP_FAILED)).toBe(
      'None of the 3 values of the scan ran; no map shows a value.',
    )
  })

  it('counts a failed point once and names no value the scan does not label', () => {
    const scan = ['0.5 ml/min', '1 ml/min']
    expect(failedRunLine({ failed: [1, 1], points: 2, scan, drawn: true }, MAP_FAILED)).toBe(
      'One of the 2 values of the scan did not run (1 ml/min); its maps show no value.',
    )
    // a scan whose labels are not those of the run still counts its values
    expect(failedRunLine({ failed: [2], points: 3, scan, drawn: true }, MAP_FAILED)).toBe(
      'One of the 3 values of the scan did not run; its maps show no value.',
    )
  })
})

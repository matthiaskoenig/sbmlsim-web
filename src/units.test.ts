import { describe, expect, it } from 'vitest'

import { shownUnit, unitLabel } from './units'

describe('the unit beside a label', () => {
  it('is none for a quantity without a unit', () => {
    for (const unit of [null, undefined, '', ' ', 'dimensionless', '1', ' dimensionless ']) {
      expect(shownUnit(unit)).toBe('')
      expect(unitLabel('pH', unit)).toBe('pH')
    }
  })

  it('is the unit in brackets for any other', () => {
    expect(unitLabel('oxygen', 'mmol/l')).toBe('oxygen [mmol/l]')
    expect(unitLabel('dead cells', '%')).toBe('dead cells [%]')
    expect(shownUnit(' kPa ')).toBe('kPa')
  })
})

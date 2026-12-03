// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'

import type { PanelAxis } from './contract'
import { DRAWING_BINDINGS, bindingStyle, rampColour, readBinding, rotationRate } from './drawing'

/** The knob of a flow, a range knob. */
const FLOW: PanelAxis = {
  id: 'flow',
  label: 'flow',
  target: 'Q',
  unit: 'ml/min',
  kind: 'range',
  min: 0.25,
  max: 2,
  steps: 8,
  default: 1,
  choices: [],
}

/** Get an element of svg with attributes. */
function element(attributes: Record<string, string>): Element {
  const one = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  for (const [name, value] of Object.entries(attributes)) {
    one.setAttribute(name, value)
  }
  return one
}

describe('the bindings of a drawing', () => {
  it('are the vocabulary of sbmlsim, each once', () => {
    expect(new Set(DRAWING_BINDINGS).size).toBe(DRAWING_BINDINGS.length)
    expect(DRAWING_BINDINGS[0]).toBe('data-bind')
  })

  it('colour a value on a ramp in OKLab, clamped to its ends', () => {
    const stops = [
      [0, 'red'],
      [1, 'blue'],
      [2, 'green'],
    ] as const
    expect(rampColour(stops, -1)).toBe('red')
    expect(rampColour(stops, 0)).toBe('red')
    expect(rampColour(stops, 0.25)).toBe('color-mix(in oklab, red 75%, blue)')
    expect(rampColour(stops, 1)).toBe('blue')
    expect(rampColour(stops, 1.5)).toBe('color-mix(in oklab, blue 50%, green)')
    expect(rampColour(stops, 9)).toBe('green')
    expect(rampColour(stops, Number.NaN)).toBe('red')
  })

  it('set the stroke of a ramp, with its dark variant in light-dark()', () => {
    const binding = readBinding(
      element({
        'data-bind': 'flow',
        'data-bind-stroke': '0:red;2:blue',
        'data-bind-stroke-dark': '0:pink;2:navy',
      }),
    )
    expect(binding).not.toBeNull()
    if (binding === null) {
      return
    }
    expect(bindingStyle(binding, FLOW, 1)).toEqual({
      stroke: 'light-dark(color-mix(in oklab, red 50%, blue), color-mix(in oklab, pink 50%, navy))',
    })
    // a knob the page does not have sets nothing
    expect(bindingStyle(binding, null, 1)).toEqual({})
  })

  it('turn a rotation at a rate inversely proportional to its period, none at 0', () => {
    const binding = readBinding(
      element({ 'data-bind': 'flow', 'data-bind-speed': '1:2', 'data-bind-origin': '5 6' }),
    )
    if (binding === null) {
      throw new Error('no binding')
    }
    expect(rotationRate(binding, 1)).toBe(0.5)
    expect(rotationRate(binding, 2)).toBe(1)
    expect(rotationRate(binding, 0)).toBe(0)
    expect(rotationRate(binding, -1)).toBe(0)
    expect(bindingStyle(binding, FLOW, 1)).toEqual({
      'transform-box': 'view-box',
      'transform-origin': '5px 6px',
    })
    const centred = readBinding(element({ 'data-bind': 'flow', 'data-bind-speed': '1:2' }))
    expect(centred === null ? null : bindingStyle(centred, FLOW, 1)).toEqual({
      'transform-box': 'fill-box',
      'transform-origin': 'center',
    })
  })

  it('draw a level of the range of the knob or of its span, from the bottom', () => {
    const level = readBinding(element({ 'data-bind': 'flow', 'data-bind-level': '' }))
    if (level === null) {
      throw new Error('no binding')
    }
    expect(bindingStyle(level, FLOW, 2)).toEqual({ 'clip-path': 'inset(0% 0 0 0)' })
    expect(bindingStyle(level, FLOW, 0.25)).toEqual({ 'clip-path': 'inset(100% 0 0 0)' })
    expect(bindingStyle(level, FLOW, 1.125)).toEqual({ 'clip-path': 'inset(50% 0 0 0)' })
    const spanned = readBinding(element({ 'data-bind': 'flow', 'data-bind-level': '0:4' }))
    expect(spanned === null ? null : bindingStyle(spanned, FLOW, 1)).toEqual({
      'clip-path': 'inset(75% 0 0 0)',
    })
  })

  it('set an opacity, a colour per choice and a visibility per choice', () => {
    const opacity = readBinding(element({ 'data-bind': 'flow', 'data-bind-opacity': '0:2' }))
    expect(opacity === null ? null : bindingStyle(opacity, FLOW, 1.5)).toEqual({ opacity: '0.75' })
    const map = readBinding(element({ 'data-bind': 'm', 'data-bind-map': '1:red;2:blue' }))
    expect(map === null ? null : bindingStyle(map, FLOW, 2)).toEqual({ fill: 'blue' })
    // a value without an entry keeps the colour of the drawing
    expect(map === null ? null : bindingStyle(map, FLOW, 0)).toEqual({ fill: '' })
    const show = readBinding(element({ 'data-bind': 'm', 'data-bind-show': '1 2' }))
    expect(show === null ? null : bindingStyle(show, FLOW, 2)).toEqual({ display: 'inline' })
    expect(show === null ? null : bindingStyle(show, FLOW, 0)).toEqual({ display: 'none' })
  })

  it('reads no binding it cannot read, which draws the element as the drawing does', () => {
    for (const attributes of [
      { 'data-bind-fill': '0:red;1:blue' },
      { 'data-bind': 'flow' },
      { 'data-bind': 'readout:lobule.o2', 'data-bind-fill': '0:red;1:blue' },
      { 'data-bind': 'flow', 'data-bind-fill': '0:red;1:blue', 'data-bind-show': '1' },
      { 'data-bind': 'flow', 'data-bind-fill': '1:red;0:blue' },
      { 'data-bind': 'flow', 'data-bind-fill': '0:red' },
      { 'data-bind': 'flow', 'data-bind-speed': '0:2' },
      { 'data-bind': 'flow', 'data-bind-opacity': '2:1' },
      { 'data-bind': 'flow', 'data-bind-show': 'one' },
    ]) {
      expect(readBinding(element(attributes)), JSON.stringify(attributes)).toBeNull()
    }
  })
})

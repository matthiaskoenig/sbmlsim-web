// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import type { AppFigure } from './contract'
import { FIGURE_TAG } from './index'
import type { SbmlsimFigureHTMLElement } from './index'

// A neutral drawing: a group `li` with a chip `sub:gli` inside, a chip with no
// group around it, a decoration which opens nothing and an element without a key.
const SVG = `<svg viewBox="0 0 10 10">
  <g data-k="li" id="group"><rect data-k="sub:gli" id="chip"></rect><rect id="bare"></rect></g>
  <rect data-k="sub:out" id="outside"></rect>
  <rect data-k="frame" id="frame"></rect>
  <g data-k="ki" id="kidney"><rect data-k="sub:gli" id="chip2"></rect><g data-k="deep"><rect data-k="leaf" id="leaf"></rect></g><rect data-k="mark" id="decor"></rect></g>
</svg>`

/** The figure of a test with the given map of panels. */
function figureOf(panels: Record<string, string[]>): AppFigure {
  return { svg: SVG, title: 'a figure', credit: '', panels, knobs: {}, values: {} }
}

const selections: string[] = []

/** Put the element in the page with a figure and the paths on screen. */
async function figureElement(
  panels: Record<string, string[]>,
  marked: string[] = [],
): Promise<SbmlsimFigureHTMLElement> {
  const element = document.createElement(FIGURE_TAG)
  element.addEventListener('sbmlsim-figure-select', (event) => {
    selections.push((event as CustomEvent<{ key: string }>).detail.key)
  })
  document.body.append(element)
  element.figure = figureOf(panels)
  element.marked = marked
  await settled()
  return element
}

/** Let vue render and the element decorate the drawing. */
async function settled(): Promise<void> {
  for (let round = 0; round < 4; round += 1) {
    await Promise.resolve()
    await nextTick()
  }
}

/** The root of the element's own tree. */
function root(element: SbmlsimFigureHTMLElement): ShadowRoot {
  if (element.shadowRoot === null) {
    throw new Error('the element has no shadow root')
  }
  return element.shadowRoot
}

/** Click what the selector finds in the drawing. */
function click(element: SbmlsimFigureHTMLElement, selector: string): void {
  const target = root(element).querySelector(selector)
  if (target === null) {
    throw new Error(`no '${selector}' in the drawing`)
  }
  target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

/** The ids of the marked elements. */
function marked(element: SbmlsimFigureHTMLElement): string[] {
  return [...root(element).querySelectorAll('.k-marked')].map(
    (one) => one.getAttribute('data-k') ?? '',
  )
}

/** The overlay of the element, the dialog the enlarged drawing moves into. */
function overlay(element: SbmlsimFigureHTMLElement): HTMLDialogElement {
  const dialog = root(element).querySelector('dialog')
  if (dialog === null) {
    throw new Error('the element has no overlay')
  }
  return dialog
}

/** Whether the drawing sits inside what the selector finds. */
function inside(element: SbmlsimFigureHTMLElement, selector: string): boolean {
  const box = root(element).querySelector(selector)
  const drawing = root(element).querySelector('.drawing')
  return box !== null && drawing !== null && box.contains(drawing)
}

/** Press what the selector finds in the element's own tree. */
function press(element: SbmlsimFigureHTMLElement, selector: string): void {
  const target = root(element).querySelector(selector)
  if (target === null) {
    throw new Error(`no '${selector}' in the element`)
  }
  target.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

afterEach(() => {
  selections.length = 0
  document.body.replaceChildren()
})

describe('the figure element', () => {
  it('reports the path of the keys of what was clicked', async () => {
    const element = await figureElement({ 'li/sub:gli': ['li_gli'] })
    click(element, '[data-k="sub:gli"]')
    expect(selections).toEqual(['li/sub:gli'])
  })

  it('falls back to the shorter path when the longer one is not in the map', async () => {
    const element = await figureElement({ li: ['li_all'] })
    click(element, '[data-k="sub:gli"]')
    expect(selections).toEqual(['li'])
  })

  it('reports nothing for an element which carries no key', async () => {
    const element = await figureElement({ li: ['li_all'] })
    click(element, '#outside')
    click(element, 'svg')
    expect(selections).toEqual([])
  })

  it('reports nothing for a decoration and a key which opens no panel', async () => {
    const element = await figureElement({ frame: [], 'li/sub:gli': ['li_gli'] })
    click(element, '#frame')
    click(element, '#bare')
    expect(selections).toEqual([])
    expect(root(element).querySelector('#frame')?.classList.contains('k-live')).toBe(false)
    expect(root(element).querySelector('#frame')?.hasAttribute('tabindex')).toBe(false)
  })

  it('reports a key which opens several panels once', async () => {
    const element = await figureElement({ li: ['li_a', 'li_b'] })
    click(element, '#group')
    expect(selections).toEqual(['li'])
  })

  it('marks every path it is told is on screen', async () => {
    const element = await figureElement({ 'li/sub:gli': ['li_gli'], li: ['li_all'] }, [
      'li/sub:gli',
    ])
    expect(marked(element)).toEqual(['sub:gli'])
    expect(root(element).querySelector('#chip')?.getAttribute('aria-pressed')).toBe('true')
    expect(root(element).querySelector('#group')?.getAttribute('aria-pressed')).toBe('false')
  })

  it('follows the marks as they change, and still reports a click on a marked path', async () => {
    const element = await figureElement({ li: ['li_all'], 'sub:out': ['out'] }, ['li'])
    expect(marked(element)).toEqual(['li'])
    element.marked = ['sub:out']
    await settled()
    expect(marked(element)).toEqual(['sub:out'])
    click(element, '#outside')
    expect(selections).toEqual(['sub:out'])
  })

  it('reports a press of Enter on a control and ignores one on a decoration', async () => {
    const element = await figureElement({ li: ['li_all'], frame: [] })
    root(element)
      .querySelector('#group')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    root(element)
      .querySelector('#frame')
      ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(selections).toEqual(['li'])
  })

  it('draws nothing without a figure', async () => {
    const element = await figureElement({})
    element.figure = null
    await settled()
    expect(root(element).querySelector('svg')).toBeNull()
  })

  it('reports the chip inside a group whose key opens several panels', async () => {
    const element = await figureElement({ li: ['li_a', 'li_b'], 'li/sub:gli': ['li_gli'] })
    click(element, '#chip')
    expect(selections).toEqual(['li/sub:gli'])
  })

  it('falls back to the group from a decoration nested in it', async () => {
    const element = await figureElement({ ki: ['ki_all'], 'ki/mark': [] })
    click(element, '#decor')
    expect(selections).toEqual(['ki'])
    expect(root(element).querySelector('#decor')?.classList.contains('k-live')).toBe(false)
  })

  it('reads a path of three levels', async () => {
    const element = await figureElement({ 'ki/deep/leaf': ['leaf'], 'ki/deep': ['deep'] })
    click(element, '#leaf')
    expect(selections).toEqual(['ki/deep/leaf'])
  })

  it('tells the same child key under two groups apart', async () => {
    const element = await figureElement({ 'li/sub:gli': ['in_li'], 'ki/sub:gli': ['in_ki'] }, [
      'ki/sub:gli',
    ])
    click(element, '#chip')
    click(element, '#chip2')
    expect(selections).toEqual(['li/sub:gli', 'ki/sub:gli'])
    expect([...root(element).querySelectorAll('.k-marked')].map((one) => one.id)).toEqual(['chip2'])
  })

  it('does not mark a path which opens nothing', async () => {
    const element = await figureElement({ frame: [], li: ['li_all'] }, ['frame', 'li'])
    expect(marked(element)).toEqual(['li'])
  })

  it('names a control by its label, and by its path without one', async () => {
    const element = await figureElement({ li: ['li_all'], 'li/sub:gli': ['li_gli'] })
    element.labels = { li: 'Liver' }
    await settled()
    expect(root(element).querySelector('#group')?.getAttribute('aria-label')).toBe('Liver')
    expect(root(element).querySelector('#chip')?.getAttribute('aria-label')).toBe('li/sub:gli')
    expect(root(element).querySelector('#frame')?.hasAttribute('aria-label')).toBe(false)
  })

  it('applies the marks again to a replaced drawing and to one which comes back', async () => {
    const element = await figureElement({ li: ['li_all'] }, ['li'])
    element.figure = {
      ...figureOf({ li: ['li_all'] }),
      svg: SVG.replace('id="group"', 'id="again"'),
    }
    await settled()
    expect(marked(element)).toEqual(['li'])
    expect(root(element).querySelector('#again')?.classList.contains('k-marked')).toBe(true)
    element.figure = null
    await settled()
    expect(root(element).querySelector('svg')).toBeNull()
    element.figure = figureOf({ li: ['li_all'] })
    await settled()
    expect(marked(element)).toEqual(['li'])
    click(element, '#group')
    expect(selections).toEqual(['li'])
  })

  it('enlarges the drawing when it is clicked beside its controls', async () => {
    const element = await figureElement({ 'li/sub:gli': ['li_gli'] })
    click(element, '#bare')
    await settled()
    expect(selections).toEqual([])
    expect(overlay(element).open).toBe(true)
    expect(inside(element, 'dialog')).toBe(true)
  })

  it('keeps the height of the figure while the drawing is away', async () => {
    const element = await figureElement({ 'li/sub:gli': ['li_gli'] })
    const frame = root(element).querySelector<HTMLElement>('.frame')
    if (frame === null) {
      throw new Error("no '.frame' in the element")
    }
    expect(frame.style.minHeight).toBe('')
    click(element, '#bare')
    await settled()
    expect(frame.style.minHeight).not.toBe('')
    press(element, '.close')
    await settled()
    expect(frame.style.minHeight).toBe('')
  })

  it('keeps one drawing when it is enlarged', async () => {
    const element = await figureElement({ 'li/sub:gli': ['li_gli'] })
    click(element, '#bare')
    await settled()
    expect(root(element).querySelectorAll('.drawing')).toHaveLength(1)
    expect(root(element).querySelectorAll('.drawing svg')).toHaveLength(1)
  })

  it('enlarges the drawing from the button of the figure', async () => {
    const element = await figureElement({ li: ['li_all'] })
    press(element, '.zoom')
    await settled()
    expect(overlay(element).open).toBe(true)
    expect(selections).toEqual([])
  })

  it('does not enlarge the drawing when a control is clicked', async () => {
    const element = await figureElement({ 'li/sub:gli': ['li_gli'] })
    click(element, '[data-k="sub:gli"]')
    await settled()
    expect(selections).toEqual(['li/sub:gli'])
    expect(overlay(element).open).toBe(false)
  })

  it('reports the key of a control of the enlarged drawing and closes the overlay', async () => {
    const element = await figureElement({ 'li/sub:gli': ['li_gli'] })
    click(element, '#bare')
    await settled()
    click(element, '[data-k="sub:gli"]')
    await settled()
    expect(selections).toEqual(['li/sub:gli'])
    expect(overlay(element).open).toBe(false)
    expect(inside(element, 'dialog')).toBe(false)
  })

  it('closes the overlay from its button and from a click beside the drawing', async () => {
    const element = await figureElement({ li: ['li_all'] })
    press(element, '.zoom')
    await settled()
    press(element, '.close')
    await settled()
    expect(overlay(element).open).toBe(false)
    press(element, '.zoom')
    await settled()
    press(element, 'dialog')
    await settled()
    expect(overlay(element).open).toBe(false)
    expect(selections).toEqual([])
  })

  describe('at the size of the window', () => {
    /** Give the window of happy-dom a size, which the dialog fits the drawing into. */
    function viewport(width: number, height: number): void {
      ;(
        window as unknown as {
          happyDOM: { setViewport: (size: { width: number; height: number }) => void }
        }
      ).happyDOM.setViewport({ width, height })
    }

    /** A drawing of the size of a whole-body figure, whose labels are 8 to 12 px at its size. */
    const WIDE = `<svg width="1460" height="818" viewBox="0 0 1460 818"><g data-k="li" id="liver"><rect id="organ"></rect></g></svg>`

    /** Put a figure of the given drawing in a window of the given size and enlarge it. */
    async function enlargedIn(
      svg: string,
      width: number,
      height: number,
    ): Promise<SbmlsimFigureHTMLElement> {
      viewport(width, height)
      const element = document.createElement(FIGURE_TAG)
      element.addEventListener('sbmlsim-figure-select', (event) => {
        selections.push((event as CustomEvent<{ key: string }>).detail.key)
      })
      document.body.append(element)
      element.figure = {
        svg,
        title: 'a figure',
        credit: '',
        panels: { li: ['li_all'] },
        knobs: {},
        values: {},
      }
      await settled()
      press(element, '.zoom')
      await settled()
      return element
    }

    /** The stage of the dialog the drawing moves into. */
    function stage(element: SbmlsimFigureHTMLElement): HTMLElement {
      const found = root(element).querySelector<HTMLElement>('.stage')
      if (found === null) {
        throw new Error("no '.stage' in the element")
      }
      return found
    }

    afterEach(() => {
      viewport(1024, 768)
    })

    it('draws a wide drawing at its own size on a phone, which the stage pans over', async () => {
      const element = await enlargedIn(WIDE, 390, 844)
      expect(overlay(element).open).toBe(true)
      expect(stage(element).classList.contains('actual')).toBe(true)
      expect(stage(element).style.getPropertyValue('--_drawn-width')).toBe('1460px')
      expect(stage(element).style.getPropertyValue('--_drawn-height')).toBe('818px')
      const scale = root(element).querySelector('.scale')
      expect(scale?.getAttribute('aria-pressed')).toBe('true')
      expect(scale?.getAttribute('aria-label')).toBe('Fit the figure into the window')
      // the button fits it into the window, and draws it at its own size again
      press(element, '.scale')
      await settled()
      expect(stage(element).classList.contains('actual')).toBe(false)
      expect(scale?.getAttribute('aria-label')).toBe('Show the figure at a readable size')
      press(element, '.scale')
      await settled()
      expect(stage(element).classList.contains('actual')).toBe(true)
      // a control of the drawing at its own size still reports its path and closes the dialog
      click(element, '#organ')
      await settled()
      expect(selections).toEqual(['li'])
      expect(overlay(element).open).toBe(false)
    })

    it('opens a drawing at its own size centred on what it draws, and a fitted one at its corner', async () => {
      // a layout as a browser makes it: a stage of 348 x 731 px at the corner of the window, a
      // backdrop as large as the drawing, a label at its corner and an organ in its middle
      const boxes: Record<string, [number, number, number, number]> = {
        stage: [0, 0, 348, 731],
        svg: [0, 0, 1460, 818],
        backdrop: [0, 0, 1460, 818],
        label: [20, 30, 100, 12],
        liver: [600, 300, 200, 200],
      }
      const key = (one: Element): string =>
        one.classList.contains('stage')
          ? 'stage'
          : one.tagName.toLowerCase() === 'svg'
            ? 'svg'
            : one.id
      const spies: { mockRestore: () => void }[] = [
        vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
          this: Element,
        ) {
          const [x, y, width, height] = boxes[key(this)] ?? [0, 0, 0, 0]
          return new DOMRect(x, y, width, height)
        }),
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(348),
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(731),
      ]
      const scrolls: unknown[] = []
      spies.push(
        vi.spyOn(Element.prototype, 'scrollTo').mockImplementation(function (
          this: Element,
          ...given: unknown[]
        ) {
          if (this.classList.contains('stage')) {
            scrolls.push(given[0])
          }
        }),
      )
      try {
        const element = await enlargedIn(
          '<svg width="1460" height="818" viewBox="0 0 1460 818">' +
            '<rect id="backdrop" width="1460" height="818"></rect>' +
            '<text id="label">a label</text>' +
            '<g data-k="li" id="liver"><rect id="organ"></rect></g></svg>',
          390,
          844,
        )
        expect(stage(element).classList.contains('actual')).toBe(true)
        // the centre of the label and the organ, 410 px across, in the middle of the stage; the
        // content is less tall than the stage, so it is not scrolled down
        expect(scrolls).toEqual([{ left: 410 - 174, top: 0 }])
        // fitted into the window it starts at its corner, and at its own size again centred
        press(element, '.scale')
        await settled()
        expect(scrolls.at(-1)).toEqual({ left: 0, top: 0 })
        press(element, '.scale')
        await settled()
        expect(scrolls.at(-1)).toEqual({ left: 410 - 174, top: 0 })
      } finally {
        for (const one of spies) {
          one.mockRestore()
        }
      }
    })

    it('fits the drawing into a wide window, where its labels stay legible', async () => {
      const element = await enlargedIn(WIDE, 1440, 1000)
      expect(stage(element).classList.contains('actual')).toBe(false)
      expect(root(element).querySelector('.scale')?.getAttribute('aria-pressed')).toBe('false')
    })

    it('reads the size of a drawing which has a viewBox and no width', async () => {
      const element = await enlargedIn(
        '<svg viewBox="0 0 1460 818"><g data-k="li"></g></svg>',
        390,
        844,
      )
      expect(stage(element).style.getPropertyValue('--_drawn-width')).toBe('1460px')
      // a small drawing fits a phone at any size
      shrinkAll()
      const small = await enlargedIn(SVG, 390, 844)
      expect(stage(small).classList.contains('actual')).toBe(false)
    })

    it('keeps the buttons of the dialog above the drawing and opens with the focus on its close', async () => {
      const element = await enlargedIn(WIDE, 390, 844)
      const head = root(element).querySelector('.head')
      expect(head?.querySelector('.close')).not.toBeNull()
      expect(head?.querySelector('.scale')).not.toBeNull()
      expect(head?.contains(root(element).querySelector('.drawing'))).toBe(false)
      expect(root(element).querySelector('.close')?.hasAttribute('autofocus')).toBe(true)
    })

    it('opens a drawing whose labels are smaller than readable at the scale which reads them', async () => {
      // labels of 8 px at the size of the drawing, which the dialog draws at 11 px: 11 / 8 of it
      const element = await enlargedIn(
        '<svg width="1460" height="818" viewBox="0 0 1460 818">' +
          '<g data-k="li"><text style="font-size: 8px">liver</text></g>' +
          '<text style="font-size: 30px">a title of no control</text></svg>',
        390,
        844,
      )
      expect(stage(element).classList.contains('actual')).toBe(true)
      expect(stage(element).style.getPropertyValue('--_drawn-width')).toBe('2007.5px')
      expect(stage(element).style.getPropertyValue('--_drawn-height')).toBe('1124.75px')
    })

    it('reads the labels in the units of the viewBox of the drawing', async () => {
      // a drawing of 1460 px whose viewBox is twice as wide: its labels of 16 units are 8 px
      const element = await enlargedIn(
        '<svg width="1460" height="818" viewBox="0 0 2920 1636">' +
          '<g data-k="li"><text style="font-size: 16px">liver</text></g></svg>',
        390,
        844,
      )
      expect(stage(element).style.getPropertyValue('--_drawn-width')).toBe('2007.5px')
    })

    describe('on a phone', () => {
      /** Lay the figure out as wide as given, the box which holds the drawing in the page. */
      function laidOut(width: number): { mockRestore: () => void } {
        return vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
          this: Element,
        ) {
          return new DOMRect(0, 0, this.classList.contains('frame') ? width : 0, 0)
        })
      }

      /** Put a figure of the whole-body drawing in the page of a phone. */
      async function placed(): Promise<SbmlsimFigureHTMLElement> {
        viewport(390, 844)
        const element = document.createElement(FIGURE_TAG)
        element.addEventListener('sbmlsim-figure-select', (event) => {
          selections.push((event as CustomEvent<{ key: string }>).detail.key)
        })
        document.body.append(element)
        element.figure = {
          svg: WIDE,
          title: 'a figure',
          credit: '',
          panels: { li: ['li_all'] },
          knobs: {},
          values: {},
        }
        await settled()
        return element
      }

      /** Tap what the selector finds in the drawing, a click of a pointer. */
      function tap(element: SbmlsimFigureHTMLElement, selector: string): void {
        root(element)
          .querySelector(selector)
          ?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
      }

      it('opens the sheet of a region of knobs on a tap of the preview, without enlarging it', async () => {
        const spy = laidOut(358)
        try {
          viewport(390, 844)
          const element = document.createElement(FIGURE_TAG)
          document.body.append(element)
          element.figure = {
            svg: `<svg width="1460" height="818" viewBox="0 0 1460 818"><g data-k="pump" id="pump"><rect id="rotor"></rect></g><g data-k="li" id="liver"><rect id="organ"></rect></g></svg>`,
            title: 'a circuit',
            credit: '',
            panels: { li: ['li_all'] },
            knobs: { pump: ['flow'] },
            values: {},
          }
          ;(element as unknown as { knobs: unknown }).knobs = [
            {
              id: 'flow',
              label: 'perfusate flow',
              target: 'Q',
              unit: 'ml/min',
              kind: 'range',
              min: 0.25,
              max: 2,
              steps: 8,
              choices: [],
              default: 1,
            },
          ]
          await settled()
          expect(root(element).querySelector('.frame')?.classList.contains('preview')).toBe(true)
          tap(element, '#rotor')
          await settled()
          expect(overlay(element).open).toBe(false)
          const sheet = root(element).querySelector<HTMLDialogElement>('.knob-sheet')
          expect(sheet?.open).toBe(true)
          // any other part of the preview still enlarges it
          sheet?.close()
          tap(element, '#organ')
          await settled()
          expect(overlay(element).open).toBe(true)
        } finally {
          spy.mockRestore()
        }
      })

      it('enlarges the drawing on a tap of an organ, which it does not pick', async () => {
        const spy = laidOut(358)
        try {
          const element = await placed()
          expect(root(element).querySelector('.frame')?.classList.contains('preview')).toBe(true)
          expect(root(element).querySelector('.hint')?.textContent).toContain('Tap to enlarge')
          tap(element, '#organ')
          await settled()
          expect(overlay(element).open).toBe(true)
          expect(selections).toEqual([])
          // the organ is picked in the enlarged drawing, which closes
          tap(element, '#organ')
          await settled()
          expect(selections).toEqual(['li'])
          expect(overlay(element).open).toBe(false)
        } finally {
          spy.mockRestore()
        }
      })

      it('opens the enlarged drawing centred on where the tap landed', async () => {
        // the drawing of 1460 x 818 px drawn 358 px wide in the page, and at its own size in a
        // stage of 348 x 731 px once it is enlarged
        let enlargedNow = false
        const spies: { mockRestore: () => void }[] = [
          vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
            this: Element,
          ) {
            if (this.classList.contains('frame')) {
              return new DOMRect(0, 0, 358, 200)
            }
            if (this.classList.contains('stage')) {
              return new DOMRect(0, 0, 348, 731)
            }
            if (this.tagName.toLowerCase() === 'svg') {
              return enlargedNow ? new DOMRect(0, 0, 1460, 818) : new DOMRect(0, 100, 358, 200)
            }
            return new DOMRect(0, 0, 0, 0)
          }),
          vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(348),
          vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(731),
        ]
        const scrolls: unknown[] = []
        spies.push(
          vi.spyOn(Element.prototype, 'scrollTo').mockImplementation(function (
            this: Element,
            ...given: unknown[]
          ) {
            if (this.classList.contains('stage')) {
              scrolls.push(given[0])
            }
          }),
        )
        try {
          const element = await placed()
          // a tap at 80 % of the width and half of the height of the drawing in the page
          const organ = root(element).querySelector('#organ')
          enlargedNow = false
          const tapped = new MouseEvent('click', {
            bubbles: true,
            detail: 1,
            clientX: 0.8 * 358,
            clientY: 100 + 0.5 * 200,
          })
          organ?.dispatchEvent(tapped)
          enlargedNow = true
          await settled()
          expect(overlay(element).open).toBe(true)
          // that point of the drawing at its own size, 1168 x 409 px, in the middle of the stage
          expect(scrolls).toEqual([{ left: 1168 - 174, top: 409 - 365.5 }])
          // fitted and back at a readable size, it is centred on what it draws again
          press(element, '.scale')
          await settled()
          press(element, '.scale')
          await settled()
          expect(scrolls.at(-1)).not.toEqual({ left: 1168 - 174, top: 409 - 365.5 })
        } finally {
          for (const one of spies) {
            one.mockRestore()
          }
        }
      })

      it('enlarges the drawing on a tap of its hint', async () => {
        const spy = laidOut(358)
        try {
          const element = await placed()
          press(element, '.hint')
          await settled()
          expect(overlay(element).open).toBe(true)
          expect(selections).toEqual([])
        } finally {
          spy.mockRestore()
        }
      })

      it('lets the keyboard and a screen reader pick the organ they are on', async () => {
        const spy = laidOut(358)
        try {
          const element = await placed()
          // a click of no pointer, as a screen reader sends it
          click(element, '#organ')
          await settled()
          expect(selections).toEqual(['li'])
          expect(overlay(element).open).toBe(false)
          root(element)
            .querySelector('#liver')
            ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
          await settled()
          expect(selections).toEqual(['li', 'li'])
          expect(overlay(element).open).toBe(false)
        } finally {
          spy.mockRestore()
        }
      })

      it('keeps the click of an organ in a figure wider than a phone', async () => {
        const spy = laidOut(590)
        try {
          const element = await placed()
          expect(root(element).querySelector('.frame')?.classList.contains('preview')).toBe(false)
          expect(root(element).querySelector('.hint')).toBeNull()
          tap(element, '#organ')
          await settled()
          expect(selections).toEqual(['li'])
          expect(overlay(element).open).toBe(false)
        } finally {
          spy.mockRestore()
        }
      })
    })

    /** Close every dialog of the page, so the next one opens alone. */
    function shrinkAll(): void {
      document.body.replaceChildren()
    }
  })

  it('has no overlay and no button without a figure', async () => {
    const element = document.createElement(FIGURE_TAG)
    document.body.append(element)
    await settled()
    expect(root(element).querySelector('dialog')).toBeNull()
    expect(root(element).querySelector('.zoom')).toBeNull()
  })

  it('draws a figure which is given before the element is in the page', async () => {
    const element = document.createElement(FIGURE_TAG)
    element.figure = figureOf({ li: ['li_all'] })
    element.marked = ['li']
    document.body.append(element)
    await settled()
    expect(marked(element)).toEqual(['li'])
  })
})

describe('the regions of knobs of the figure', () => {
  const FLOW = {
    id: 'flow',
    label: 'perfusate flow',
    target: 'Q',
    unit: 'ml/min',
    kind: 'range' as const,
    min: 0.25,
    max: 2,
    steps: 8,
    choices: [],
    default: 1,
  }

  /** The drawing of a circuit: a pump of `data-k`, an oxygenator of the renderer and a liver. */
  const CIRCUIT = `<svg viewBox="0 0 320 120">
    <g data-k="pump" id="pump"><circle cx="40" cy="60" r="22"></circle><text font-size="11">pump</text></g>
    <g class="sbmlsim-element" data-element="oxygenator" id="oxy"><rect x="110" y="38" width="50" height="44"></rect></g>
    <g data-k="liver" id="liver"><path d="M220 40 h60 l10 20 l-10 20 h-60 z"></path></g>
  </svg>`

  const knobEvents: { knob: string; value: number; release: boolean }[] = []

  /** Put the figure of the circuit in the page, the frame of the figure of a width. */
  async function circuit(width: number): Promise<SbmlsimFigureHTMLElement> {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const measured = this.classList.contains('frame') ? width : 40
      return new DOMRect(0, 0, measured, 120)
    })
    const element = document.createElement(FIGURE_TAG)
    element.addEventListener('sbmlsim-figure-select', (event) => {
      selections.push((event as CustomEvent<{ key: string }>).detail.key)
    })
    element.addEventListener('sbmlsim-figure-knob', (event) => {
      knobEvents.push((event as CustomEvent<(typeof knobEvents)[number]>).detail)
    })
    document.body.append(element)
    element.figure = {
      svg: CIRCUIT,
      title: 'Perfusion circuit',
      credit: '',
      panels: { liver: ['lobule'] },
      knobs: { pump: ['flow'], oxygenator: ['flow'] },
      values: { pump: 'flow' },
    }
    ;(element as unknown as { knobs: unknown }).knobs = [FLOW]
    ;(element as unknown as { settings: unknown }).settings = { flow: 1 }
    await settled()
    return element
  }

  afterEach(() => {
    vi.restoreAllMocks()
    knobEvents.length = 0
  })

  it('a knob region opens its knobs in a popover at desktop width', async () => {
    const element = await circuit(900)
    const pump = root(element).querySelector('[data-k="pump"]')
    expect(pump?.getAttribute('role')).toBe('button')
    expect(pump?.getAttribute('aria-haspopup')).toBe('dialog')
    expect(pump?.getAttribute('aria-label')).toBe('Settings: perfusate flow')
    click(element, '#pump circle')
    await settled()
    const pop = root(element).querySelector('.knob-pop')
    expect(pop).not.toBeNull()
    expect(pop?.getAttribute('role')).toBe('dialog')
    expect(pop?.querySelector('input[type="range"]')).not.toBeNull()
    expect(root(element).querySelector<HTMLDialogElement>('.knob-sheet')?.open).toBe(false)
    // the popover stays inside the figure
    const left = Number.parseFloat((pop as HTMLElement).style.left)
    expect(left).toBeGreaterThanOrEqual(0)
    expect(left).toBeLessThanOrEqual(900 - 280)
    // a click on the pump opens no panel
    expect(selections).toEqual([])
  })

  it('a knob region opens its knobs in a sheet at phone width', async () => {
    const element = await circuit(360)
    click(element, '#pump circle')
    await settled()
    expect(root(element).querySelector('.knob-pop')).toBeNull()
    const sheet = root(element).querySelector<HTMLDialogElement>('.knob-sheet')
    expect(sheet?.open).toBe(true)
    expect(sheet?.querySelector('input[type="range"]')).not.toBeNull()
  })

  it('opens the knobs of a region of a drawing of the renderer by its element id', async () => {
    const element = await circuit(900)
    expect(root(element).querySelector('#oxy')?.getAttribute('role')).toBe('button')
    click(element, '#oxy rect')
    await settled()
    expect(root(element).querySelector('.knob-pop')).not.toBeNull()
  })

  it('reports a movement of a control of a region as a knob of the page', async () => {
    const element = await circuit(900)
    click(element, '#pump circle')
    await settled()
    const slider = root(element).querySelector<HTMLInputElement>('.knob-pop input[type="range"]')
    if (slider === null) {
      throw new Error('no control')
    }
    slider.value = '1.5'
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    expect(knobEvents.at(-1)).toMatchObject({ knob: 'flow', release: true })
    expect(knobEvents.at(-1)?.value).toBeCloseTo(1.5, 1)
  })

  it('prints the value of a knob beside its region and updates it live', async () => {
    const element = await circuit(900)
    const value = (): string =>
      root(element).querySelector('[data-k="pump"] .k-value')?.textContent ?? ''
    expect(value()).toBe('1 ml/min')
    ;(element as unknown as { settings: unknown }).settings = { flow: 1.75 }
    await settled()
    expect(value()).toBe('1.75 ml/min')
    expect(root(element).querySelectorAll('.k-value')).toHaveLength(1)
  })

  it('says beside its region and in its control that the page scans a knob', async () => {
    const element = await circuit(900)
    const value = (): string =>
      root(element).querySelector('[data-k="pump"] .k-value')?.textContent ?? ''
    ;(element as unknown as { scanned: string }).scanned = 'flow'
    await settled()
    expect(value()).toBe('scanned')
    click(element, '#pump circle')
    await settled()
    const slider = root(element).querySelector<HTMLInputElement>('.knob-pop input[type="range"]')
    expect(slider?.disabled).toBe(true)
    ;(element as unknown as { scanned: string }).scanned = ''
    await settled()
    expect(value()).toBe('1 ml/min')
  })

  it('gives a control of a group a box over its parts which takes its clicks in any browser', async () => {
    const proto = SVGGraphicsElement.prototype as unknown as {
      getBBox?: () => DOMRect
    }
    const before = proto.getBBox
    proto.getBBox = () => new DOMRect(18, 38, 44, 50)
    try {
      const element = await circuit(900)
      const hit = root(element).querySelector('[data-k="pump"] > .k-hit')
      expect(hit?.getAttribute('pointer-events')).toBe('all')
      expect(hit?.getAttribute('fill')).toBe('none')
      expect([hit?.getAttribute('x'), hit?.getAttribute('width')]).toEqual(['18', '44'])
      // one box per control, also after the figure is decorated again
      ;(element as unknown as { knobs: unknown }).knobs = [FLOW]
      await settled()
      expect(root(element).querySelectorAll('[data-k="pump"] .k-hit')).toHaveLength(1)
      // a click on the box inside the outline opens the knobs of the region
      root(element)
        .querySelector('[data-k="pump"] > .k-hit')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await settled()
      expect(root(element).querySelector('.knob-pop')).not.toBeNull()
    } finally {
      if (before === undefined) {
        delete proto.getBBox
      } else {
        proto.getBBox = before
      }
    }
  })

  it('keeps the value beside a region and the box of its clicks still over repeated picks', async () => {
    // the boxes a browser measures: of a shape from its attributes, of a group the union of its
    // children, the box of its clicks and its printed value among them
    const proto = SVGGraphicsElement.prototype as unknown as {
      getBBox?: (this: Element) => DOMRect
    }
    const before = proto.getBBox
    const number = (one: Element, name: string): number => Number(one.getAttribute(name) ?? 0)
    const boxOf = (one: Element): DOMRect => {
      switch (one.localName) {
        case 'circle':
          return new DOMRect(
            number(one, 'cx') - number(one, 'r'),
            number(one, 'cy') - number(one, 'r'),
            2 * number(one, 'r'),
            2 * number(one, 'r'),
          )
        case 'text':
          return new DOMRect(number(one, 'x') - 15, number(one, 'y') - 11, 30, 12)
        case 'rect':
          return new DOMRect(
            number(one, 'x'),
            number(one, 'y'),
            number(one, 'width'),
            number(one, 'height'),
          )
        default: {
          const boxes = [...one.children].map(boxOf)
          const left = Math.min(...boxes.map((box) => box.x))
          const top = Math.min(...boxes.map((box) => box.y))
          const right = Math.max(...boxes.map((box) => box.x + box.width))
          const bottom = Math.max(...boxes.map((box) => box.y + box.height))
          return new DOMRect(left, top, right - left, bottom - top)
        }
      }
    }
    proto.getBBox = function (this: Element) {
      return boxOf(this)
    }
    try {
      const element = await circuit(900)
      const state = (): (string | null | undefined)[] => {
        const label = root(element).querySelector('[data-k="pump"] .k-value')
        const hit = root(element).querySelector('[data-k="pump"] > .k-hit')
        return [label?.getAttribute('y'), hit?.getAttribute('y'), hit?.getAttribute('height')]
      }
      const first = state()
      expect(first.every((one) => one !== null && one !== undefined)).toBe(true)
      for (let round = 0; round < 5; round += 1) {
        click(element, '#pump circle')
        await settled()
        ;(element as unknown as { settings: unknown }).settings = { flow: 1 + round / 10 }
        ;(element as unknown as { knobs: unknown }).knobs = [{ ...FLOW }]
        await settled()
        root(element)
          .querySelector('.knob-pop')
          ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        await settled()
        expect(state()).toEqual(first)
      }
    } finally {
      if (before === undefined) {
        delete proto.getBBox
      } else {
        proto.getBBox = before
      }
    }
  })

  it('places the box of the clicks of a group over its parts through their transforms', async () => {
    // the organ of a body drawing: a label, and an icon placed by a transform, which `getBBox`
    // measures in its own space; the box of the clicks, and with it the focus outline of the
    // group, is the box of both in the space of the group and does not reach left of the label
    const proto = SVGGraphicsElement.prototype as unknown as {
      getBBox?: (this: Element) => DOMRect
    }
    const before = proto.getBBox
    proto.getBBox = function (this: Element) {
      return this.localName === 'text' ? new DOMRect(236, 1, 33, 15) : new DOMRect(-11, -11, 22, 22)
    }
    try {
      const element = await circuit(900)
      const icon = root(element).querySelector('#pump circle')
      expect(icon).not.toBeNull()
      Object.defineProperty(icon, 'transform', {
        value: {
          baseVal: { consolidate: () => ({ matrix: { a: 1, b: 0, c: 0, d: 1, e: 305, f: 8 } }) },
        },
      })
      // decorated again, as every change of the knobs decorates the figure
      ;(element as unknown as { knobs: unknown }).knobs = [{ ...FLOW }]
      await settled()
      const hit = root(element).querySelector('[data-k="pump"] > .k-hit')
      const box = ['x', 'y', 'width', 'height'].map((name) => Number(hit?.getAttribute(name)))
      expect(box).toEqual([236, -3, 80, 22])
    } finally {
      if (before === undefined) {
        delete proto.getBBox
      } else {
        proto.getBBox = before
      }
    }
  })

  it('keeps the regions of panels as they are', async () => {
    const element = await circuit(900)
    click(element, '#liver path')
    expect(selections).toEqual(['liver'])
  })
})

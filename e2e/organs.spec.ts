import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The cards of the organs of a whole-body page: the panels a reader picks on the drawing of a
// body, small and two or more to a row. The glimepiride example (`docs/examples/glimepiride`),
// which simulates in the page, is staged as such a page: its drawing opens a card of the liver
// and one of the kidney, whose curves carry the labels of the organs of the HCTZ body model (the
// kidney five, which share their start in pairs), so a legend of many entries goes below a plot
// of a narrow card as it does there.

/** The page of the example. */
const PAGE = '/examples/glimepiride/app.html'
/** The labels of the curves of the cards, the ones of the HCTZ body model. */
const ORGANS: Record<string, string[]> = {
  liver: ['plasma', 'tissue', 'tissue unbound'],
  kidney: ['plasma', 'interstitium', 'cells', 'interstitium unbound', 'cells unbound'],
}
/** The selections of the example the curves of the cards draw, in turn. */
const SELECTIONS = ['Carm_gli', 'Carm_gli_m1', 'Carm_gli_m2']
/**
 * The least height of the plot under a legend below it, on a wide page and on a phone: a page of
 * small panels with the drawing of a body is a dashboard, whose compact cards keep a plot of 120
 * px (`MIN_COMPACT_PLOT` of the panel) on every screen.
 */
const LEAST = { desktop: 120, phone: 120 }

/**
 * Stage the example as a whole-body page whose drawing opens the cards of `ORGANS`.
 *
 * @param page the page
 * @param size the size of the cards of the page: `small`, a dashboard whose cards are compact,
 *   or `regular`, whose cards carry the line of their run
 */
async function stage(page: Page, size: 'small' | 'regular' = 'small'): Promise<void> {
  await page.route('**/examples/glimepiride/bundle/bundle.json', async (route) => {
    const response = await route.fetch()
    const bundle = (await response.json()) as {
      answers: Record<
        string,
        {
          app: {
            pages: { panels: string[]; figure?: boolean; shown?: string[]; size?: string }[]
            figure?: unknown
          }
          panels: Record<
            string,
            {
              declaration: {
                panel: { id: string; title: string; subtitle: string; y_label: string }
                curves: { id: string; label: string; unit: string; scale: string }[]
              }
              run: {
                curves: Record<string, { selection: string; factor: number }>
                units: Record<string, string>
              }
            }
          >
        }
      >
    }
    for (const answer of Object.values(bundle.answers)) {
      const source = answer.panels.glimepiride
      const first = answer.app.pages[0]
      if (source === undefined || first === undefined) {
        throw new Error('the example has no panel glimepiride or no page')
      }
      for (const [organ, labels] of Object.entries(ORGANS)) {
        const copy = structuredClone(source)
        copy.declaration.panel.id = organ
        copy.declaration.panel.title = organ
        copy.declaration.panel.subtitle = ''
        copy.declaration.panel.y_label = 'concentration'
        const curves = labels.map((label, index) => ({
          id: `${organ}_${String(index)}`,
          label,
          unit: 'µM',
          scale: 'linear',
          selection: SELECTIONS[index % SELECTIONS.length] ?? 'Carm_gli',
        }))
        copy.declaration.curves = curves.map((one) => ({
          id: one.id,
          label: one.label,
          unit: one.unit,
          scale: one.scale,
        }))
        copy.run.curves = Object.fromEntries(
          curves.map((one) => [one.id, { selection: one.selection, factor: 1000 }]),
        )
        copy.run.units = {
          x: copy.run.units.x ?? 'hr',
          ...Object.fromEntries(curves.map((one) => [one.id, 'µM'])),
        }
        answer.panels[organ] = copy
        first.panels.push(organ)
      }
      first.figure = true
      first.size = size
      first.shown = []
      answer.app.figure = {
        svg:
          '<svg viewBox="0 0 300 100">' +
          Object.keys(ORGANS)
            .map(
              (organ, index) =>
                // a box, and an icon placed by a transform, as the organs of a body drawing
                `<g data-k="${organ}"><rect x="${String(10 + index * 140)}" y="10" width="100" height="80" />` +
                `<g transform="translate(${String(120 + index * 140)},50)"><circle r="8" /></g></g>`,
            )
            .join('') +
          '</svg>',
        title: 'The body',
        credit: '',
        panels: Object.fromEntries(Object.keys(ORGANS).map((organ) => [organ, [organ]])),
        knobs: {},
        values: {},
      }
    }
    await route.fulfill({ response, json: bundle })
  })
}

/** A card of an organ, by the title of its panel. */
function card(page: Page, organ: string): Locator {
  return page.locator('sbmlsim-app sbmlsim-panel').filter({ hasText: organ })
}

/** What the figure of a card draws: its size, its plot box, its legend and its y label. */
async function drawn(one: Locator): Promise<{
  height: number
  plot: number
  below: boolean
  legend: string[]
  yLabel: string[]
  bottom: number
  legendBottom: number
}> {
  return one.locator('svg.sbmlsim-plot').evaluate((svg) => {
    const axis = svg.querySelector('.axis.y .axis-line')
    const texts = [...svg.querySelectorAll('.legend text')].map((t) => t.getBoundingClientRect())
    return {
      height: Number(svg.getAttribute('height')),
      plot: Number(axis?.getAttribute('y2')) - Number(axis?.getAttribute('y1')),
      below: svg.querySelector('.legend.below') !== null,
      legend: [...svg.querySelectorAll('.legend-entry')].map((entry) =>
        [...entry.querySelectorAll('text')].map((t) => t.textContent).join(' '),
      ),
      yLabel: [...svg.querySelectorAll('.axis.y .axis-label')].map((t) => t.textContent),
      bottom: svg.getBoundingClientRect().bottom,
      legendBottom: Math.max(...texts.map((t) => t.bottom)),
    }
  })
}

for (const [width, least] of [
  [1440, LEAST.desktop],
  [390, LEAST.phone],
] as const) {
  test(`keeps the plot of an organ card at least ${String(least)} px high with two organs picked at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 })
    await stage(page)
    await page.goto(PAGE)
    const figure = page.locator('sbmlsim-app sbmlsim-figure')
    for (const organ of Object.keys(ORGANS)) {
      await figure.locator(`[data-k=${organ}] rect:not(.k-hit)`).click({ force: true })
    }
    const panels = page.locator('sbmlsim-app sbmlsim-panel')
    await expect(panels).toHaveCount(2)
    for (const organ of Object.keys(ORGANS)) {
      await expect(card(page, organ).locator('svg path.curve').first()).toBeVisible({
        timeout: 60_000,
      })
    }
    const kidney = await drawn(card(page, 'kidney'))
    const liver = await drawn(card(page, 'liver'))
    for (const [organ, one] of [
      ['kidney', kidney],
      ['liver', liver],
    ] as const) {
      // a legend below the plot never leaves a strip of a plot: the figure grows instead
      if (one.below) {
        expect(one.plot, organ).toBeGreaterThanOrEqual(least)
      }
      // every label is written whole and apart, and the legend is inside the figure
      expect(one.legend, organ).toEqual(ORGANS[organ])
      expect(one.legendBottom, organ).toBeLessThanOrEqual(one.bottom + 0.5)
      // the y label reads on one line along the plot
      expect(one.yLabel, organ).toEqual(['concentration [\u00b5M]'])
    }
    // the five labels of the kidney go below its narrow plot, which keeps its height
    expect(kidney.below).toBe(true)
    expect(kidney.plot).toBeGreaterThanOrEqual(least)
    // the cards of a row share their height, which the taller figure decides, and the plots of
    // the row start at one height, whichever figure is the taller one
    const boxes = await panels.evaluateAll((all) =>
      all.map((one) => {
        const box = one.getBoundingClientRect()
        const axis = one.shadowRoot?.querySelector('svg.sbmlsim-plot .axis.y .axis-line')
        const svg = one.shadowRoot?.querySelector('svg.sbmlsim-plot')?.getBoundingClientRect()
        return {
          top: box.top,
          bottom: box.bottom,
          plot: axis?.getBoundingClientRect().top ?? 0,
          figure: svg?.bottom ?? 0,
        }
      }),
    )
    const [first, second] = boxes
    if (first === undefined || second === undefined) {
      throw new Error('the page has two cards')
    }
    for (const one of boxes) {
      // a card holds its figure whole
      expect(one.figure).toBeLessThanOrEqual(one.bottom + 0.5)
    }
    if (Math.abs(first.top - second.top) < 0.5) {
      expect(Math.abs(first.plot - second.plot)).toBeLessThan(0.5)
      expect(Math.abs(first.bottom - second.bottom)).toBeLessThan(0.5)
    } else {
      // on a phone the cards are stacked, the second below the first
      expect(second.top).toBeGreaterThanOrEqual(first.bottom)
    }
  })
}

for (const width of [1440, 390]) {
  test(`drops the separator of a run line where it wraps, at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 })
    // the cards of a page of the size regular carry the line of their run; the compact cards of
    // a dashboard leave it to the card of the settings
    await stage(page, 'regular')
    await page.goto(PAGE)
    const figure = page.locator('sbmlsim-app sbmlsim-figure')
    for (const organ of Object.keys(ORGANS)) {
      await figure.locator(`[data-k=${organ}] rect:not(.k-hit)`).click({ force: true })
    }
    for (const organ of Object.keys(ORGANS)) {
      await expect(card(page, organ).locator('.provenance')).toBeVisible({ timeout: 60_000 })
    }
    // the line of the run of a narrow card, at its real width and squeezed to the width of its
    // widest part, which wraps it: a separator is drawn before every part which does not begin a
    // line and is clipped before every one which does, so no line starts or ends with one
    for (const narrow of [false, true]) {
      const lines = await page.locator('sbmlsim-app sbmlsim-panel').evaluateAll(
        (all, squeeze) =>
          all.map((one) => {
            const line = one.shadowRoot?.querySelector<HTMLElement>('.provenance')
            if (line === null || line === undefined) {
              return []
            }
            if (squeeze) {
              // as wide as the widest part without its separator, so every part fits alone
              const widest = Math.max(
                ...[...line.querySelectorAll('.separated-part')].map(
                  (part) =>
                    part.getBoundingClientRect().width -
                    Number.parseFloat(getComputedStyle(part, '::before').width),
                ),
              )
              line.style.width = `${String(Math.ceil(widest) + 1)}px`
            }
            const box = line.getBoundingClientRect()
            return [...line.querySelectorAll('.separated-part')].map((part) => {
              const own = part.getBoundingClientRect()
              const mark = Number.parseFloat(getComputedStyle(part, '::before').width)
              return {
                text: part.textContent,
                // where the mark of the separator is drawn, and where the text after it starts
                mark: own.left,
                start: own.left + mark,
                right: own.right,
                top: own.top,
                line: { left: box.left, right: box.right },
              }
            })
          }),
        narrow,
      )
      expect(lines.flat().length).toBeGreaterThan(0)
      for (const parts of lines) {
        for (const part of parts) {
          const begins = Math.abs(part.start - part.line.left) < 0.5
          if (begins) {
            // the separator of a part which begins a line lies left of the line, clipped
            expect(part.mark, part.text).toBeLessThan(part.line.left - 0.5)
          } else {
            // any other part has its separator on the line, after the part before it
            expect(part.mark, part.text).toBeGreaterThanOrEqual(part.line.left - 0.5)
          }
          // and no part runs past the end of its line, which would leave a separator there
          expect(part.right, part.text).toBeLessThanOrEqual(part.line.right + 0.5)
        }
        if (narrow) {
          // squeezed to its widest part, the line wraps
          const tops = new Set(parts.map((part) => Math.round(part.top)))
          expect(tops.size, parts.map((part) => part.text).join(' | ')).toBeGreaterThan(1)
        }
      }
    }
  })

  test(`keeps the focus outline of an organ around its parts, at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 })
    await stage(page)
    await page.goto(PAGE)
    const figure = page.locator('sbmlsim-app sbmlsim-figure')
    const liver = figure.locator('[data-k=liver]')
    await liver.locator('rect:not(.k-hit)').click({ force: true })
    await expect(card(page, 'liver')).toHaveCount(1)
    await liver.focus()
    // the box which takes the clicks, and with it the outline of the group, is the box of what
    // the group draws, the icon placed by its transform included, and stays inside the drawing
    const boxes = await liver.evaluate((group) => {
      const box = (one: Element): number[] => {
        const own = one.getBoundingClientRect()
        return [own.left, own.top, own.right, own.bottom]
      }
      const parts = [...group.children].filter((one) => !one.classList.contains('k-hit'))
      const all = parts.map(box)
      return {
        group: box(group),
        hit: box(group.querySelector('.k-hit') ?? group),
        parts: [
          Math.min(...all.map((one) => one[0] ?? 0)),
          Math.min(...all.map((one) => one[1] ?? 0)),
          Math.max(...all.map((one) => one[2] ?? 0)),
          Math.max(...all.map((one) => one[3] ?? 0)),
        ],
        drawing: box(group.closest('svg') ?? group),
      }
    })
    for (let side = 0; side < 4; side += 1) {
      expect(Math.abs((boxes.hit[side] ?? 0) - (boxes.parts[side] ?? 0))).toBeLessThan(1)
      expect(Math.abs((boxes.group[side] ?? 0) - (boxes.parts[side] ?? 0))).toBeLessThan(1)
    }
    expect(boxes.group[0] ?? 0).toBeGreaterThanOrEqual((boxes.drawing[0] ?? 0) - 0.5)
  })
}

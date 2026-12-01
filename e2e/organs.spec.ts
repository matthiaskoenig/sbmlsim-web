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
/** The least height of the plot under a legend below it, on a wide page and on a phone. */
const LEAST = { desktop: 160, phone: 140 }

/** Stage the example as a whole-body page whose drawing opens the cards of `ORGANS`. */
async function stage(page: Page): Promise<void> {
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
      first.size = 'small'
      first.shown = []
      answer.app.figure = {
        svg:
          '<svg viewBox="0 0 300 100">' +
          Object.keys(ORGANS)
            .map(
              (organ, index) =>
                `<g data-k="${organ}"><rect x="${String(10 + index * 140)}" y="10" width="120" height="80" /></g>`,
            )
            .join('') +
          '</svg>',
        title: 'The body',
        credit: '',
        panels: Object.fromEntries(Object.keys(ORGANS).map((organ) => [organ, [organ]])),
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

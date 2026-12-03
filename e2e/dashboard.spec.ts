import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The dashboards of a model (`e2e/models/dashboard.py`, served by the endpoint of the tests,
// `demo/dashboard.html`). The page `Dashboard` is shaped like the one of the machine perfusion: a
// page of small panels which draws the figure of its model, a drawing of a perfusion whose pump
// and oxygenator open the knobs of the flow and of the oxygen of the inflow, thirteen small panels
// which share a third knob, the oxygen uptake, which no region opens, one with a legend below its
// plot, and a map panel of the zones of a lobule after them. The page `Order` declares the map in
// the middle of a row of small panels.

/** The page of the dashboards. */
const PAGE = '/demo/dashboard.html'
/** The size of a desktop the dashboard is one view of every readout on. */
const DESKTOP = { width: 1440, height: 1000 }
/** The highest the page of the dashboard is on a desktop: less than one scroll below it. */
const MOST_HEIGHT = 1850
/** The widths every view is checked at: three phones and a desktop. */
const WIDTHS = [320, 360, 390, 1440]
/** The small panels of the dashboard. */
const SMALL_PANELS = 13
/** The curves of the small panels: one each, and three of one of them. */
const CURVES = 15
/** The room the cards of the settings keep between two of their lines, in px, and a pixel. */
const LINE_GAP = 8 + 1

/** The labels of the knobs a page scans, by their ids, which name their scan buttons. */
const SCAN_LABELS: Record<string, string> = {
  flow: 'perfusate flow',
  o2_in: 'inflow oxygen',
  egfr: 'renal function',
}

/**
 * Press the scan button of a knob of the card, by its id, or the button of the scan which is on
 * for an empty id, which switches it off.
 */
async function scanKnob(page: Page, knob: string): Promise<void> {
  const card = page.locator('sbmlsim-app').locator('.knobs')
  if (knob === '') {
    // no scan is on: nothing to switch off
    const on = card.locator('.knob-scan[aria-pressed="true"]')
    if ((await on.count()) > 0) {
      await on.click()
    }
    return
  }
  await card.getByRole('button', { name: `scan ${SCAN_LABELS[knob] ?? knob}`, exact: true }).click()
}

/** The shell of the app. */
function shell(page: Page): Locator {
  return page.locator('sbmlsim-app')
}

/** Open a page of the dashboards at a width and wait for every readout to be drawn. */
async function open(
  page: Page,
  width: number,
  scheme: 'light' | 'dark' = 'light',
  tab = 'Dashboard',
): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme })
  await page.setViewportSize({ width, height: DESKTOP.height })
  await page.goto(scheme === 'dark' ? `${PAGE}?theme=dark` : PAGE)
  if (tab !== 'Dashboard') {
    await shell(page).getByRole('button', { name: tab, exact: true }).click()
  }
  if (tab === 'Dashboard') {
    await expect(shell(page).locator('sbmlsim-panel path.curve')).toHaveCount(CURVES)
  }
  await expect(
    shell(page).locator('sbmlsim-map-panel [data-element="o2-map"] [data-index]'),
  ).toHaveCount(20)
}

/** Whether the page scrolls sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
}

/** The top of the grid of the panels, in px of the page. */
async function gridTop(page: Page): Promise<number> {
  return shell(page).evaluate(
    (element) =>
      (element.shadowRoot?.querySelector('.grid')?.getBoundingClientRect().top ?? 0) +
      window.scrollY,
  )
}

/** The boxes of the cards of the page: the cards of the knobs and the settings, and each panel. */
async function cards(page: Page): Promise<{ name: string; box: DOMRect }[]> {
  return shell(page).evaluate((element) =>
    [...(element.shadowRoot?.querySelectorAll('.knobs, .figure, .settings, .cell') ?? [])].map(
      (one) => ({ name: one.className, box: one.getBoundingClientRect().toJSON() as DOMRect }),
    ),
  )
}

/** The gaps between the lines of the card of the settings, in px. */
async function settingsGaps(page: Page): Promise<number[]> {
  return shell(page).evaluate((element) => {
    const card = element.shadowRoot?.querySelector('.settings')
    const lines = [...(card?.querySelectorAll(':scope > *, :scope > .scan > *') ?? [])].filter(
      (one) =>
        one.getBoundingClientRect().height > 0 &&
        getComputedStyle(one).visibility !== 'hidden' &&
        !one.matches('.scan'),
    )
    const boxes = lines.map((one) => one.getBoundingClientRect())
    const tops = [...new Set(boxes.map((one) => Math.round(one.top)))].sort((a, b) => a - b)
    return tops.slice(1).map((top, index) => {
      const above = boxes.filter((one) => Math.round(one.top) === tops[index])
      return top - Math.max(...above.map((one) => one.bottom))
    })
  })
}

test.describe('the dashboard on a desktop', () => {
  test('is one view of every readout, less than one scroll high', async ({ page }) => {
    await open(page, DESKTOP.width)
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    expect(height).toBeLessThanOrEqual(MOST_HEIGHT)
    const layout = await shell(page).evaluate((element) => {
      const root = element.shadowRoot
      const grid = root?.querySelector('.grid')
      const box = (selector: string): DOMRect | undefined =>
        root?.querySelector(selector)?.getBoundingClientRect()
      const cells = [...(root?.querySelectorAll('.cell') ?? [])].map((one) => ({
        wide: one.classList.contains('wide'),
        box: one.getBoundingClientRect().toJSON() as DOMRect,
      }))
      return {
        columns:
          grid === null || grid === undefined
            ? 0
            : getComputedStyle(grid).gridTemplateColumns.split(' ').length,
        align: grid === null || grid === undefined ? '' : getComputedStyle(grid).alignItems,
        figure: box('.figure')?.toJSON() as DOMRect,
        knobs: box('.knobs')?.toJSON() as DOMRect,
        settings: box('.settings')?.toJSON() as DOMRect,
        grid: box('.grid')?.toJSON() as DOMRect,
        cells,
      }
    })
    // the small panels in five columns of the reading width, aligned at their tops
    expect(layout.columns).toBe(5)
    expect(layout.align).toBe('start')
    // the drawing and the cards share a band above the grid: the drawing first, the cards beside
    expect(layout.figure.right).toBeLessThanOrEqual(layout.knobs.left)
    expect(Math.abs(layout.figure.top - layout.knobs.top)).toBeLessThanOrEqual(1)
    expect(layout.settings.top).toBeGreaterThan(layout.knobs.bottom)
    expect(layout.grid.top).toBeGreaterThanOrEqual(
      Math.max(layout.figure.bottom, layout.settings.bottom),
    )
    expect(layout.grid.width).toBeGreaterThan(layout.figure.width * 1.9)
    // the map panel takes a row of its own, the last one
    const wide = layout.cells.filter((one) => one.wide)
    expect(wide).toHaveLength(1)
    expect(wide[0]?.box.width).toBeCloseTo(layout.grid.width, 0)
    const small = layout.cells.filter((one) => !one.wide)
    expect(small).toHaveLength(SMALL_PANELS)
    expect(Math.max(...small.map((one) => one.box.bottom))).toBeLessThan(wide[0]?.box.top ?? 0)
    // the small cards of a row are as high as each other: the subgrid of the row
    const rows = new Map<number, number[]>()
    for (const one of small) {
      const top = Math.round(one.box.top)
      rows.set(top, [...(rows.get(top) ?? []), Math.round(one.box.height)])
    }
    expect(rows.size).toBe(3)
    for (const heights of rows.values()) {
      expect(new Set(heights).size).toBe(1)
    }
    expect(await scrollsSideways(page)).toBe(false)
  })

  test('draws compact cards, whose switch, Reset and run the settings card says', async ({
    page,
  }) => {
    await open(page, DESKTOP.width)
    const panels = shell(page).locator('sbmlsim-panel')
    await expect(panels.locator('.panel.compact')).toHaveCount(SMALL_PANELS)
    await expect(panels.locator('.options')).toHaveCount(0)
    await expect(panels.locator('.provenance')).toHaveCount(0)
    await expect(shell(page).locator('sbmlsim-map-panel .provenance')).toHaveCount(0)
    await expect(shell(page).locator('[part="settings-run"]')).toBeVisible()
    // a legend label longer than a row of a small card wraps, and no text of a card is cut
    const legend = shell(page).locator('sbmlsim-panel[panel="o2_zones"] .legend-entry')
    await expect(legend).toHaveCount(3)
    expect(await legend.nth(2).locator('text').count()).toBeGreaterThan(1)
    const texts = await panels.locator('svg text').allTextContents()
    expect(texts.filter((one) => one.includes('…'))).toEqual([])
  })

  test('draws the maps in one row and the curves of a zone only once one is picked', async ({
    page,
  }) => {
    await open(page, DESKTOP.width)
    const map = shell(page).locator('sbmlsim-map-panel')
    const titles = await map
      .locator('.maps .sbmlsim-plot-title, .maps text')
      .evaluateAll((all) =>
        all
          .filter((one) => ['oxygen', 'ATP'].includes(one.textContent.trim()))
          .map((one) => Math.round(one.getBoundingClientRect().top)),
      )
    expect(new Set(titles).size).toBe(1)
    // no card of an empty plot: a line which says what a click on a zone draws
    await expect(map.locator('.zone-plot')).toBeHidden()
    await expect(map.locator('.zone-line')).toHaveText(
      'Select a zone of a map to see its time courses.',
    )
    const top = (): Promise<number> =>
      map.evaluate((element) => element.getBoundingClientRect().top + window.scrollY)
    const before = await top()
    await map.locator('[data-element="o2-map"] [data-polygon="z12"]').focus()
    await page.keyboard.press('Enter')
    await expect(map.locator('.zone-plot')).toBeVisible()
    await expect(map.locator('[data-element="zone-[O2_z12]"] path').first()).toHaveAttribute(
      'd',
      /\S/,
    )
    // beside the maps, which leave room for it
    const maps = await map.locator('.maps').boundingBox()
    const zone = await map.locator('.zone').boundingBox()
    expect((maps?.x ?? 0) + (maps?.width ?? 0)).toBeLessThanOrEqual(zone?.x ?? 0)
    expect(await top()).toBe(before)
  })
})

test.describe('the knobs of the dashboard', () => {
  test('are in the card and in the regions of the drawing, one state', async ({ page }) => {
    await open(page, DESKTOP.width)
    const card = shell(page).locator('.knobs')
    await expect(card.locator('.knob:not(.scenario) .knob-label')).toHaveText([
      'perfusate flow [ml/min]',
      'inflow oxygen [mmol/l]',
      'oxygen uptake [nmol/min]',
    ])
    // the examples stay in the card
    await expect(card.getByRole('combobox', { name: 'Example' })).toBeVisible()
    // the pump opens the control of the flow, which the card has as well, at its value
    const figure = shell(page).locator('sbmlsim-figure')
    await figure.getByRole('button', { name: 'Settings: perfusate flow' }).click()
    await expect(shell(page).getByRole('slider', { name: /^perfusate flow/ })).toHaveCount(2)
    const inRegion = figure.getByRole('slider', { name: /^perfusate flow/ })
    await inRegion.focus()
    await inRegion.press('End')
    await expect(card.locator('output[for="knob-flow"]')).toHaveText('2')
  })

  test('says in the drawing that the page scans a knob a region opens', async ({ page }) => {
    await open(page, DESKTOP.width)
    const figure = shell(page).locator('sbmlsim-figure')
    await scanKnob(page, 'flow')
    await expect(figure.locator('[data-k="pump"] .k-value')).toHaveText('scanned')
    await scanKnob(page, '')
    await expect(figure.locator('[data-k="pump"] .k-value')).toHaveText('1 ml/min')
  })

  for (const width of [390, DESKTOP.width]) {
    test(`put the card under the drawing on a phone and beside it on a desktop, at ${String(width)} px`, async ({
      page,
    }) => {
      await open(page, width)
      const figure = await shell(page).locator('sbmlsim-figure').boundingBox()
      const card = await shell(page).locator('.knobs').boundingBox()
      if (figure === null || card === null) {
        throw new Error('no drawing or no card')
      }
      if (width < 848) {
        expect(card.y).toBeGreaterThanOrEqual(figure.y + figure.height - 1)
      } else {
        expect(card.x).toBeGreaterThanOrEqual(figure.x + figure.width - 1)
      }
    })
  }

  test('keep the track of a slider still while its value moves across its range', async ({
    page,
  }) => {
    await open(page, 390)
    const slider = shell(page)
      .locator('.knobs')
      .getByRole('slider', { name: /^oxygen uptake/ })
    const readout = shell(page).locator('.knobs output[for="knob-uptake"]')
    const width = async (): Promise<number> => (await slider.boundingBox())?.width ?? 0
    const first = await width()
    expect(first).toBeGreaterThan(0)
    const texts = new Set<string>([(await readout.textContent()) ?? ''])
    // an example sets the uptake off the ladder of the slider, the longest text of the readout
    await shell(page).getByRole('combobox', { name: 'Example' }).selectOption({
      label: 'measured uptake',
    })
    await expect(readout).toHaveText('12.35')
    expect(await width()).toBe(first)
    await slider.focus()
    for (const key of ['Home', 'ArrowRight', 'ArrowRight', 'PageUp', 'PageUp', 'End']) {
      await slider.press(key)
      texts.add((await readout.textContent()) ?? '')
      expect(await width()).toBe(first)
    }
    // the value moved through texts of different lengths, which the slider says as they read
    expect(new Set([...texts].map((one) => one.trim().length)).size).toBeGreaterThan(1)
    await expect(slider).toHaveAttribute('aria-valuetext', '24')
  })
})

test.describe('the scan of the dashboard', () => {
  test('names the values with their unit in the legend of every panel, one of a lone curve too', async ({
    page,
  }) => {
    await open(page, DESKTOP.width)
    // a small panel of one curve and no data draws no legend
    const lone = shell(page).locator('sbmlsim-panel').first()
    await expect(lone.locator('.legend-entry')).toHaveCount(0)
    await scanKnob(page, 'flow')
    for (const panel of await shell(page).locator('sbmlsim-panel').all()) {
      const entries = panel.locator('.legend-entry')
      for (const value of ['0.5 ml/min', '1 ml/min', '2 ml/min']) {
        await expect(entries.filter({ hasText: value })).toHaveCount(1)
      }
    }
    await scanKnob(page, '')
    await expect(lone.locator('.legend-entry')).toHaveCount(0)
  })

  test('shows no chips while it is off, and says what a scan does instead', async ({ page }) => {
    await open(page, DESKTOP.width)
    const chips = shell(page).locator('.scan-chip:visible')
    await expect(chips).toHaveCount(0)
    await expect(shell(page).locator('.scan-hint')).toBeVisible()
    await scanKnob(page, 'flow')
    // the chips without the unit, which the name of the knob before them carries
    await expect(chips).toHaveText(['0.5', '1', '2'])
    await expect(shell(page).locator('.scan-hint')).toHaveCount(0)
    await scanKnob(page, '')
    await expect(chips).toHaveCount(0)
  })

  for (const width of [DESKTOP.width, 390]) {
    test(`moves no readout when a scan is switched on, at ${String(width)} px`, async ({
      page,
    }) => {
      await open(page, width)
      const before = await gridTop(page)
      for (const knob of ['flow', 'o2_in', '']) {
        await scanKnob(page, knob)
        if (knob !== '') {
          await expect(shell(page).locator('.scan-legend:not(.hidden)')).toBeVisible()
        }
        expect(await gridTop(page)).toBe(before)
        for (const gap of await settingsGaps(page)) {
          expect(gap).toBeLessThanOrEqual(LINE_GAP)
        }
      }
      // the map panel draws the small multiples of the scan below the cards, which hold still
      const map = shell(page).locator('sbmlsim-map-panel')
      await scanKnob(page, 'flow')
      await expect(map.locator('[data-element="o2-2-map"] [data-index]')).toHaveCount(20)
      expect(await gridTop(page)).toBe(before)
      // the maps, no wider than their cells ask for, are centred in a row of their own, or start
      // the row where the card of a zone is beside them
      const drawn = await map.locator('.maps svg.sbmlsim-figure').boundingBox()
      const row = await map.locator('.maps').boundingBox()
      const beside = await map
        .locator('.figure')
        .evaluate((one) => one.classList.contains('beside'))
      const offset = beside
        ? (drawn?.x ?? 0) - (row?.x ?? 0)
        : (drawn?.x ?? 0) + (drawn?.width ?? 0) / 2 - (row?.x ?? 0) - (row?.width ?? 0) / 2
      expect(Math.abs(offset)).toBeLessThanOrEqual(1)
    })
  }
})

test.describe('the chips of a scan on a phone', () => {
  for (const width of [320, 360, 390]) {
    test(`fade out where their row is cut, and scroll a focused chip into view, at ${String(width)} px`, async ({
      page,
    }) => {
      await open(page, width)
      await scanKnob(page, 'o2_in')
      const row = shell(page).locator('.scan-legend:not(.hidden)')
      await expect(row.locator('.scan-chip')).toHaveCount(4)
      const overflows = await row.evaluate((one) => one.scrollWidth > one.clientWidth + 1)
      if (overflows) {
        await expect(row).toHaveClass(/cut-end/)
        // a reader of the keyboard tabs to the last chip, which the row scrolls into view
        const last = row.locator('.scan-chip').last()
        await row.locator('.scan-chip').first().focus()
        for (let chip = 1; chip < 4; chip += 1) {
          await page.keyboard.press('Tab')
        }
        await expect(last).toBeFocused()
        await expect(row).toHaveClass(/cut-start/)
        const box = await row.boundingBox()
        const chip = await last.boundingBox()
        expect((chip?.x ?? 0) + (chip?.width ?? 0)).toBeLessThanOrEqual(
          (box?.x ?? 0) + (box?.width ?? 0) + 1,
        )
      } else {
        await expect(row).not.toHaveClass(/cut-end/)
      }
      expect(await scrollsSideways(page)).toBe(false)
    })
  }
})

test.describe('the order of the cards', () => {
  test('puts a map declared in a row after the small cards which fill it', async ({ page }) => {
    await open(page, DESKTOP.width, 'light', 'Order')
    const order = await shell(page).evaluate((element) =>
      [...(element.shadowRoot?.querySelectorAll('.cell') ?? [])].map((one) => {
        const box = one.getBoundingClientRect()
        return {
          id: one.firstElementChild?.getAttribute('panel') ?? '',
          top: Math.round(box.top),
          left: Math.round(box.left),
        }
      }),
    )
    // the order of the elements is the order on screen, row by row
    const drawn = [...order].sort((a, b) => a.top - b.top || a.left - b.left)
    expect(order.map((one) => one.id)).toEqual(drawn.map((one) => one.id))
    expect(order.map((one) => one.id)).toEqual([
      'o2_z1',
      'o2_z4',
      'o2_z8',
      'o2_z12',
      'o2_z16',
      'lobule',
      'atp_z1',
    ])
  })

  test('moves the focus through the cards in the order they are drawn', async ({ page }) => {
    await open(page, DESKTOP.width, 'light', 'Order')
    const drawn = await shell(page).evaluate((element) =>
      [...(element.shadowRoot?.querySelectorAll('.cell') ?? [])]
        .map((one) => {
          const box = one.getBoundingClientRect()
          return { id: one.firstElementChild?.getAttribute('panel') ?? '', box }
        })
        .sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left)
        .map((one) => one.id),
    )
    // tab from the tab of the page through the settings and every focusable part of the cards
    await shell(page).getByRole('button', { name: 'Order', exact: true }).focus()
    const visited: string[] = []
    for (let press = 0; press < 80 && visited.length < drawn.length; press += 1) {
      await page.keyboard.press('Tab')
      const id = await shell(page).evaluate(
        (element) =>
          element.shadowRoot?.activeElement
            ?.closest('.cell')
            ?.firstElementChild?.getAttribute('panel') ?? '',
      )
      if (id !== '' && visited.at(-1) !== id) {
        visited.push(id)
      }
    }
    expect(visited).toEqual(drawn)
  })
})

for (const width of WIDTHS) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`lays the dashboard out at ${String(width)} px in a ${scheme} scheme`, async ({
      page,
    }) => {
      await open(page, width, scheme)
      expect(await scrollsSideways(page)).toBe(false)
      // no card overlaps another
      const boxes = await cards(page)
      for (const [index, one] of boxes.entries()) {
        for (const other of boxes.slice(index + 1)) {
          const apart =
            one.box.right <= other.box.left + 0.5 ||
            other.box.right <= one.box.left + 0.5 ||
            one.box.bottom <= other.box.top + 0.5 ||
            other.box.bottom <= one.box.top + 0.5
          expect(apart, `${one.name} and ${other.name}`).toBe(true)
        }
      }
      // the card of the settings holds no empty line, with a scan off and with each scan on
      for (const knob of ['', 'flow', 'o2_in']) {
        await scanKnob(page, knob)
        for (const gap of await settingsGaps(page)) {
          expect(gap, `scan ${knob}`).toBeLessThanOrEqual(LINE_GAP)
        }
      }
      expect(await scrollsSideways(page)).toBe(false)
    })
  }
}

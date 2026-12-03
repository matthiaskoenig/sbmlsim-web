import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The explorer page of a model (`demo/explorer.html`): the page `explorer` of the explorer of the
// toy lobule of sbmlsim (`examples/panels/explorer.py`), a drawing of the perfusion whose pump
// opens the knob of the flow and whose reservoir opens the protocol of the medium changes, a
// choice knob without a target whose choices are protocols of changes, and the replaced fraction,
// a range knob with named stops. The page shows the card of every knob beside the drawing
// (`controls` `both`, the default), the map of the lobule, of two readouts, and a panel of the
// oxygen of three zones, and scans the flow over three values and the protocol over its choices.

/** The page of the explorer. */
const PAGE = '/demo/explorer.html'
/** The widths every view is checked at: a phone and a desktop. */
const WIDTHS = [390, 1440]

/** The shell of the app. */
function shell(page: Page): Locator {
  return page.locator('sbmlsim-app')
}

/** The card of the knobs of the page. */
function card(page: Page): Locator {
  return shell(page).locator('.knobs')
}

/** The scan button of a knob of the card, by its label. */
function scanButton(page: Page, label: string): Locator {
  return card(page).getByRole('button', { name: `scan ${label}`, exact: true })
}

/** The panel of the oxygen of three zones. */
function zones(page: Page): Locator {
  return shell(page).locator('sbmlsim-panel[panel="medium_zones"]')
}

/** The map panel of the lobule. */
function map(page: Page): Locator {
  return shell(page).locator('sbmlsim-map-panel')
}

/** The lines of a scan a panel draws. */
function scanLines(panel: Locator): Locator {
  return panel.locator('path.curve.scan')
}

/** Open the explorer at a width in a scheme and wait for its panel and its map. */
async function open(page: Page, width: number, scheme: 'light' | 'dark' = 'light'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme })
  await page.setViewportSize({ width, height: 1000 })
  await page.goto(scheme === 'dark' ? `${PAGE}?theme=dark` : PAGE)
  await expect(zones(page).locator('path.curve')).toHaveCount(3)
  await expect(map(page).locator('[data-element="o2-map"] [data-index]')).toHaveCount(20)
}

/** The centre of a box along x. */
function centre(box: { x: number; width: number } | null | undefined): number {
  return (box?.x ?? Number.NaN) + (box?.width ?? Number.NaN) / 2
}

/** Whether the page scrolls sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
}

for (const width of WIDTHS) {
  for (const scheme of ['light', 'dark'] as const) {
    test.describe(`the explorer at ${String(width)} px in a ${scheme} scheme`, () => {
      test('lays the card of every knob beside the drawing where both fit and under it below', async ({
        page,
      }) => {
        await open(page, width, scheme)
        const figure = await shell(page).locator('sbmlsim-figure').boundingBox()
        const knobs = await card(page).boundingBox()
        if (figure === null || knobs === null) {
          throw new Error('no drawing or no card')
        }
        if (width >= 1440) {
          expect(knobs.x).toBeGreaterThanOrEqual(figure.x + figure.width - 1)
          expect(Math.abs(knobs.y - figure.y)).toBeLessThan(24)
        } else {
          expect(knobs.y).toBeGreaterThanOrEqual(figure.y + figure.height - 1)
        }
        // every knob the regions open is in the card, with an icon where it names one
        await expect(card(page).locator('.knob-label')).toHaveText([
          'perfusate flow [ml/min]',
          'medium change',
          'replaced fraction',
        ])
        // the scan buttons of the knobs the page scans, and none of the others
        await expect(card(page).locator('.knob-scan')).toHaveCount(2)
        await expect(scanButton(page, 'perfusate flow')).toHaveAttribute('aria-pressed', 'false')
        await expect(scanButton(page, 'medium change')).toHaveAttribute('aria-pressed', 'false')
        // the named stops of the fraction as ticks with labels under its slider, which name them
        // once: no select of the stops beside them
        await expect(card(page).locator('#knob-fraction-stops')).toHaveCount(0)
        const ticks = card(page).locator('.knob-tick-label')
        await expect(ticks).toHaveText(['a quarter', 'half', 'all'])
        for (const one of await ticks.all()) {
          await expect(one).toBeVisible()
        }
        const slider = await card(page).locator('#knob-fraction').boundingBox()
        const labels = await Promise.all((await ticks.all()).map((one) => one.boundingBox()))
        for (const box of labels) {
          expect(box?.x ?? -1).toBeGreaterThanOrEqual((slider?.x ?? 0) - 1)
          expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
            (slider?.x ?? 0) + (slider?.width ?? 0) + 1,
          )
        }
        // no label runs into the next one
        for (let index = 1; index < labels.length; index += 1) {
          const before = labels[index - 1]
          expect(labels[index]?.x ?? 0).toBeGreaterThan((before?.x ?? 0) + (before?.width ?? 0))
        }
        expect(await scrollsSideways(page)).toBe(false)
      })

      test('scans the flow with one click, a curve per value in every part, and off with a second', async ({
        page,
      }) => {
        await open(page, width, scheme)
        const button = scanButton(page, 'perfusate flow')
        await button.click()
        await expect(button).toHaveAttribute('aria-pressed', 'true')
        // the panel draws its three curves once per value, its legend names the values with
        // their unit
        await expect(scanLines(zones(page))).toHaveCount(9)
        const legend = zones(page).locator('.legend-entry')
        await expect(legend.filter({ hasText: '0.5 ml/min' })).toHaveCount(1)
        await expect(legend.filter({ hasText: '2 ml/min' })).toHaveCount(1)
        // the map draws a map of each readout per value, with one colour bar per readout
        for (const readout of ['o2', 'atp_loss']) {
          for (const value of [0, 1, 2]) {
            await expect(
              map(page).locator(`[data-element="${readout}-${String(value)}-map"] [data-index]`),
            ).toHaveCount(20)
          }
        }
        // one colour bar per readout under its maps, and none beside a map
        await expect(map(page).locator('.maps .sbmlsim-colorbar')).toHaveCount(0)
        for (const readout of ['o2', 'atp_loss']) {
          await expect(map(page).locator(`[data-element="${readout}-bar"]`)).toHaveCount(1)
        }
        // the values as marks on the track of the slider, in the colours of their curves
        const marks = card(page).locator('.knob-mark')
        await expect(marks).toHaveCount(3)
        const colours = await marks.evaluateAll((all) =>
          all.map((one) => getComputedStyle(one).backgroundColor),
        )
        for (const [index, colour] of colours.entries()) {
          const stroke = await zones(page)
            .locator(`path.curve.scan[data-scan="${String(index)}"]`)
            .first()
            .evaluate((one) => getComputedStyle(one).stroke)
          expect(stroke).toBe(colour)
        }
        // the drawing says the knob is scanned beside the pump
        await expect(shell(page).locator('sbmlsim-figure [data-k="pump"] .k-value')).toHaveText(
          'scanned',
        )
        expect(await scrollsSideways(page)).toBe(false)
        // a second click switches it off: the curves, the maps and the slider as before
        await button.click()
        await expect(button).toHaveAttribute('aria-pressed', 'false')
        await expect(scanLines(zones(page))).toHaveCount(0)
        await expect(zones(page).locator('path.curve')).toHaveCount(3)
        await expect(map(page).locator('[data-element="o2-map"] [data-index]')).toHaveCount(20)
        await expect(marks).toHaveCount(0)
        await expect(card(page).locator('output[for="knob-flow"]')).toHaveText('1')
      })

      test('draws the maps of a scan as wide as their cells, the last row centred, a bar under them', async ({
        page,
      }) => {
        await open(page, width, scheme)
        await scanButton(page, 'perfusate flow').click()
        const figure = map(page).locator('.maps svg.sbmlsim-figure')
        await expect(map(page).locator('[data-element="o2-2-map"] [data-index]')).toHaveCount(20)
        const box = await figure.boundingBox()
        if (box === null) {
          throw new Error('no maps')
        }
        // the knob and its unit once, as the title of the figure, and every map titled with its
        // value alone on one line
        const texts = (await figure.locator('text').allTextContents()).map((one) => one.trim())
        expect(texts).toContain('perfusate flow [ml/min]')
        for (const value of ['0.5', '1', '2']) {
          expect(texts.filter((one) => one === value).length).toBeGreaterThanOrEqual(2)
        }
        expect(
          texts.some((one) => one.includes('ml/min') && one !== 'perfusate flow [ml/min]'),
        ).toBe(false)
        const maps = await Promise.all(
          [0, 1, 2].map((value) =>
            map(page)
              .locator(`[data-element="o2-${String(value)}-map"]`)
              .boundingBox(),
          ),
        )
        const bar = await map(page).locator('[data-element="o2-bar"]').boundingBox()
        // the middle of the grid of the maps, from the left end of the first to the right end of
        // the last of a full row
        const row = width < 480 ? maps.slice(0, 2) : maps
        const middle = ((row[0]?.x ?? 0) + (row.at(-1)?.x ?? 0) + (row.at(-1)?.width ?? 0)) / 2
        if (width < 480) {
          // two columns, each map as wide as most of its half of the figure
          for (const one of maps.slice(0, 2)) {
            expect(one?.width ?? 0).toBeGreaterThan(0.34 * box.width)
          }
          // the third map alone in its row, centred under the two
          expect(Math.abs(centre(maps[2]) - middle)).toBeLessThanOrEqual(3)
          expect(maps[2]?.y ?? 0).toBeGreaterThan((maps[0]?.y ?? 0) + (maps[0]?.height ?? 0))
        } else {
          // one row of the three
          for (const one of maps) {
            expect(Math.abs((one?.y ?? 0) - (maps[0]?.y ?? 0))).toBeLessThanOrEqual(1)
          }
        }
        // the bar of the readout under its maps, centred
        const bottom = Math.max(...maps.map((one) => (one?.y ?? 0) + (one?.height ?? 0)))
        expect(bar?.y ?? 0).toBeGreaterThan(bottom)
        expect(Math.abs(centre(bar) - middle)).toBeLessThanOrEqual(3)
        // the maps keep the aspect of the hexagon of the lobule, all of one size
        expect((maps[0]?.height ?? 0) / (maps[0]?.width ?? 1)).toBeCloseTo(Math.sqrt(3) / 2, 1)
        for (const one of maps) {
          expect(Math.abs((one?.height ?? 0) - (maps[0]?.height ?? 0))).toBeLessThanOrEqual(1)
        }
        expect(await scrollsSideways(page)).toBe(false)
      })

      test('moves the scan to the protocol, a curve per protocol of changes', async ({ page }) => {
        await open(page, width, scheme)
        await scanButton(page, 'perfusate flow').click()
        await expect(scanLines(zones(page))).toHaveCount(9)
        // the button of another knob moves the scan: one scan at a time
        const protocol = scanButton(page, 'medium change')
        await protocol.click()
        await expect(protocol).toHaveAttribute('aria-pressed', 'true')
        await expect(scanButton(page, 'perfusate flow')).toHaveAttribute('aria-pressed', 'false')
        await expect(card(page).locator('output[for="knob-flow"]')).toHaveText('1')
        // a curve per protocol of each curve, named by the protocols
        await expect(scanLines(zones(page))).toHaveCount(9)
        const legend = zones(page).locator('.legend-entry')
        for (const name of ['none', 'at 60 min', 'at 40 and 80 min']) {
          await expect(legend.filter({ hasText: name }).first()).toBeVisible()
        }
        // the protocols differ: the last zone under no change and under one change
        const paths = await zones(page)
          .locator('path.curve.scan')
          .evaluateAll((all) =>
            all.map(
              (one) => `${one.getAttribute('data-scan') ?? ''} ${one.getAttribute('d') ?? ''}`,
            ),
          )
        const of = (scan: string): string[] =>
          paths.filter((one) => one.startsWith(`${scan} `)).map((one) => one.slice(2))
        expect(of('0')).not.toEqual(of('1'))
        // the legend of the page names the knob and the protocols
        const row = shell(page).locator('.scan-legend:not(.hidden)')
        await expect(row.locator('.scan-name')).toHaveText('medium change')
        await expect(row.locator('.scan-chip')).toHaveText([
          'none',
          'at 60 min',
          'at 40 and 80 min',
        ])
        // the map draws a map per protocol
        await expect(map(page).locator('[data-element="o2-2-map"] [data-index]')).toHaveCount(20)
        await expect(map(page).locator('.maps svg.sbmlsim-figure')).toContainText(
          /at 40 and 80\s*min/,
        )
      })

      test('syncs the card and the regions of the drawing both ways', async ({ page }) => {
        await open(page, width, scheme)
        const figure = shell(page).locator('sbmlsim-figure')
        const printed = figure.locator('[data-k="pump"] .k-value')
        await expect(printed).toHaveText('1 ml/min')
        // the card sets the value the drawing prints
        const slider = card(page).locator('#knob-flow')
        await slider.focus()
        await slider.press('End')
        await expect(printed).toHaveText('2 ml/min')
        // the region sets the value the card shows
        await figure.getByRole('button', { name: 'Settings: perfusate flow' }).click()
        const inRegion = figure.getByRole('slider', { name: /^perfusate flow/ })
        await inRegion.focus()
        await inRegion.press('Home')
        await expect(card(page).locator('output[for="knob-flow"]')).toHaveText('0.25')
        await expect(printed).toHaveText('0.25 ml/min')
        // the scan button of the region scans the knob of the card
        await figure.getByRole('button', { name: 'scan perfusate flow', exact: true }).click()
        await expect(scanButton(page, 'perfusate flow')).toHaveAttribute('aria-pressed', 'true')
      })

      test('reaches the scan buttons with the keyboard, named and pressed for a screen reader', async ({
        page,
      }) => {
        await open(page, width, scheme)
        const button = scanButton(page, 'perfusate flow')
        await card(page).locator('#knob-flow').focus()
        await page.keyboard.press('Shift+Tab')
        await expect(button).toBeFocused()
        await page.keyboard.press('Space')
        await expect(button).toHaveAttribute('aria-pressed', 'true')
        await expect(scanLines(zones(page))).toHaveCount(9)
        await page.keyboard.press('Enter')
        await expect(button).toHaveAttribute('aria-pressed', 'false')
        // the name the accessibility tree gives it, and its role
        const snapshot = await card(page).ariaSnapshot()
        expect(snapshot).toContain('button "scan perfusate flow"')
        expect(snapshot).toContain('button "scan medium change"')
        // a target of 24 px, the least of WCAG 2.5.8
        const box = await button.boundingBox()
        expect(box?.width).toBeGreaterThanOrEqual(24)
        expect(box?.height).toBeGreaterThanOrEqual(24)
      })
    })
  }
}

test.describe('the maps of a long scan on a phone', () => {
  test('show one value at a time, picked in a segmented control above them', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 1000 })
    await page.goto('/demo/lobule.html')
    await shell(page).getByRole('button', { name: 'Lobule', exact: true }).click()
    const lobule = shell(page).locator('sbmlsim-map-panel')
    await expect(lobule.locator('[data-element="o2-map"] [data-index]')).toHaveCount(20)
    await shell(page)
      .locator('.knobs')
      .getByRole('button', { name: 'scan inflow oxygen', exact: true })
      .click()
    const group = lobule.getByRole('group', { name: 'maps at inflow oxygen [mmol/l]' })
    await expect(group).toBeVisible()
    const segments = group.getByRole('button')
    await expect(segments).toHaveCount(12)
    await expect(segments.first()).toHaveAttribute('aria-pressed', 'true')
    await expect(lobule.locator('[data-element="o2-map"] [data-index]')).toHaveCount(20)
    const before = await lobule
      .locator('[data-element="o2-map"] [data-index]')
      .evaluateAll((all) => all.map((one) => one.getAttribute('fill')))
    await segments.last().click()
    await expect(segments.last()).toHaveAttribute('aria-pressed', 'true')
    await expect
      .poll(() =>
        lobule
          .locator('[data-element="o2-map"] [data-index]')
          .evaluateAll((all) => all.map((one) => one.getAttribute('fill'))),
      )
      .not.toEqual(before)
    // a scan of three values is three maps side by side, two columns on a phone
    await shell(page)
      .locator('.knobs')
      .getByRole('button', { name: 'scan perfusate flow', exact: true })
      .click()
    await expect(group).toHaveCount(0)
    await expect(lobule.locator('[data-element="o2-2-map"] [data-index]')).toHaveCount(20)
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
  })
})

test.describe('the drawing of the explorer, which follows its knobs', () => {
  /** The style of an element of the drawing, as the page computes it. */
  async function styleOf(page: Page, id: string, property: string): Promise<string> {
    return shell(page)
      .locator(`sbmlsim-figure #${id}`)
      .evaluate((one, name) => getComputedStyle(one).getPropertyValue(name), property)
  }

  /** The rotations of the impeller of the pump: their play state and their rate. */
  async function turning(page: Page): Promise<{ state: string; rate: number }[]> {
    return shell(page)
      .locator('sbmlsim-figure #pump-impeller')
      .evaluate((one) =>
        one.getAnimations().map((animation) => ({
          state: animation.playState,
          rate: animation.playbackRate,
        })),
      )
  }

  for (const width of WIDTHS) {
    for (const scheme of ['light', 'dark'] as const) {
      test(`colours, fills, turns and shows its elements by the knobs, both ways, at ${String(width)} px in a ${scheme} scheme`, async ({
        page,
      }) => {
        await open(page, width, scheme)
        // at the defaults: the flow of 1 ml/min, half of the perfusate, no medium change
        const tube = await styleOf(page, 'tube', 'stroke')
        expect(tube).not.toBe('')
        await expect.poll(() => turning(page)).toEqual([{ state: 'running', rate: 0.5 }])
        const level = await styleOf(page, 'reservoir-level', 'clip-path')
        expect(level).toBe('inset(66.67% 0px 0px)')
        expect(await styleOf(page, 'medium-mark', 'display')).toBe('none')
        // the card moves the flow: the tube takes another colour and the pump turns faster
        const flow = card(page).locator('#knob-flow')
        await flow.focus()
        await flow.press('End')
        await expect.poll(() => styleOf(page, 'tube', 'stroke')).not.toBe(tube)
        await expect.poll(() => turning(page)).toEqual([{ state: 'running', rate: 1 }])
        // the protocol, a choice knob, in the card: the mark is shown and the outline coloured
        const outline = await styleOf(page, 'reservoir-outline', 'stroke')
        await card(page).locator('#knob-medium').selectOption({ label: 'at 60 min' })
        await expect.poll(() => styleOf(page, 'medium-mark', 'display')).toBe('inline')
        await expect.poll(() => styleOf(page, 'reservoir-outline', 'stroke')).not.toBe(outline)
        // the region of the reservoir moves the fraction: the level of the drawing and the card
        const figure = shell(page).locator('sbmlsim-figure')
        await figure.getByRole('button', { name: /^Settings: medium change/ }).click()
        const fraction = figure.getByRole('slider', { name: /^replaced fraction/ })
        await fraction.focus()
        await fraction.press('End')
        await expect
          .poll(() => styleOf(page, 'reservoir-level', 'clip-path'))
          .toBe('inset(0% 0px 0px)')
        await expect(card(page).locator('output[for="knob-fraction"]')).toHaveText('1')
        expect(await scrollsSideways(page)).toBe(false)
      })
    }
  }

  test('stops the rotation of the pump where the reader asks for reduced motion', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page, 1440)
    await expect
      .poll(() => turning(page))
      .toEqual([{ state: 'paused', rate: expect.any(Number) as unknown as number }])
    // and turns it as soon as the reader no longer does
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await expect.poll(() => turning(page)).toEqual([{ state: 'running', rate: 0.5 }])
  })
})

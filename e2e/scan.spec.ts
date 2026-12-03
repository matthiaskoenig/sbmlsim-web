import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The scan of a page: the HCTZ demo of sbmlsim scans the renal function on its page `renal`
// (`examples/panels/hctz.py`), and the toy lobule the flow on its page of a map and a panel of
// curves (`examples/panels/lobule.py`), both served by the endpoint, which runs a scan as one grid
// of its values per panel.

/** The widths a page is checked at: a desktop and a phone. */
const WIDTHS = { desktop: 1440, phone: 390 }
/** The least size of a text of the controls of a scan on screen, in px. */
const LEAST_TEXT = 11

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

/** The box of the card of the settings, which a scan must not move or grow. */
async function cardBox(page: Page): Promise<{ y: number; height: number }> {
  const box = await shell(page).locator('[part="settings"]').boundingBox()
  return { y: box?.y ?? 0, height: box?.height ?? 0 }
}

/** The lines of a scan a panel draws. */
function scanLines(panel: Locator): Locator {
  return panel.locator('path.curve.scan')
}

/** Whether the page scrolls sideways. */
async function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
}

/** The smallest font of the controls of the scan, in px. */
async function smallestText(scan: Locator): Promise<number> {
  return scan.evaluate((root) =>
    Math.min(
      ...[...root.querySelectorAll('*')]
        .filter((one) => one.getBoundingClientRect().height > 0 && one.textContent.trim() !== '')
        .map((one) => Number.parseFloat(getComputedStyle(one).fontSize) || 0),
    ),
  )
}

for (const [device, width] of Object.entries(WIDTHS)) {
  test.describe(`the scan of a page on a ${device}`, () => {
    test('draws every curve once per value of the renal function, and the card holds still', async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto('/demo/app.html')
      const plasma = shell(page).locator('sbmlsim-panel[panel="renal_plasma"]')
      const urine = shell(page).locator('sbmlsim-panel[panel="renal_urine"]')
      await expect(plasma.locator('path.curve').first()).toBeVisible()
      const before = await cardBox(page)
      // the scan button beside the renal function, a choice knob of named stages, off
      const button = shell(page)
        .locator('.knobs')
        .getByRole('button', { name: 'scan renal function', exact: true })
      await expect(button).toHaveAttribute('aria-pressed', 'false')
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
      // two curves of three values, and one curve of three values
      await expect(scanLines(plasma)).toHaveCount(6)
      await expect(scanLines(urine)).toHaveCount(3)
      // the legend of the page names the stages with their values
      const chips = shell(page).locator('.scan-legend:not(.hidden) .scan-chip')
      await expect(chips).toHaveText(['impaired', 'mildly impaired', 'normal'])
      // nothing of the card moves or grows when the scan is switched on: the line of the legend
      // said what a scan does while it was off
      const on = await cardBox(page)
      expect(on).toEqual(before)
      // the control of the renal function takes no movement while it is scanned
      await expect(shell(page).getByRole('combobox', { name: 'renal function' })).toBeDisabled()
      // another knob stays live: the dose runs the scan again, a grid of the values
      const again = page.waitForRequest((request) => {
        const body = request.postData() ?? ''
        return (
          request.url().endsWith('/panels/renal_plasma/simulate') &&
          body.includes('"dose":50') &&
          body.includes('"egfr":[0.4,0.7,1]')
        )
      })
      await shell(page).getByRole('combobox', { name: 'dose' }).selectOption('50')
      await again
      await expect(scanLines(plasma)).toHaveCount(6)
      // a value switched off is no line of any panel
      await chips.nth(1).click()
      await expect(scanLines(plasma)).toHaveCount(4)
      await expect(scanLines(urine)).toHaveCount(2)
      // a value switched off moves nothing of the card
      expect(await cardBox(page)).toEqual(on)
      expect(await scrollsSideways(page)).toBe(false)
      expect(
        await smallestText(shell(page).locator('[part="settings-scan"]')),
      ).toBeGreaterThanOrEqual(LEAST_TEXT)
      // switched off, the panels draw their curves as before
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'false')
      await expect(scanLines(plasma)).toHaveCount(0)
      await expect(plasma.locator('path.curve')).toHaveCount(2)
      // and the card is as it was, without a chip
      expect(await cardBox(page)).toEqual(before)
      await expect(shell(page).locator('.scan-chip:visible')).toHaveCount(0)
    })

    test('shows a map of every value of the scan and its zone at every value', async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto('/demo/lobule.html')
      await shell(page).getByRole('button', { name: 'Lobule', exact: true }).click()
      const map = shell(page).locator('sbmlsim-map-panel')
      await expect(map.locator('[data-element="o2-map"] [data-index]')).toHaveCount(20)
      // the requests of the map from here on: a scan is one request of a grid of its values
      const mapRuns: string[] = []
      page.on('request', (request) => {
        if (request.url().endsWith('/maps/lobule/simulate')) {
          mapRuns.push(request.postData() ?? '')
        }
      })
      await scanKnob(page, 'flow')
      // a map of every readout per value, the small multiples of the scan, and no select of one
      for (const value of [0, 1, 2]) {
        await expect(
          map.locator(`[data-element="o2-${String(value)}-map"] [data-index]`),
        ).toHaveCount(20)
      }
      await expect(map.locator('[data-element="o2-map"]')).toHaveCount(0)
      await expect(map.getByRole('combobox', { name: 'maps at' })).toHaveCount(0)
      const zones = shell(page).locator('sbmlsim-panel[panel="zones"]')
      await expect(scanLines(zones)).toHaveCount(9)
      expect(mapRuns).toHaveLength(1)
      expect(JSON.parse(mapRuns[0] ?? '{}')).toMatchObject({ grid: { flow: [0.5, 1, 2] } })
      // a zone draws its curves at every value of the scan
      await map.locator('[data-element="o2-2-map"] [data-polygon="z12"]').focus()
      await page.keyboard.press('Enter')
      await expect(map.locator('[data-element^="zone-[O2_z12]-"]')).toHaveCount(3)
      expect(await scrollsSideways(page)).toBe(false)
    })

    test('draws a scan of twelve values as a colour bar, the card holding still', async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto('/demo/lobule.html')
      await shell(page).getByRole('button', { name: 'Lobule', exact: true }).click()
      const map = shell(page).locator('sbmlsim-map-panel')
      await expect(map.locator('[data-element="o2-map"] [data-index]')).toHaveCount(20)
      const before = await cardBox(page)
      await scanKnob(page, 'o2_in')
      const bar = shell(page).locator('.scan-legend:not(.hidden) .scan-bar')
      await expect(bar.locator('.scan-band')).toHaveCount(12)
      await expect(bar.locator('.scan-ends > span')).toHaveText([
        '0.05 mmol/l',
        '12 values',
        '0.4 mmol/l',
      ])
      const zones = shell(page).locator('sbmlsim-panel[panel="zones"]')
      await expect(scanLines(zones)).toHaveCount(36)
      expect(await cardBox(page)).toEqual(before)
      // a scan of another knob lays its legend into the same cell: the card does not change
      const bar12 = await cardBox(page)
      await scanKnob(page, 'flow')
      await expect(shell(page).locator('.scan-legend:not(.hidden) .scan-chip')).toHaveCount(3)
      expect(await cardBox(page)).toEqual(bar12)
      expect(await scrollsSideways(page)).toBe(false)
      expect(
        await smallestText(shell(page).locator('[part="settings-scan"]')),
      ).toBeGreaterThanOrEqual(LEAST_TEXT)
    })
  })
}

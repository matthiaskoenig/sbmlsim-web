import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The patterns of the apps of pkdb_models (`demo/apps.html`, `e2e/models/apps.py`):
//
// - the page `plasma`, the plasma concentration of hydrochlorothiazide under the means and
//   standard deviations of Patel 1984, whose bar at 36 h reaches below 0, as the bars of the
//   rapamycin app do: the curve and every mean are not negative, so the linear value axis starts
//   at 0, and the bar is cut at the axis with no cap at its cut end;
// - the page `doses`, the dose knobs of the creatinine app in the card of the page: stops labelled
//   to three significant digits of values which are not round (`2200 mg` at 2197.955 mg) up to the
//   maximum of the knob, stops which are round (`3000 mg`) and stops of six digits, whose labels
//   are wide. Every tick label is a bare number, inside the track and clear of every other.

/** The page of the patterns. */
const PAGE = '/demo/apps.html'
/** The widths every view is checked at: a phone and a desktop. */
const WIDTHS = [390, 1440]

/** Open a page of the app at a width in a scheme. */
async function open(
  page: Page,
  width: number,
  scheme: 'light' | 'dark',
  tab: 'Plasma' | 'Doses',
): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme })
  await page.setViewportSize({ width, height: 1000 })
  await page.goto(scheme === 'dark' ? `${PAGE}?theme=dark` : PAGE)
  const app = page.locator('sbmlsim-app')
  await app.getByRole('button', { name: tab, exact: true }).click()
  await expect(app.locator('sbmlsim-panel path.curve').first()).toBeVisible()
}

/** The control of a knob of the card of the page, by the id of its knob. */
function knob(page: Page, id: string): Locator {
  return page
    .locator('sbmlsim-app')
    .locator('.knobs .knob')
    .filter({ has: page.locator(`#knob-${id}`) })
}

/** What the value axis of the figure of the plasma panel draws, read off its SVG. */
interface Drawn {
  /** The y of the line of the x axis, the lower edge of the plot box. */
  bottom: number
  /** The tick labels of the y axis, from the bottom. */
  ticks: string[]
  /** The y of the first point of the curve. */
  first: number
  /** The segments of the error bars, each `[x1, y1, x2, y2]`. */
  bars: number[][]
}

/** Read the value axis, the curve and the error bars of the figure of the plasma panel. */
async function drawn(page: Page): Promise<Drawn> {
  const svg = page.locator('sbmlsim-app').locator('sbmlsim-panel svg.sbmlsim-plot').first()
  await expect(svg.locator('path.errorbar')).toHaveCount(1)
  return svg.evaluate((one) => {
    const numbers = (text: string): number[] => (text.match(/-?[\d.]+/g) ?? []).map(Number)
    const axis = one.querySelector('.axis.y .axis-line')
    const ticks = [...one.querySelectorAll('.axis.y .tick')]
      .map((tick) => ({
        y: Number(tick.querySelector('line')?.getAttribute('y1')),
        text: tick.querySelector('text')?.textContent ?? '',
      }))
      .sort((a, b) => b.y - a.y)
      .map((tick) => tick.text)
    const curve = numbers(one.querySelector('path.curve')?.getAttribute('d') ?? '')
    const bars = (one.querySelector('path.errorbar')?.getAttribute('d') ?? '')
      .split('M')
      .filter((part) => part.trim() !== '')
      .map(numbers)
    return { bottom: Number(axis?.getAttribute('y2')), ticks, first: curve[1] ?? NaN, bars }
  })
}

for (const width of WIDTHS) {
  for (const scheme of ['light', 'dark'] as const) {
    test.describe(`the patterns of the apps at ${String(width)} px in a ${scheme} scheme`, () => {
      test('starts the linear value axis of a quantity which is not negative at 0, and cuts a bar there', async ({
        page,
      }) => {
        await open(page, width, scheme, 'Plasma')
        const { bottom, ticks, first, bars } = await drawn(page)
        // no tick below 0: the axis starts at 0 and not at a margin below it
        expect(ticks[0]).toBe('0')
        expect(ticks.filter((tick) => tick.startsWith('-') || tick.startsWith('−'))).toEqual([])
        // the curve starts at 0, on the lower edge of the plot box
        expect(Math.abs(first - bottom)).toBeLessThanOrEqual(0.5)
        // the bar of 4.6 ± 5.2 ng/ml at 36 h is a stem to the lower edge, which has no cap there:
        // a cap is a horizontal segment, and none lies on the lower edge
        const stems = bars.filter(([x1, , x2]) => x1 === x2)
        const caps = bars.filter(([, y1, , y2]) => y1 === y2)
        const cut = stems.filter(([, , , y2]) => Math.abs((y2 ?? 0) - bottom) <= 0.5)
        expect(cut).toHaveLength(1)
        expect(caps.filter(([, y]) => Math.abs((y ?? 0) - bottom) <= 0.5)).toEqual([])
        // every other bar ends above the lower edge and has both of its caps
        expect(caps).toHaveLength(2 * stems.length - 1)
      })

      test('leaves a logarithmic value axis to the rule of its decades', async ({ page }) => {
        await open(page, width, scheme, 'Plasma')
        const panel = page.locator('sbmlsim-app').locator('sbmlsim-panel').first()
        await panel.getByRole('checkbox', { name: 'logarithmic y' }).check()
        const svg = panel.locator('svg.sbmlsim-plot')
        // a logarithmic axis has no 0: its lower end is the decade below the data, and the bar
        // which reaches below 0 is cut at that end with no cap there, as before
        await expect
          .poll(() => svg.locator('.axis.y .tick text').first().textContent())
          .not.toBe('0')
      })

      test('labels the ticks of dose stops with bare numbers, inside the track and clear of each other', async ({
        page,
      }) => {
        await open(page, width, scheme, 'Doses')
        for (const id of ['oral', 'iv', 'wide']) {
          const control = knob(page, id)
          const ticks = control.locator('.knob-tick')
          if ((await ticks.count()) === 0) {
            // stops closer than a target of a pointer are named by the select of the stops
            await expect(control.locator(`select#knob-${id}-stops`)).toBeVisible()
            continue
          }
          const slider = await control.locator(`#knob-${id}`).boundingBox()
          const start = slider?.x ?? 0
          const end = start + (slider?.width ?? 0)
          const labels = control.locator('.knob-tick:not(.crowded) .knob-tick-label')
          const texts = await labels.allTextContents()
          // one format: the unit once, in the label of the knob, and a bare number on every tick
          await expect(control.locator('.knob-label')).toContainText('[mg]')
          for (const text of texts) {
            expect(text).toMatch(/^\d+(\.\d+)?$/)
          }
          const boxes = (await Promise.all((await labels.all()).map((one) => one.boundingBox())))
            .map((box) => ({ left: box?.x ?? 0, right: (box?.x ?? 0) + (box?.width ?? 0) }))
            .sort((a, b) => a.left - b.left)
          // every label inside the track, the last stop, at the maximum of the knob, aligned to
          // the end of the track
          for (const box of boxes) {
            expect(box.left).toBeGreaterThanOrEqual(start - 0.5)
            expect(box.right).toBeLessThanOrEqual(end + 0.5)
          }
          expect(Math.abs((boxes.at(-1)?.right ?? 0) - end)).toBeLessThanOrEqual(0.5)
          // no two labels closer than the gap of the thinning, 8 px
          for (let index = 1; index < boxes.length; index += 1) {
            expect(
              (boxes[index]?.left ?? 0) - (boxes[index - 1]?.right ?? 0),
            ).toBeGreaterThanOrEqual(7.5)
          }
        }
        // the readout at a stop is the number its tick writes: `4400` of 4395.9 mg, not `4396`
        await expect(knob(page, 'oral').locator('output[for="knob-oral"]')).toHaveText('4400')
        // a number of the stop longer than the readout keeps the readout of the value
        await expect(knob(page, 'wide').locator('output[for="knob-wide"]')).toHaveText('4396')
        // the stops of three significant digits: the first and the last stop are labelled
        const oral = await knob(page, 'oral')
          .locator('.knob-tick:not(.crowded) .knob-tick-label')
          .allTextContents()
        if (oral.length > 0) {
          expect(oral[0]).toBe('2200')
          expect(oral.at(-1)).toBe('17600')
        }
      })
    })
  }
}

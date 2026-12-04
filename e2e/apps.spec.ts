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

// The tab rows of three apps of pkdb_models (`e2e/models/apps.py`, `?model=` of the demo page):
// every title on one line, every tab of one height and padding in one row which never wraps, and
// on a phone, where the titles are wider than the app, a row which scrolls between two buttons,
// keeps the current tab in view and is moved by the keyboard, a button and a finger (0.14.3: the
// titles broke onto a second line of their tab before, a row of tabs of one and of two lines).

/** The tab rows of the apps: the model id and the titles of its pages. */
const TAB_APPS = {
  creatinine: ['Dose', 'Dosing protocol', 'Renal impairment'],
  icg: ['ICG liver function test', 'Risk after hepatectomy'],
  rapamycin: [
    'Dose and food',
    'CYP3A and drugs',
    'Liver and kidney',
    'Repeated doses',
    'Whole-body model',
  ],
} as const

/** What the row of the tabs draws, read off the shadow root of the app. */
interface TabRow {
  /** The titles of the tabs, the information tab last. */
  titles: string[]
  /** Every tab: its box, the lines of its text and its padding. */
  tabs: {
    left: number
    right: number
    top: number
    height: number
    lines: number
    padding: string
  }[]
  /** The view of the row. */
  left: number
  right: number
  /** Whether the row is wider than its view, and the buttons which step it are shown. */
  scrolls: boolean
  steps: boolean[]
  /** The index of the current tab. */
  current: number
  /** The width of the page, which never scrolls sideways. */
  page: number
}

/** Read the row of the tabs. */
async function tabRow(page: Page): Promise<TabRow> {
  return page.locator('sbmlsim-app').evaluate((element) => {
    const root = element.shadowRoot
    const nav = root?.querySelector<HTMLElement>('.nav')
    if (root === null || nav === null || nav === undefined) {
      throw new Error('the app has no row of tabs')
    }
    const box = nav.getBoundingClientRect()
    const tabs = [...nav.querySelectorAll<HTMLElement>('.tab')]
    return {
      titles: tabs.map((tab) => tab.textContent.trim()),
      tabs: tabs.map((tab) => {
        const it = tab.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents(tab)
        // the lines of the text: its boxes of distinct tops
        const tops = new Set([...range.getClientRects()].map((one) => Math.round(one.top)))
        const style = getComputedStyle(tab)
        return {
          left: it.left,
          right: it.right,
          top: it.top,
          height: it.height,
          lines: tops.size,
          padding: style.padding,
        }
      }),
      left: box.left,
      right: box.right,
      scrolls: nav.scrollWidth > nav.clientWidth + 1,
      steps: [...root.querySelectorAll<HTMLElement>('.nav-step')].map(
        (one) => getComputedStyle(one).display !== 'none',
      ),
      current: tabs.findIndex((tab) => tab.getAttribute('aria-current') === 'page'),
      page: document.documentElement.scrollWidth,
    }
  })
}

/** Whether a tab of the row lies wholly in its view. */
function inView(row: TabRow, index: number): boolean {
  const tab = row.tabs[index]
  return tab !== undefined && tab.left >= row.left - 1 && tab.right <= row.right + 1
}

/** The row once its scroll, smooth or snapping, has come to rest. */
async function restingTabRow(page: Page): Promise<TabRow> {
  let before = await tabRow(page)
  for (let tries = 0; tries < 40; tries += 1) {
    await page.waitForTimeout(150)
    const now = await tabRow(page)
    if (
      now.tabs.every((one, index) => Math.abs(one.left - (before.tabs[index]?.left ?? 0)) < 0.5)
    ) {
      return now
    }
    before = now
  }
  throw new Error('the row of the tabs does not come to rest')
}

/** Open the app of a tab row at a width in a scheme. */
async function openTabs(
  page: Page,
  model: keyof typeof TAB_APPS,
  width: number,
  scheme: 'light' | 'dark',
): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme })
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`${PAGE}?model=${model}&theme=${scheme}`)
  await expect(page.locator('sbmlsim-app').locator('.nav .tab')).toHaveCount(
    TAB_APPS[model].length + 1,
  )
  await expect(
    page.locator('sbmlsim-app').locator('sbmlsim-panel path.curve').first(),
  ).toBeVisible()
}

for (const width of WIDTHS) {
  for (const scheme of ['light', 'dark'] as const) {
    for (const model of Object.keys(TAB_APPS) as (keyof typeof TAB_APPS)[]) {
      test(`draws the tabs of the ${model} app as one even row at ${String(width)} px in a ${scheme} scheme`, async ({
        page,
      }, testInfo) => {
        await openTabs(page, model, width, scheme)
        const row = await restingTabRow(page)
        expect(row.titles).toEqual([...TAB_APPS[model], 'Information'])
        // every title on one line, every tab of one top, height and padding
        expect(row.tabs.map((one) => one.lines)).toEqual(row.tabs.map(() => 1))
        expect(new Set(row.tabs.map((one) => Math.round(one.top))).size).toBe(1)
        expect(new Set(row.tabs.map((one) => one.height)).size).toBe(1)
        expect(new Set(row.tabs.map((one) => one.padding)).size).toBe(1)
        // a phone scrolls the row between its buttons, a desktop shows every tab
        expect(row.scrolls).toBe(width === 390)
        expect(row.steps).toEqual([width === 390, width === 390])
        // the current tab, the first page, is in view, and the page never scrolls sideways
        expect(row.current).toBe(0)
        expect(inView(row, row.current)).toBe(true)
        expect(row.page).toBe(width)
        await testInfo.attach(`tabs-${model}-${String(width)}-${scheme}`, {
          body: await page.locator('sbmlsim-app').locator('.bar').screenshot(),
          contentType: 'image/png',
        })
      })
    }
  }
}

for (const model of Object.keys(TAB_APPS) as (keyof typeof TAB_APPS)[]) {
  test(`brings every tab of the ${model} app into view by the keyboard and the buttons at 390 px`, async ({
    page,
  }) => {
    await openTabs(page, model, 390, 'light')
    const app = page.locator('sbmlsim-app')
    const tabs = app.locator('.nav .tab')
    const count = TAB_APPS[model].length + 1
    // the keyboard: every tab focused in turn is scrolled wholly into view
    await tabs.first().focus()
    for (let index = 1; index < count; index += 1) {
      await page.keyboard.press('Tab')
      await expect(tabs.nth(index)).toBeFocused()
      const row = await restingTabRow(page)
      expect(inView(row, index), `tab ${String(index)}`).toBe(true)
    }
    // Enter on the last page makes it the current one, which stays in view
    await tabs.nth(count - 2).focus()
    await page.keyboard.press('Enter')
    await expect(tabs.nth(count - 2)).toHaveAttribute('aria-current', 'page')
    let row = await restingTabRow(page)
    expect(inView(row, count - 2)).toBe(true)
    // the buttons: back to the start, where the first tab is in view again
    const [back, forward] = await app.locator('.nav-step').all()
    if (back === undefined || forward === undefined) {
      throw new Error('the row has no buttons')
    }
    for (
      let step = 0;
      step < count && (await back.getAttribute('aria-disabled')) !== 'true';
      step += 1
    ) {
      await back.click()
      row = await restingTabRow(page)
    }
    expect(inView(row, 0)).toBe(true)
    await expect(forward).not.toHaveAttribute('aria-disabled')
  })
}

test('scrolls the tab row of the rapamycin app by a swipe and takes a tap at 390 px', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 900 },
    hasTouch: true,
    isMobile: true,
  })
  const page = await context.newPage()
  await page.goto(`${PAGE}?model=rapamycin`)
  const app = page.locator('sbmlsim-app')
  await expect(app.locator('sbmlsim-panel path.curve').first()).toBeVisible()
  const before = await restingTabRow(page)
  expect(before.scrolls).toBe(true)
  // a swipe to the left, as a finger moves the row
  const nav = app.locator('.nav')
  const box = await nav.boundingBox()
  if (box === null) {
    throw new Error('the row has no box')
  }
  const y = box.y + box.height / 2
  const session = await context.newCDPSession(page)
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + box.width - 20, y }],
  })
  for (let step = 1; step <= 10; step += 1) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: box.x + box.width - 20 - step * 20, y }],
    })
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  const after = await restingTabRow(page)
  expect(after.tabs[0]?.left ?? 0).toBeLessThan((before.tabs[0]?.left ?? 0) - 10)
  // a tap on a tab in view makes it the current page, which stays in view
  const shown = after.tabs.findIndex((_, index) => index > 0 && inView(after, index))
  expect(shown).toBeGreaterThan(0)
  await app.locator('.nav .tab').nth(shown).tap()
  await expect(app.locator('.nav .tab').nth(shown)).toHaveAttribute('aria-current', 'page')
  expect(inView(await restingTabRow(page), shown)).toBe(true)
  await context.close()
})

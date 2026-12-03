import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

// The sliders of the card of a page (`demo/stops.html`, `e2e/models/stops.py`): the flow of the
// toy lobule, whose scan the slider marks, the oxygen of half the uptake, whose nine stops lie
// within a sixth of the slider as the warm ischemia times of the machine perfusion do, and the
// ATP turnover, whose four stops named in words lie a target of a pointer apart. The stops of a
// knob are named once: by ticks under the slider where every two of them are 24 px apart or more,
// else by the select of the stops. The thumb is drawn at the size the ticks and the marks are
// placed for in every browser (`range.css`), which this file checks in Chrome and in WebKit
// (`playwright.config.ts`), by the pixels of the thumb.

/** The page of the stops. */
const PAGE = '/demo/stops.html'
/** The widths every view is checked at: a phone and a desktop. */
const WIDTHS = [390, 1440]

/** The card of the knobs of the page. */
function card(page: Page): Locator {
  return page.locator('sbmlsim-app').locator('.knobs')
}

/** The control of a knob of the card, by the id of its knob. */
function knob(page: Page, id: string): Locator {
  return card(page)
    .locator('.knob')
    .filter({ has: page.locator(`#knob-${id}`) })
}

/** Open the page at a width in a scheme and wait for its card. */
async function open(page: Page, width: number, scheme: 'light' | 'dark' = 'light'): Promise<void> {
  await page.emulateMedia({ colorScheme: scheme })
  await page.setViewportSize({ width, height: 1000 })
  await page.goto(scheme === 'dark' ? `${PAGE}?theme=dark` : PAGE)
  await expect(page.locator('sbmlsim-panel path.curve').first()).toBeVisible()
  await expect(card(page).locator('#knob-kdeg')).toBeVisible()
}

/** The centre of a box along x. */
function centre(box: { x: number; width: number } | null | undefined): number {
  return (box?.x ?? Number.NaN) + (box?.width ?? Number.NaN) / 2
}

/**
 * The centre of the thumb of a slider along x, in px of the page, read off its pixels: the run of
 * pixels of the colour of the thumb in a row of its upper part, where the track is not.
 */
async function thumbCentre(page: Page, slider: Locator): Promise<number> {
  // the ring of the focus around the thumb is cut at the ends of the slider, so it is measured
  // without the focus
  await slider.evaluate((one) => {
    ;(one as HTMLElement).blur()
  })
  const box = await slider.boundingBox()
  const shot = (await slider.screenshot()).toString('base64')
  const run = await page.evaluate(async (shot) => {
    const bytes = Uint8Array.from(atob(shot), (char) => char.charCodeAt(0))
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    if (context === null) {
      return null
    }
    context.drawImage(image, 0, 0)
    // a row a fifth of the thumb from its top: the thumb crosses it, the track lies lower, and
    // the colour most of the row has is the card behind the slider
    const row = Math.round(image.height * 0.2)
    const pixels = context.getImageData(0, row, image.width, 1).data
    const counts = new Map<string, number>()
    for (let x = 0; x < image.width; x += 1) {
      const key = String(pixels.slice(4 * x, 4 * x + 3))
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    const behind = ([...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '0,0,0')
      .split(',')
      .map(Number)
    let [first, last] = [-1, -1]
    for (let x = 0; x < image.width; x += 1) {
      const off =
        Math.abs((pixels[4 * x] ?? 0) - (behind[0] ?? 0)) +
        Math.abs((pixels[4 * x + 1] ?? 0) - (behind[1] ?? 0)) +
        Math.abs((pixels[4 * x + 2] ?? 0) - (behind[2] ?? 0))
      if (off > 90) {
        first = first < 0 ? x : first
        last = x
      }
    }
    return first < 0 ? null : { first, last, width: image.width }
  }, shot)
  if (run === null || box === null) {
    throw new Error('no thumb in the pixels of the slider')
  }
  const scale = run.width / box.width
  return box.x + (run.first + run.last + 1) / 2 / scale
}

for (const width of WIDTHS) {
  for (const scheme of ['light', 'dark'] as const) {
    test.describe(`the stops of a slider at ${String(width)} px in a ${scheme} scheme`, () => {
      test('names dense stops by the select of the stops and draws no ticks under the slider', async ({
        page,
      }) => {
        await open(page, width, scheme)
        const dense = knob(page, 'km')
        const select = dense.locator('select#knob-km-stops')
        await expect(select).toBeVisible()
        await expect(select.locator('option:not([disabled])')).toHaveCount(9)
        await expect(dense.locator('.knob-tick')).toHaveCount(0)
        // every stop is reached: by the select, and by the arrow keys from stop to stop
        await select.selectOption({ label: '31.67 µM' })
        await expect(dense.locator('output[for="knob-km"]')).toHaveText('31.67')
        await dense.locator('#knob-km').focus()
        await page.keyboard.press('ArrowLeft')
        await expect(dense.locator('output[for="knob-km"]')).toHaveText('31.5')
        await expect(select).toHaveValue('31.5')
      })

      test('draws stops apart as ticks without a select, labels thinned without overlap, every stop a target', async ({
        page,
      }) => {
        await open(page, width, scheme)
        const spread = knob(page, 'kdeg')
        await expect(spread.locator('select')).toHaveCount(0)
        const ticks = spread.locator('.knob-tick')
        await expect(ticks).toHaveCount(4)
        const marks = spread.locator('.knob-tick-mark')
        const centres = (
          await Promise.all((await marks.all()).map((one) => one.boundingBox()))
        ).map(centre)
        // a target of a pointer apart, every two of them
        for (let index = 1; index < centres.length; index += 1) {
          expect((centres[index] ?? 0) - (centres[index - 1] ?? 0)).toBeGreaterThanOrEqual(24)
        }
        // the labels drawn: the first and the last always, none running into another
        const labels = spread.locator('.knob-tick:not(.crowded) .knob-tick-label')
        const drawn = await labels.allTextContents()
        expect(drawn[0]).toBe('none at all')
        expect(drawn.at(-1)).toBe('long turnover')
        const boxes = await Promise.all((await labels.all()).map((one) => one.boundingBox()))
        for (let index = 1; index < boxes.length; index += 1) {
          const before = boxes[index - 1]
          expect(boxes[index]?.x ?? 0).toBeGreaterThan((before?.x ?? 0) + (before?.width ?? 0))
        }
        const slider = await spread.locator('#knob-kdeg').boundingBox()
        for (const box of boxes) {
          expect(box?.x ?? -1).toBeGreaterThanOrEqual((slider?.x ?? 0) - 1)
          expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
            (slider?.x ?? 0) + (slider?.width ?? 0) + 1,
          )
        }
        // a click on a tick, labelled or not, moves the knob to its stop
        const values = ['0', '0.15', '0.3', '0.6']
        for (const [index, value] of values.entries()) {
          const box = await marks.nth(index).boundingBox()
          await page.mouse.click(centre(box), (box?.y ?? 0) + 2)
          await expect(spread.locator('output[for="knob-kdeg"]')).toHaveText(value)
          await expect(ticks.nth(index)).toHaveClass(/\bat\b/)
        }
        // the slider names the stop it is at for a screen reader
        await expect(spread.locator('#knob-kdeg')).toHaveAttribute(
          'aria-valuetext',
          /long turnover/,
        )
      })
    })
  }

  test(`places the ticks and the marks of a scan at the centre of the thumb at ${String(width)} px`, async ({
    page,
  }) => {
    await open(page, width)
    const spread = knob(page, 'kdeg')
    const slider = spread.locator('#knob-kdeg')
    const marks = spread.locator('.knob-tick-mark')
    for (let index = 0; index < 4; index += 1) {
      const box = await marks.nth(index).boundingBox()
      await page.mouse.click(centre(box), (box?.y ?? 0) + 2)
      await expect(spread.locator('.knob-tick').nth(index)).toHaveClass(/\bat\b/)
      expect(Math.abs((await thumbCentre(page, slider)) - centre(box))).toBeLessThanOrEqual(1)
    }
    // the thumb at either end of the flow, half a thumb inside the slider, and the marks of its
    // scan on the travel of the thumb between them
    const flow = card(page).locator('#knob-flow')
    await flow.focus()
    await page.keyboard.press('Home')
    const before = await flow.boundingBox()
    const low = (await thumbCentre(page, flow)) - (before?.x ?? 0)
    await flow.focus()
    await page.keyboard.press('End')
    const high = (before?.x ?? 0) + (before?.width ?? 0) - (await thumbCentre(page, flow))
    const thumb = await flow.evaluate((one) =>
      parseFloat(getComputedStyle(one).getPropertyValue('--_thumb')),
    )
    expect(Math.abs(low - thumb / 2)).toBeLessThanOrEqual(1)
    expect(Math.abs(high - thumb / 2)).toBeLessThanOrEqual(1)
    const [min, max] = await flow.evaluate((one) => [
      Number((one as HTMLInputElement).min),
      Number((one as HTMLInputElement).max),
    ])
    await card(page).getByRole('button', { name: 'scan perfusate flow', exact: true }).click()
    const dots = card(page).locator('.knob-mark')
    await expect(dots).toHaveCount(3)
    const after = await flow.boundingBox()
    for (const [index, value] of [0.5, 1, 2].entries()) {
      const expected =
        (after?.x ?? 0) + thumb / 2 + (((after?.width ?? 0) - thumb) * (value - min)) / (max - min)
      expect(Math.abs(centre(await dots.nth(index).boundingBox()) - expected)).toBeLessThanOrEqual(
        1,
      )
    }
  })
}

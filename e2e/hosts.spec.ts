import { expect, test } from '@playwright/test'
import type { Locator, Page, Request } from '@playwright/test'

/** The pages of the three hosts, as the endpoint serves them. */
const HOSTS = ['plain.html', 'slides.html', 'docs.html']

/**
 * Count the requests of a page which match, as the page asked for them.
 *
 * An endpoint which holds as many requests of a model as it may sheds one more
 * with a 503, and the client sends it again (`BUSY_ATTEMPTS` of the client):
 * a request which was shed is one the page asked for once, so it is not
 * counted, whatever the load of the endpoint is while the tests run.
 *
 * @param page the page
 * @param matches whether a request is one of those which are counted
 * @returns the count so far
 */
function countAsked(page: Page, matches: (request: Request) => boolean): { count: () => number } {
  let n = 0
  page.on('request', (request) => {
    if (matches(request)) {
      n += 1
    }
  })
  page.on('response', (response) => {
    if (response.status() === 503 && matches(response.request())) {
      n -= 1
    }
  })
  return { count: () => n }
}

/** The simulation requests of a page, which the tests count. */
function countSimulations(page: Page): { count: () => number } {
  return countAsked(
    page,
    (request) => request.method() === 'POST' && request.url().endsWith('/simulate'),
  )
}

/** The geometry of every curve of the figure, which changes when a curve does. */
async function curves(panel: Locator): Promise<string> {
  const paths = await panel
    .locator('svg path')
    .evaluateAll((all) => all.map((p) => p.getAttribute('d') ?? ''))
  return paths.join('|')
}

/** The position of the slide which is shown, from the classes the deck sets. */
function slideIndex(page: Page): Promise<number> {
  return page.evaluate(() =>
    [...document.querySelectorAll('.slides > section')].findIndex((slide) =>
      slide.classList.contains('present'),
    ),
  )
}

/** Open a page and wait until the figure is drawn, on the slide where it is. */
async function open(page: Page, name: string): Promise<Locator> {
  // the deck opens on the slide of the panel, which needs no transition to it
  await page.goto(name === 'slides.html' ? '/demo/slides.html#/1' : `/demo/${name}`)
  const panel = page.locator('sbmlsim-panel')
  await expect(panel.locator('svg path').first()).toBeVisible()
  return panel
}

test.describe('the element works on every host', () => {
  for (const name of HOSTS) {
    test(`renders and updates on ${name}`, async ({ page }) => {
      const simulations = countSimulations(page)
      const panel = await open(page, name)
      await expect.poll(simulations.count).toBe(1)
      const before = await curves(panel)
      expect(before).not.toBe('')
      // a panel alone is as tall as what it draws: the room a card of an app
      // gives it above its body is none here
      const room = await panel.evaluate((element) => {
        const inner = element.shadowRoot
        const head = inner?.querySelector('.head')?.getBoundingClientRect().bottom ?? 0
        const body = inner?.querySelector('.body')?.getBoundingClientRect().top ?? 0
        const box = inner?.querySelector('.panel')
        return body - head - (box ? Number.parseFloat(getComputedStyle(box).rowGap) : 0)
      })
      expect(room).toBeCloseTo(0, 0)

      // the first control of the panel, which is the knob the run grids over:
      // a slider on the deck, a select on the two pages of the renal panels.
      // Two steps of the arrow key are what a reader does, and they have to
      // move the curve: the model is nearly linear in the dose, so the curve of
      // a smaller dose is the same shape, and it is the frame which makes the
      // difference visible. The value axis is taken over the whole answer, so
      // the curve of a smaller dose is drawn lower in an axis which holds still
      // instead of being redrawn identically in an axis scaled to itself
      const knob = panel.locator('input[type=range], select').first()
      await knob.focus()
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press('ArrowLeft')
      await expect.poll(() => curves(panel)).not.toBe(before)
      // a move of the gridded knob is read out of the grid which is drawn, and
      // the pause is longer than the debounce of a release
      await page.waitForTimeout(500)
      expect(simulations.count()).toBe(1)
    })
  }
})

test.describe('the slides', () => {
  test('keep their keyboard navigation while a knob has focus', async ({ page }) => {
    await open(page, 'slides.html')
    const knob = page.locator('sbmlsim-panel input[type=range]').first()
    await knob.focus()
    // the knob takes the arrow keys, and the deck stays on its slide; the key
    // moves the dose of 12.5 to 50 mg by one step of its ladder, 0.5 mg, and
    // not by the hundredth of its span a browser moves a free slider by
    expect(await knob.inputValue()).toBe('25')
    await page.keyboard.press('ArrowLeft')
    expect(await knob.inputValue()).toBe('24.5')
    expect(await slideIndex(page)).toBe(1)
    // a key the knob has no use for still turns the page
    await page.keyboard.press('n')
    await expect.poll(() => slideIndex(page)).toBe(2)
  })

  test('the figure reads its values with the arrow keys and keeps them from the deck', async ({
    page,
  }) => {
    const panel = await open(page, 'slides.html')
    const figure = panel.getByRole('slider', { name: /^Values of / })
    await figure.focus()
    await expect(figure).toHaveAttribute('aria-valuenow', '0')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    // the deck stays on its slide, and the readout is at the third point, in
    // words for a screen reader and in its box for the eye
    expect(await slideIndex(page)).toBe(1)
    await expect(figure).toHaveAttribute('aria-valuenow', '2')
    await expect(figure).toHaveAttribute('aria-valuetext', /^[\d.]+ min: plasma [\d.e+-]+ μM$/)
    await expect(panel.locator('.readout')).toBeVisible()
    await expect(panel.locator('.readout-time')).toHaveText(/^[\d.]+ min$/)
    // the summary of the figure is its description
    await expect(figure).toHaveAccessibleDescription(/plasma: highest [\d.]+ μM at [\d.]+ min/)
    // a key the readout has no use for still turns the page
    await page.keyboard.press('n')
    await expect.poll(() => slideIndex(page)).toBe(2)
  })

  test('puts the readout on the point it reads out on a scaled slide, in the colour of the curve', async ({
    page,
  }) => {
    // the deck scales its slides to the window, by a sixth here, and the
    // overlay of the readout is placed in the pixels of the slide, not of the
    // screen
    await page.setViewportSize({ width: 1280, height: 820 })
    const panel = await open(page, 'slides.html')
    const scaled = await page.evaluate(() => {
      const slides = document.querySelector('.slides')
      return slides === null ? '' : getComputedStyle(slides).transform
    })
    expect(scaled).not.toBe('none')
    const plot = await panel.locator('.plot').boundingBox()
    if (plot === null) {
      throw new Error('the panel has no plot')
    }
    for (const share of [0.2, 0.6, 0.9]) {
      const at = { x: plot.x + plot.width * share, y: plot.y + plot.height / 2 }
      await page.mouse.move(at.x, at.y)
      await expect(panel.locator('.crosshair')).toBeVisible()
      const crosshair = await panel.locator('.crosshair').boundingBox()
      // the nearest point of a grid of 51 points over less than the width of
      // the plot is at most half a step of the grid away from the pointer
      expect(Math.abs((crosshair?.x ?? 0) - at.x), String(share)).toBeLessThan(plot.width / 100 + 2)
    }
    // the dot on the crosshair and the swatch of the box are of the colour of
    // the curve, which the scheme of the page decides
    const colours = await panel.evaluate((host) => {
      const root = host.shadowRoot
      const colour = (selector: string, property: 'stroke' | 'backgroundColor'): string => {
        const found = root?.querySelector(selector)
        return found ? getComputedStyle(found)[property] : ''
      }
      return {
        curve: colour('svg path.curve', 'stroke'),
        dot: colour('.dot', 'backgroundColor'),
        swatch: colour('.readout-swatch', 'backgroundColor'),
      }
    })
    expect(colours.dot).toBe(colours.curve)
    expect(colours.swatch).toBe(colours.curve)
  })

  test('a mouse drag moves the knob onto its ladder and leaves the slide', async ({ page }) => {
    await open(page, 'slides.html')
    const knob = page.locator('sbmlsim-panel input[type=range]').first()
    const before = await knob.inputValue()
    const box = await knob.boundingBox()
    if (box === null) {
      throw new Error('the knob has no box')
    }
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width * 0.9, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.1, y, { steps: 8 })
    await page.mouse.up()
    expect(await slideIndex(page)).toBe(1)
    const after = await knob.inputValue()
    expect(after).not.toBe(before)
    // the slider moves freely and the knob puts it onto its ladder of 0.5 mg,
    // where its thumb is and which its value shows
    expect(Number(after) * 2).toBe(Math.round(Number(after) * 2))
    await expect(page.locator('sbmlsim-panel output.knob-value').first()).toHaveText(after)
  })

  test('the panel is readable on a dark reveal theme', async ({ page }) => {
    const panel = await open(page, 'slides.html')
    // the contrast of the text and of the first curve against what is behind
    // them, from the colours the browser computed, so a token which does not
    // reach the shadow root fails here
    const ratios = await panel.evaluate((host) => {
      const parse = (text: string): number[] => (text.match(/[\d.]+/g) ?? []).map(Number)
      const lin = (c: number): number => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      }
      const luminance = ([r = 0, g = 0, b = 0]: number[]): number =>
        0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
      const ratio = (a: string, b: string): number => {
        const [x, y] = [luminance(parse(a)), luminance(parse(b))]
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
      }
      const root = host.shadowRoot
      if (root === null) {
        throw new Error('the element has no shadow root')
      }
      const style = (selector: string): CSSStyleDeclaration => {
        const found = root.querySelector(selector)
        if (found === null) {
          throw new Error(`no ${selector}`)
        }
        return getComputedStyle(found)
      }
      const page = getComputedStyle(document.body).backgroundColor
      const select = style('select')
      return {
        title: ratio(style('.title').color, page),
        label: ratio(style('.knob-label').color, page),
        curve: ratio(style('svg path').stroke, page),
        select: ratio(select.color, select.backgroundColor),
      }
    })
    expect(ratios.title).toBeGreaterThan(7)
    expect(ratios.label).toBeGreaterThan(4.5)
    expect(ratios.select).toBeGreaterThan(4.5)
    expect(ratios.curve).toBeGreaterThan(3)
  })

  /**
   * Hold the requests of a route until the test lets them go.
   *
   * A request the page stopped in the meantime is gone, which is what a freeze
   * does to it, so letting it go then is no error.
   */
  async function hold(page: Page, matches: (url: string) => boolean): Promise<() => void> {
    let release = (): void => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(
      (url) => matches(url.pathname),
      async (route) => {
        await gate
        await route.continue().catch(() => undefined)
      },
    )
    return release
  }

  /**
   * The moments a deck passes over the slide of a panel at: as the panel
   * starts, with two slides turned in one task, and while it reads its
   * declaration or runs its first simulation, whose request is held until the
   * deck has left the slide.
   */
  const PASSED_OVER: { name: string; route: ((path: string) => boolean) | null }[] = [
    { name: 'as it started', route: null },
    {
      name: 'while it read its declaration',
      route: (path) => path.endsWith('/panels/dose_plasma'),
    },
    { name: 'while it ran its first simulation', route: (path) => path.endsWith('/simulate') },
  ]

  for (const { name, route } of PASSED_OVER) {
    test(`draws the panel of a slide the deck passed over ${name}`, async ({ page }) => {
      // a lecturer who pages forward through a deck shows the slide of the
      // panel for a moment and leaves it, which freezes the panel; the slide is
      // drawn when the deck comes back to it
      const release = route === null ? null : await hold(page, route)
      await page.goto('/demo/slides.html#/0')
      await expect.poll(() => slideIndex(page)).toBe(0)
      // the deck of the page is a binding of its script and no property of the
      // window, so it is reached by an expression of the page
      if (route === null) {
        await page.evaluate('deck.next(); deck.next()')
      } else {
        const held = page.waitForRequest((request) => route(new URL(request.url()).pathname))
        await page.evaluate('deck.next()')
        await held
        await page.evaluate('deck.next()')
      }
      await expect.poll(() => slideIndex(page)).toBe(2)
      await page.waitForTimeout(1500)
      release?.()
      await page.unrouteAll({ behavior: 'ignoreErrors' })
      await page.evaluate('deck.prev()')
      const panel = page.locator('sbmlsim-panel')
      await expect(panel.locator('svg path.curve').first()).toBeVisible()
      await expect(panel.locator('.pending')).toHaveCount(0)
      await expect(panel.locator('.error')).toHaveCount(0)
      await expect(panel.locator('input[type=range]').first()).toBeEnabled()
    })
  }
})

test.describe('an endpoint which sheds a request', () => {
  test('is asked again after the time it names, and the panel loads meanwhile', async ({
    page,
  }) => {
    // the service answers a request of a model beyond the requests it holds
    // with a 503 and a Retry-After, which is no failure: the panel waits, says
    // that it loads and shows no error, and draws the answer of the next try
    let shed = 0
    await page.route('**/panels/renal_urine/simulate', async (route) => {
      if (shed === 0) {
        shed += 1
        await route.fulfill({
          status: 503,
          headers: { 'retry-after': '1', 'content-type': 'application/json' },
          body: JSON.stringify({ detail: 'The service is busy, retry the request shortly.' }),
        })
        return
      }
      await route.continue()
    })
    const answered = page.waitForResponse(
      (response) => response.url().endsWith('/simulate') && response.status() === 503,
    )
    await page.goto('/demo/plain.html')
    await answered
    const panel = page.locator('sbmlsim-panel')
    await expect(panel.locator('.pending')).toHaveText('Loading the panel')
    await expect(panel.locator('.error')).toHaveCount(0)
    await expect(panel.locator('svg path.curve').first()).toBeVisible()
    await expect(panel.locator('.error')).toHaveCount(0)
    expect(shed).toBe(1)
  })
})

test.describe('a panel frozen while it reads its study data', () => {
  test('draws its figure over the data when it is activated again', async ({ page }) => {
    let release = (): void => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/panels/renal_urine/data**', async (route) => {
      await gate
      await route.continue().catch(() => undefined)
    })
    const requested = page.waitForRequest((request) => request.url().includes('/data'))
    await page.goto('/demo/plain.html')
    await requested
    const panel = page.locator('sbmlsim-panel')
    await panel.evaluate((element) => {
      ;(element as unknown as { freeze: () => void }).freeze()
    })
    release()
    await page.waitForTimeout(500)
    await panel.evaluate((element) => {
      void (element as unknown as { activate: () => Promise<void> }).activate()
    })
    await expect(panel.locator('svg path.curve').first()).toBeVisible()
    await expect(panel.locator('.pending')).toHaveCount(0)
    // the study of the panel was measured after 5 mg, and its points are drawn
    // under the curve of that dose out of the data the panel read once
    await panel.getByRole('combobox', { name: 'dose' }).selectOption({ label: '5 mg' })
    await expect(panel.locator('svg g.points').first()).toBeVisible()
  })
})

/**
 * Measure the contrast of the text of a panel against the page and against
 * its own surface.
 *
 * The page is the first background painted from the body up, else the canvas
 * of the scheme the page declares; the surface is the first one painted on the
 * way up from the text through the shadow root. Each text gets the smaller of
 * the two, so a panel which painted no surface of its own, or one which
 * painted a surface of the other scheme than its text, fails here.
 */
async function readability(panel: Locator): Promise<Record<string, number>> {
  return panel.evaluate((host) => {
    const parse = (text: string): number[] => (text.match(/[\d.]+/g) ?? []).map(Number)
    const lin = (c: number): number => {
      const s = c / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    const luminance = ([r = 0, g = 0, b = 0]: number[]): number =>
      0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    const ratio = (a: string, b: string): number => {
      const [x, y] = [luminance(parse(a)), luminance(parse(b))]
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
    }
    const painted = (paint: string): boolean => parse(paint).length < 4 || parse(paint)[3] !== 0
    const behind = (start: Element): string | null => {
      let node: Node | null = start
      while (node !== null) {
        if (node instanceof Element) {
          const paint = getComputedStyle(node).backgroundColor
          if (painted(paint)) {
            return paint
          }
        }
        node = node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode
      }
      return null
    }
    const scheme = getComputedStyle(document.documentElement).colorScheme
    const canvas =
      scheme.includes('dark') &&
      (!scheme.includes('light') || matchMedia('(prefers-color-scheme: dark)').matches)
        ? 'rgb(18, 18, 18)'
        : 'rgb(255, 255, 255)'
    const page = behind(document.body) ?? canvas
    const root = host.shadowRoot
    if (root === null) {
      throw new Error('the element has no shadow root')
    }
    const measured: Record<string, number> = {}
    const measure = (
      name: string,
      found: Element | null,
      colour: (style: CSSStyleDeclaration) => string,
    ): void => {
      if (found === null) {
        throw new Error(`no ${name}`)
      }
      const ink = colour(getComputedStyle(found))
      measured[name] = Math.min(ratio(ink, page), ratio(ink, behind(found) ?? page))
    }
    measure('title', root.querySelector('.title'), (style) => style.color)
    measure('knob', root.querySelector('.knob-label'), (style) => style.color)
    for (const [index, label] of [...root.querySelectorAll('svg text.axis-label')].entries()) {
      measure(`axis label ${String(index)}`, label, (style) => style.fill)
    }
    measure('tick', root.querySelector('svg .tick text'), (style) => style.fill)
    for (const [index, entry] of [...root.querySelectorAll('svg .legend-entry text')].entries()) {
      measure(`legend ${String(index)}`, entry, (style) => style.fill)
    }
    return measured
  })
}

test.describe('the scheme of the page', () => {
  /** The cases: the page, the scheme of the system and the scheme of the page. */
  const CASES: { page: string; system: 'light' | 'dark'; dark: boolean }[] = [
    { page: 'plain.html', system: 'dark', dark: false },
    { page: 'plain.html', system: 'light', dark: false },
    { page: 'docs.html', system: 'dark', dark: false },
    { page: 'docs.html', system: 'light', dark: true },
  ]

  for (const { page: name, system, dark } of CASES) {
    const palette = dark ? 'its dark palette' : 'a light page'
    test(`a panel on ${name}, ${palette}, is readable under a ${system} system`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: system })
      await page.goto(`/demo/${name}`)
      if (dark) {
        // the dark palette of the documentation theme, as its toggle sets it
        await page.evaluate(() => {
          document.body.setAttribute('data-md-color-scheme', 'slate')
        })
      }
      const panel = page.locator('sbmlsim-panel')
      await expect(panel.locator('svg .legend-entry text').first()).toBeVisible()
      const ratios = await readability(panel)
      expect(Object.keys(ratios).length).toBeGreaterThan(5)
      for (const [part, value] of Object.entries(ratios)) {
        expect(value, part).toBeGreaterThanOrEqual(4.5)
      }
      // the panel is of the scheme of the page and not of the system, and it
      // paints the surface of that scheme
      const scheme = await panel.evaluate((element) => getComputedStyle(element).colorScheme)
      expect(scheme.includes('dark')).toBe(dark)
      const surface = await panel.evaluate((element) => {
        const box = element.shadowRoot?.querySelector('.panel')
        return box ? getComputedStyle(box).backgroundColor : ''
      })
      expect(surface).not.toBe('rgba(0, 0, 0, 0)')
    })
  }
})

test.describe('the slides on a touch screen', () => {
  test.use({ hasTouch: true })

  /** Swipe from one point to another with real touch events, as a finger does. */
  async function swipe(
    page: Page,
    from: { x: number; y: number },
    to: { x: number; y: number },
  ): Promise<void> {
    const session = await page.context().newCDPSession(page)
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [from],
    })
    for (let step = 1; step <= 6; step += 1) {
      const at = {
        x: from.x + ((to.x - from.x) * step) / 6,
        y: from.y + ((to.y - from.y) * step) / 6,
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at] })
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await session.detach()
  }

  test('a swipe which starts on the panel does not change the slide', async ({ page }) => {
    await open(page, 'slides.html')
    // the control which the swipe is made to prove: the same gesture turns the
    // slide where it starts outside the element, so a swipe which does not
    // turn it on the panel is the attribute `data-prevent-swipe` at work and
    // not a gesture reveal does not read
    const title = await page.locator('sbmlsim-panel .title').boundingBox()
    if (title === null) {
      throw new Error('the panel has no title')
    }
    const start = { x: title.x + title.width / 2, y: title.y + title.height / 2 }
    await swipe(page, start, { x: start.x - 300, y: start.y })
    expect(await slideIndex(page)).toBe(1)
    await swipe(page, { x: 1100, y: 40 }, { x: 600, y: 40 })
    await expect.poll(() => slideIndex(page)).toBe(2)
  })
})

test.describe('the legend', () => {
  /** The width of a page which gives the legend its whole column. */
  const WIDE = 1280

  for (const width of [WIDE, 390]) {
    test(`tells the curves apart at ${String(width)} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await open(page, 'docs.html')
      const entries = await page.locator('sbmlsim-panel .legend-entry').evaluateAll((all) =>
        all.map((entry) => {
          const lines = [...entry.querySelectorAll('text')]
          const boxes = lines.map((line) => line.getBoundingClientRect())
          return {
            text: lines.map((line) => line.textContent).join(' '),
            top: Math.min(...boxes.map((box) => box.top)),
            bottom: Math.max(...boxes.map((box) => box.bottom)),
            left: Math.min(...boxes.map((box) => box.left)),
            right: Math.max(...boxes.map((box) => box.right)),
          }
        }),
      )
      expect(entries.length).toBeGreaterThanOrEqual(2)
      const names = entries.map((entry) => entry.text)
      expect(new Set(names).size).toBe(names.length)
      // the curves of this panel are one quantity in one unit, so the unit is
      // on the axis and every entry is the short label of its curve, which
      // fits the column of a phone as well as the one of a page
      expect(names.join('')).not.toContain('…')
      // no entry runs into the next one, whether the legend is the column
      // beside the plot, where the entries are stacked, or the band below it,
      // where they are packed into rows
      for (const [index, entry] of entries.entries()) {
        const next = entries[index + 1]
        if (next !== undefined) {
          const stacked = entry.bottom <= next.top + 1
          const beside = entry.right <= next.left + 1
          expect(stacked || beside).toBe(true)
        }
      }
    })
  }

  for (const width of [WIDE, 390]) {
    test(`is left out for one curve without study data, which the y label names, at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto('/demo/app.html')
      await page.evaluate(() => document.querySelector('sbmlsim-app')?.setAttribute('page', 'dose'))
      const app = page.locator('sbmlsim-app')
      const panels = app.locator('sbmlsim-panel')
      await expect(panels.nth(1).locator('svg path.curve')).toBeVisible()
      // the two panels of the page draw one curve each and no study data
      for (const index of [0, 1]) {
        const figure = panels.nth(index).locator('svg')
        await expect(figure.locator('.legend-entry')).toHaveCount(0)
        await expect(figure.locator('.axis.y .axis-label')).toHaveText(
          index === 0 ? 'plasma concentration [μM]' : 'amount excreted [μmol]',
        )
      }
      // a panel of two curves, and one of a curve with study data, keep theirs
      await page.evaluate(() =>
        document.querySelector('sbmlsim-app')?.setAttribute('page', 'patient'),
      )
      await expect(panels.nth(0).locator('svg .legend-entry')).toHaveCount(2)
      await expect(panels.nth(1).locator('svg .legend-entry').first()).toHaveText('urine')
    })
  }
})

/** The part of the library of the IIFE the tests of a figure call in the page. */
interface Library {
  plotSvg: (spec: object) => string
  fontOf: (element: Element) => object | null
  canvasMeasure: (font: object) => ((text: string, size: number) => number) | null
}

test.describe('the legend of a narrow figure', () => {
  /** The curves of the kidney of the HCTZ body model, which share their start in pairs. */
  const KIDNEY = ['plasma', 'interstitium', 'cells', 'interstitium unbound', 'cells unbound']

  /**
   * Draw a figure of the kidney curves with the library of the page, measured in the font of the
   * page, as a card of the body figure at 1440 px draws it, and read what it writes.
   */
  async function kidney(
    page: Page,
    width: number,
    height: number,
    least?: number,
  ): Promise<{ legend: string[]; below: boolean; yLabel: string[]; plot: number }> {
    await page.goto('/demo/plain.html')
    return page.evaluate(
      ({ labels, width, height, least }) => {
        const web = (globalThis as unknown as { sbmlsimWeb: Library }).sbmlsimWeb
        const font = web.fontOf(document.body)
        const measure = font === null ? undefined : (web.canvasMeasure(font) ?? undefined)
        const host = document.createElement('div')
        host.innerHTML = web.plotSvg({
          x: [0, 25, 50, 75, 100],
          xLabel: 'time [h]',
          yLabel: 'concentration',
          logY: false,
          width,
          height,
          ...(least === undefined ? {} : { minPlotHeight: least }),
          ...(measure === undefined ? {} : { measure }),
          series: labels.map((label, index) => ({
            id: `c${String(index)}`,
            label,
            unit: 'µM',
            scale: 'linear' as const,
            values: [0, 1.5 - index * 0.2, 0.4, 0.1, 0],
          })),
        })
        document.body.append(host)
        const svg = host.querySelector('svg')
        return {
          legend: [...(svg?.querySelectorAll('.legend-entry') ?? [])].map((entry) =>
            [...entry.querySelectorAll('text')].map((one) => one.textContent).join(' '),
          ),
          below: svg?.querySelector('.legend.below') !== null,
          yLabel: [...(svg?.querySelectorAll('.axis.y .axis-label') ?? [])].map(
            (one) => one.textContent,
          ),
          plot:
            Number(svg?.querySelector('.axis.y .axis-line')?.getAttribute('y2')) -
            Number(svg?.querySelector('.axis.y .axis-line')?.getAttribute('y1')),
        }
      },
      { labels: KIDNEY, width, height, least },
    )
  }

  test('keeps two labels which share their start apart in a card of 254 px (#40)', async ({
    page,
  }) => {
    // a figure which keeps its plot, as a panel does (`minPlotHeight`)
    const drawn = await kidney(page, 254, 178, 160)
    expect(new Set(drawn.legend).size).toBe(KIDNEY.length)
    // the legend writes them whole, below the plot where the column beside it
    // would cut `interstitium` and `interstitium unbound` to one text, or in a
    // column wide enough to wrap them at their words; the figure grows under
    // either, so the plot keeps its height and the y label its line
    expect(drawn.legend).toEqual(KIDNEY)
    expect(drawn.plot).toBeGreaterThanOrEqual(160)
    expect(drawn.yLabel).toEqual(['concentration [µM]'])
  })

  test('keeps them apart in a column which cuts them, by their start and their end', async ({
    page,
  }) => {
    // a figure too low for the rows of a band keeps the column
    const drawn = await kidney(page, 254, 120)
    expect(drawn.below).toBe(false)
    expect(new Set(drawn.legend).size).toBe(KIDNEY.length)
  })
})

test.describe('the app shell', () => {
  /** The requests of one kind the page made, which the tests count. */
  function countRequests(page: Page, ends: string): { urls: () => string[] } {
    const urls: string[] = []
    page.on('request', (request) => {
      if (request.url().endsWith(ends)) {
        urls.push(request.url())
      }
    })
    // a request the endpoint shed is sent again and was asked for once (`countAsked`)
    page.on('response', (response) => {
      if (response.status() === 503 && response.url().endsWith(ends)) {
        urls.splice(urls.indexOf(response.url()), 1)
      }
    })
    return { urls: () => urls }
  }

  /** Open the app page and wait until the figure of its first panel is drawn. */
  async function openApp(page: Page): Promise<Locator> {
    await page.goto('/demo/app.html')
    const app = page.locator('sbmlsim-app')
    await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
    return app
  }

  /**
   * Give the HCTZ app a second variant, which the service does not know.
   *
   * The wire is what is under test, so the declaration names two variants and
   * the service, which knows the one, answers what is read in the other as it
   * answers the first: the app, a declaration and the study data in `impaired`
   * are the ones without a variant, so the shell and the panels read them in
   * the variant as they read a variant which differs.
   */
  async function twoVariants(page: Page): Promise<{ asked: () => string[] }> {
    const asked: string[] = []
    await page.route(
      (url) => url.pathname === '/api/models/hctz/app',
      async (route) => {
        const url = new URL(route.request().url())
        asked.push(`app ${url.searchParams.get('variant') ?? ''}`)
        const response = await route.fetch({ url: route.request().url().replace(/\?.*$/, '') })
        const body = (await response.json()) as Record<string, unknown>
        body.variants = [
          { id: 'default', label: 'Default' },
          { id: 'impaired', label: 'Impaired' },
        ]
        // the app names the variant it answers, the one it was asked for
        body.variant = url.searchParams.get('variant') ?? 'default'
        await route.fulfill({ response, json: body })
      },
    )
    await page.route(
      (url) =>
        url.pathname.startsWith('/api/models/hctz/panels/') && url.searchParams.has('variant'),
      async (route) => {
        const url = new URL(route.request().url())
        asked.push(
          `${url.pathname.split('/').at(-1) ?? ''} ${url.searchParams.get('variant') ?? ''}`,
        )
        await route.continue({ url: route.request().url().replace(/\?.*$/, '') })
      },
    )
    return { asked: () => asked }
  }

  test('draws the navigation, the panels of a page and the footer from the declaration', async ({
    page,
  }) => {
    // the engine the service integrated with, as its runs name it: the line
    // under the panels names that engine, whichever one the service runs on
    const engines = new Set<string>()
    page.on('response', async (response) => {
      if (response.request().method() === 'POST' && response.url().endsWith('/simulate')) {
        const body = (await response.json().catch(() => null)) as {
          provenance?: { engine?: string }
        } | null
        if (typeof body?.provenance?.engine === 'string') {
          engines.add(body.provenance.engine)
        }
      }
    })
    const app = await openApp(page)
    await expect(app.locator('h1')).toHaveText('Hydrochlorothiazide')
    // the four pages of the demo: the renal function, the dose, a patient and
    // the dosing protocol, which `examples.panels.hctz` of sbmlsim 0.31 adds
    await expect(app.locator('.nav .tab')).toHaveText([
      'Renal impairment',
      'Dose',
      'Patient',
      'Dosing protocol',
      'Information',
    ])
    await expect(app.locator('.nav .tab[aria-current=page]')).toHaveText('Renal impairment')
    await expect(app.locator('sbmlsim-panel')).toHaveCount(2)
    // the declaration of the HCTZ app has one variant, so there is no switcher
    await expect(app.locator('.variant')).toHaveCount(0)
    await expect(app.locator('.footer')).toContainText('Beermann et al. (1976)')
    await expect(app.locator('.footer')).toContainText('CC BY-SA 4.0')
    await expect(app.locator('.footer a')).toHaveAttribute(
      'href',
      'https://doi.org/10.5281/zenodo.0000000',
    )
    await expect.poll(() => [...engines]).toHaveLength(1)
    const [engine] = [...engines]
    // the footer names no versions, which the information view names (#38)
    await expect(app.locator('.footer .simulated')).toHaveCount(0)
    await app.locator('.information-tab').click()
    // the parts of the line draw their separators, which are no text of the line
    await expect(app.locator('.information .simulated .separated-part')).toHaveText([
      /^Simulated with sbmlsim /,
      engine ?? '',
      /^model [0-9a-f]{8}$/,
    ])
  })

  for (const width of [1440, 390]) {
    test(`lists the information under the head without repeating it, at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      const app = await openApp(page)
      await app.locator('.information-tab').click()
      const information = app.locator('.information')
      await expect(information.locator('.simulated')).toBeVisible()
      // the head names the title and the subtitle, the card starts with the citation (#45)
      await expect(information.locator('h1, h2, h3, h4, h5, h6')).toHaveCount(0)
      await expect(information).not.toContainText('Hydrochlorothiazide')
      await expect(information.locator('> :first-child')).toHaveClass(/citation/)
      // the last run belongs to the settings and the panels, not here (#42)
      await expect(information).not.toContainText('Last run')
      // every label of a fact is a column left of its values, on the line of the first (#44)
      const facts = await information.locator('.information-fact').evaluateAll((all) =>
        all.map((fact) => {
          const label = fact.querySelector('dt')?.getBoundingClientRect()
          const values = [...fact.querySelectorAll('dd')].map((one) => one.getBoundingClientRect())
          return {
            label: fact.querySelector('dt')?.textContent.trim(),
            gap: (values[0]?.left ?? 0) - (label?.right ?? 0),
            line: Math.abs((values[0]?.top ?? 0) - (label?.top ?? 0)),
            lefts: new Set(values.map((one) => Math.round(one.left))).size,
          }
        }),
      )
      expect(facts.map((one) => one.label)).toEqual(['DOI', 'License'])
      for (const fact of facts) {
        expect(fact.gap).toBeGreaterThanOrEqual(15)
        expect(fact.line).toBeLessThan(1)
        expect(fact.lefts).toBe(1)
      }
      // the versions are a note in the body font, the size of the notices of the page (#43)
      const fonts = await information.evaluate((root) => {
        const of = (selector: string): CSSStyleDeclaration | null => {
          const found = root.querySelector(selector)
          return found === null ? null : getComputedStyle(found)
        }
        return {
          simulated: of('.simulated')?.fontFamily,
          body: of('.citation')?.fontFamily,
          size: of('.simulated')?.fontSize,
          host: of('.information-host')?.fontSize,
        }
      })
      expect(fonts.simulated).toBe(fonts.body)
      expect(fonts.size).toBe(fonts.host)
    })
  }

  test('keeps its tabs on one line on a phone, which scrolls to the tab of the page shown', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const app = await openApp(page)
    const nav = app.locator('.nav')
    const tabs = app.locator('.nav .tab')
    // one line of tabs, each label on one line of its own
    const boxes = await tabs.evaluateAll((all) =>
      all.map((one) => {
        const box = one.getBoundingClientRect()
        return { top: box.top, height: box.height }
      }),
    )
    expect(new Set(boxes.map((one) => one.top)).size).toBe(1)
    expect(new Set(boxes.map((one) => one.height)).size).toBe(1)
    // the row goes on beyond its end, which fades, and the page does not scroll sideways
    await expect(nav).toHaveClass(/more-end/)
    await expect(nav).not.toHaveClass(/more-start/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    /**
     * Whether the tab of the information lies inside the row, the last one at its end: a row
     * scrolls by whole pixels, so its end may leave a fraction of one of its last tab.
     */
    const shown = (): Promise<boolean> =>
      nav.evaluate((row) => {
        const box = row.getBoundingClientRect()
        const one = row.querySelector('.information-tab')?.getBoundingClientRect()
        return one !== undefined && one.left >= box.left && one.right < box.right + 1
      })
    expect(await shown()).toBe(false)
    // a click of the program and not of playwright, which would scroll the tab into view itself
    await app.locator('.information-tab').evaluate((one: HTMLElement) => {
      one.click()
    })
    await expect.poll(shown).toBe(true)
    // the row is at its end, which fades no more, and its start fades
    await expect(nav).toHaveClass(/more-start/)
    await expect(nav).not.toHaveClass(/more-end/)
    // the current tab stands on the line of the bar, as on a wide screen
    const line = await app.evaluate((element) => {
      const root = element.shadowRoot
      const tab = root?.querySelector('.tab[aria-current=page]')?.getBoundingClientRect()
      const bar = root?.querySelector('.bar')?.getBoundingClientRect()
      return { tab: tab?.bottom, bar: bar?.bottom }
    })
    expect(line.tab).toBe(line.bar)
  })

  test('switches the page without reading the app again', async ({ page }) => {
    const apps = countRequests(page, '/api/models/hctz/app')
    const renal = countRequests(page, '/panels/renal_plasma')
    const app = await openApp(page)
    await app.locator('.tab', { hasText: 'Dose' }).click()
    await expect(app.locator('sbmlsim-panel')).toHaveCount(2)
    await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
    await expect(app.locator('sbmlsim-panel .title')).toHaveText([
      'Plasma concentration over the dose',
      'Urinary excretion over the dose',
    ])
    await expect(app.locator('.nav .tab[aria-current=page]')).toHaveText('Dose')
    expect(apps.urls()).toHaveLength(1)
    // the declaration of a panel is read by the panel alone: the app says
    // which knobs its pages share
    expect(renal.urls()).toHaveLength(1)
    // the page is the attribute, so it can be linked to
    await expect(app).toHaveAttribute('page', 'dose')
    // and back: the panels are created again and read their declarations again
    await app.locator('.tab', { hasText: 'Renal impairment' }).click()
    await expect(app.locator('sbmlsim-panel')).toHaveCount(2)
    await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
    expect(apps.urls()).toHaveLength(1)
  })

  test('opens on the page its address names and keeps the page a reader switches to there', async ({
    page,
  }) => {
    await page.goto('/demo/app.html?page=dose')
    const app = page.locator('sbmlsim-app')
    await expect(app.locator('.nav .tab[aria-current=page]')).toHaveText('Dose')
    await expect(app.locator('sbmlsim-panel .title')).toHaveText([
      'Plasma concentration over the dose',
      'Urinary excretion over the dose',
    ])
    await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
    const entries = await page.evaluate(() => history.length)
    await app.locator('.tab', { hasText: 'Patient' }).click()
    await expect(app.locator('.nav .tab[aria-current=page]')).toHaveText('Patient')
    await expect(page).toHaveURL(/\/demo\/app\.html\?page=patient$/)
    // in place: the back button of the reader leaves the app and does not step through its pages
    expect(await page.evaluate(() => history.length)).toBe(entries)
    // a reload opens the page the reader left the app on
    await page.reload()
    await expect(app.locator('.nav .tab[aria-current=page]')).toHaveText('Patient')
    // an unknown id opens the first page, as an unknown attribute does
    await page.goto('/demo/app.html?page=nowhere')
    await expect(app.locator('.nav .tab[aria-current=page]')).toHaveText('Renal impairment')
    await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
  })

  test('opens one app on two pages in two iframes of one page, each on its own', async ({
    page,
  }) => {
    // a deck which embeds the app on its first slide and on the slide of one of its pages
    await page.route('**/demo/frames.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body:
          '<!doctype html><html><body>' +
          '<iframe id="first" src="app.html" width="1280" height="900"></iframe>' +
          '<iframe id="dose" src="app.html?page=dose" width="1280" height="900"></iframe>' +
          '</body></html>',
      }),
    )
    await page.goto('/demo/frames.html')
    const first = page.frameLocator('#first').locator('sbmlsim-app')
    const dose = page.frameLocator('#dose').locator('sbmlsim-app')
    await expect(first.locator('.nav .tab[aria-current=page]')).toHaveText('Renal impairment')
    await expect(dose.locator('.nav .tab[aria-current=page]')).toHaveText('Dose')
    // a switch in one frame rewrites the address of that frame alone
    await first.locator('.tab', { hasText: 'Dosing protocol' }).click()
    await expect(first.locator('.nav .tab[aria-current=page]')).toHaveText('Dosing protocol')
    const addresses = await page.evaluate(() =>
      [...document.querySelectorAll('iframe')].map(
        (frame) => frame.contentWindow?.location.search ?? '',
      ),
    )
    expect(addresses).toEqual(['?page=dosing', '?page=dose'])
    await expect(page).toHaveURL(/\/demo\/frames\.html$/)
    await expect(dose.locator('.nav .tab[aria-current=page]')).toHaveText('Dose')
  })

  test('draws one control of a knob the panels of a page share, which moves both plots', async ({
    page,
  }) => {
    const simulations = countSimulations(page)
    const app = await openApp(page)
    const panels = app.locator('sbmlsim-panel')
    await expect(panels.nth(1).locator('svg path').first()).toBeVisible()
    // the renal function and the dose are declared by both panels of the page,
    // so the page has one control of each and the panels have none
    await expect(app.locator('.knobs label')).toHaveText(['renal function', 'dose'])
    await expect(panels.locator('select, input[type=range]')).toHaveCount(0)
    await expect.poll(simulations.count).toBe(2)
    const before = [await curves(panels.nth(0)), await curves(panels.nth(1))]
    await app.locator('.knobs select').first().selectOption({ label: 'impaired' })
    await expect.poll(() => curves(panels.nth(0))).not.toBe(before[0])
    await expect.poll(() => curves(panels.nth(1))).not.toBe(before[1])
    for (const one of await panels.all()) {
      await expect(one).toHaveAttribute('values', '{"egfr":0.4,"dose":25}')
    }
    // the grid of either panel covers the renal function, so the move is read
    // out of it, and the pause is longer than the debounce of a release
    await page.waitForTimeout(500)
    expect(simulations.count()).toBe(2)
  })

  test('draws a shared knob with the control a panel draws', async ({ page }) => {
    /** The geometry and the type of the control of the renal function and its label. */
    const look = (root: Locator): Promise<Record<string, string | number>> =>
      root.locator('#knob-egfr').evaluate((select) => {
        const label = select.closest('.knob')?.querySelector('label')
        if (label === null || label === undefined) {
          throw new Error('the control has no label')
        }
        const of = (one: Element): CSSStyleDeclaration => getComputedStyle(one)
        return {
          height: select.getBoundingClientRect().height,
          font: `${of(select).fontSize} ${of(select).fontFamily}`,
          border: `${of(select).borderTopWidth} ${of(select).borderTopColor}`,
          label: label.textContent.trim(),
          labelHeight: label.getBoundingClientRect().height,
          labelFont: `${of(label).fontSize} ${of(label).color}`,
          gap: select.getBoundingClientRect().top - label.getBoundingClientRect().bottom,
        }
      })
    await page.goto('/demo/docs.html')
    const alone = page.locator('sbmlsim-panel')
    await expect(alone.locator('svg path').first()).toBeVisible()
    const drawn = await look(alone)
    const app = await openApp(page)
    expect(await look(app.locator('.knobs'))).toEqual(drawn)
  })

  test('puts the label of a slider and of a select beside it at one height', async ({ page }) => {
    /** The top of the label and of the control of every knob of a row of controls. */
    const tops = (root: Locator): Promise<number[][]> =>
      root
        .locator('.knob')
        .evaluateAll((all) =>
          all.map((knob) => [
            knob.querySelector('.knob-label')?.getBoundingClientRect().top ?? Number.NaN,
            knob.querySelector('select, .knob-row')?.getBoundingClientRect().top ?? Number.NaN,
            knob.querySelector('select, .knob-row')?.getBoundingClientRect().bottom ?? Number.NaN,
          ]),
        )
    // the dose page shares a slider of the dose and a select of the renal function
    const app = await openApp(page)
    await app.locator('.tab', { hasText: 'Dose' }).click()
    await expect(app.locator('.knobs input[type=range]')).toHaveCount(1)
    const shared = await tops(app.locator('.knobs'))
    expect(shared).toHaveLength(2)
    expect(shared[1]).toEqual(shared[0])
    // and the dose panel alone draws both in its stacked controls
    await page.goto('/demo/plain.html')
    await page.evaluate(() => {
      document.querySelector('sbmlsim-panel')?.remove()
      const one = document.createElement('sbmlsim-panel')
      for (const [name, value] of Object.entries({
        endpoint: '',
        model: 'hctz',
        panel: 'dose_plasma',
        layout: 'stacked',
        auto: '',
      })) {
        one.setAttribute(name, value)
      }
      document.body.append(one)
    })
    const alone = page.locator('sbmlsim-panel')
    await expect(alone.locator('svg path').first()).toBeVisible()
    const stacked = await tops(alone)
    expect(stacked).toHaveLength(2)
    expect(stacked[1]).toEqual(stacked[0])
  })

  for (const width of [390, 768, 1280]) {
    test(`puts the select of the examples as wide as the control under it and the options of a panel level with its selects at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      /** The vertical centre of the Reset, or the options, and the boxes of the selects of a row. */
      const row = (
        root: Locator,
        reset: string,
      ): Promise<{
        reset: number
        resetLeft: number
        selects: { left: number; right: number; centre: number }[]
      }> =>
        root.evaluate((element, selector) => {
          const scope = element.shadowRoot ?? element
          const centre = (box: DOMRect): number => (box.top + box.bottom) / 2
          const button = scope.querySelector(selector)
          return {
            reset: button === null ? Number.NaN : centre(button.getBoundingClientRect()),
            resetLeft: button?.getBoundingClientRect().left ?? Number.NaN,
            selects: [...scope.querySelectorAll('select')].map((one) => {
              const box = one.getBoundingClientRect()
              return { left: box.left, right: box.right, centre: centre(box) }
            }),
          }
        }, reset)
      // the patient page: the examples, the clearance with its stops and its
      // slider, and the dose
      await page.goto('/demo/app.html')
      await page.evaluate(() => {
        const one = document.querySelector('sbmlsim-app')
        one?.setAttribute('page', 'patient')
      })
      const app = page.locator('sbmlsim-app')
      await expect(app.locator('#scenario')).toBeVisible()
      await expect(app.locator('sbmlsim-panel').nth(1).locator('svg path').first()).toBeVisible()
      const shell = await row(app, '.knobs')
      const [example, stops] = shell.selects
      // the select of the examples is as wide as the control under it
      expect(Math.abs((example?.right ?? 0) - (stops?.right ?? 1))).toBeLessThan(0.5)
      expect(Math.abs((example?.left ?? 0) - (stops?.left ?? 1))).toBeLessThan(0.5)
      // a panel alone draws its options level with its selects as well
      await page.goto('/demo/plain.html')
      await page.evaluate(() => {
        document.querySelector('sbmlsim-panel')?.remove()
        const one = document.createElement('sbmlsim-panel')
        for (const [name, value] of Object.entries({
          endpoint: '',
          model: 'hctz',
          panel: 'patient_plasma',
          layout: 'stacked',
          auto: '',
        })) {
          one.setAttribute(name, value)
        }
        document.body.append(one)
      })
      const alone = page.locator('sbmlsim-panel')
      await expect(alone.locator('svg path').first()).toBeVisible()
      const own = await row(alone, '.options .control-line')
      const ownDose = own.selects.at(-1)
      const sameRow = Math.abs(own.reset - (ownDose?.centre ?? Number.NaN)) < 0.5
      // beside the selects, or on a line of its own where the row wraps, never at a slider
      if (width >= 768) {
        expect(sameRow).toBe(true)
      } else if (!sameRow) {
        // on a line of its own it carries no label line: it is one gap of the
        // row below the controls above it
        const gap = await alone.evaluate((element) => {
          const root = element.shadowRoot
          const options = root?.querySelector('.options .control-line')?.getBoundingClientRect()
          const bottoms = [...(root?.querySelectorAll('.controls > .knob .knob-body') ?? [])].map(
            (one) => one.getBoundingClientRect().bottom,
          )
          // the gap between two lines of a row of controls
          const rowGap = Number.parseFloat(
            getComputedStyle(root?.querySelector('.controls') ?? element).getPropertyValue(
              '--_line-gap',
            ),
          )
          return { gap: (options?.top ?? 0) - Math.max(...bottoms), rowGap }
        })
        expect(Math.abs(gap.gap - gap.rowGap)).toBeLessThan(0.5)
      } else {
        // beside the selects on their line: after the last of them and not over it
        expect(own.resetLeft).toBeGreaterThanOrEqual((ownDose?.right ?? Number.NaN) - 0.5)
      }
    })
  }

  for (const width of [390, 470, 640, 768, 1280]) {
    test(`puts the options of a panel on the line of its selects and keeps the shared selects of a column alike, for one to four knobs, at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      /**
       * The problems of a row of controls: an item without a label (the
       * options of a panel) whose line has knobs and which is not centred on
       * the first select of that line, or whose line has none and which does
       * not start at the top of its line.
       */
      const problems = (root: Locator, row: string, item: string): Promise<string[]> =>
        root.evaluate(
          (element, [rowSelector, itemSelector]) => {
            const scope = element.shadowRoot ?? element
            const container = scope.querySelector(rowSelector ?? '')
            const target = scope.querySelector(itemSelector ?? '')
            if (container === null || target === null) {
              return ['no row or no item']
            }
            const line = target.querySelector('.control-line')?.getBoundingClientRect()
            const box = target.getBoundingClientRect()
            const centre = (one: DOMRect): number => (one.top + one.bottom) / 2
            const knobs = [...container.querySelectorAll(':scope > .knob')].filter(
              (one) => Math.abs(one.getBoundingClientRect().top - box.top) < 0.5,
            )
            if (line === undefined) {
              return ['no line']
            }
            if (knobs.length === 0) {
              return Math.abs(line.top - box.top) < 0.5
                ? []
                : [`alone at ${String(line.top - box.top)}`]
            }
            const select = knobs[0]?.querySelector('select, .knob-row')?.getBoundingClientRect()
            const off = select === undefined ? Number.NaN : centre(line) - centre(select)
            return Math.abs(off) < 1 ? [] : [`${String(knobs.length)} knobs, off by ${String(off)}`]
          },
          [row, item],
        )
      const found: string[] = []
      // the knobs of the patient page and of its plasma panel, cut to one or
      // grown to four with choice knobs of their own
      const knobs = { count: 1 }
      await patientKnobs(page, knobs)
      for (let count = 1; count <= 4; count += 1) {
        knobs.count = count
        await page.goto('/demo/app.html')
        await page.evaluate(() =>
          document.querySelector('sbmlsim-app')?.setAttribute('page', 'patient'),
        )
        const app = page.locator('sbmlsim-app')
        await expect(app.locator('.knobs .knob:not(.scenario)')).toHaveCount(count)
        // the selects of a column are as wide as each other, the last one under the others too
        const columns = await app.evaluate((element) => {
          const widths = new Map<number, number[]>()
          for (const one of element.shadowRoot?.querySelectorAll('.knobs select') ?? []) {
            const box = one.getBoundingClientRect()
            widths.set(Math.round(box.left), [
              ...(widths.get(Math.round(box.left)) ?? []),
              box.width,
            ])
          }
          return [...widths.values()]
        })
        for (const widths of columns) {
          if (Math.max(...widths) - Math.min(...widths) > 0.5) {
            found.push(`shell ${String(count)}: selects of one column ${widths.join(', ')}`)
          }
        }
        await page.goto('/demo/plain.html')
        await page.evaluate(() => {
          document.querySelector('sbmlsim-panel')?.remove()
          const one = document.createElement('sbmlsim-panel')
          for (const [name, value] of Object.entries({
            endpoint: '',
            model: 'hctz',
            panel: 'patient_plasma',
            layout: 'stacked',
            auto: '',
          })) {
            one.setAttribute(name, value)
          }
          document.body.append(one)
        })
        const alone = page.locator('sbmlsim-panel')
        await expect(alone.locator('.knob')).toHaveCount(count)
        for (const one of await problems(alone, '.controls', '.options')) {
          found.push(`panel ${String(count)}: ${one}`)
        }
      }
      expect(found).toEqual([])
    })
  }

  /**
   * Give the patient page `knobs.count` shared knobs, read when the page asks:
   * its two, cut to one or grown with choice knobs of their own, in the app and
   * in the declaration of its plasma panel, which the service answers as it is.
   */
  async function patientKnobs(page: Page, knobs: { count: number }): Promise<void> {
    const extra = (index: number): Record<string, unknown> => ({
      id: `extra${String(index)}`,
      label: `extra knob ${String(index)}`,
      target: null,
      unit: null,
      kind: 'choice',
      min: null,
      max: null,
      steps: 2,
      choices: [
        { label: 'one', value: 1 },
        { label: 'two', value: 2 },
      ],
      default: 1,
    })
    const knobsOf = (given: Record<string, unknown>[]): Record<string, unknown>[] =>
      [...given, ...Array.from({ length: knobs.count }, (_, index) => extra(index))].slice(
        0,
        knobs.count,
      )
    await page.route(
      (url) => url.pathname === '/api/models/hctz/panels/patient_plasma',
      async (route) => {
        const response = await route.fetch()
        const body = (await response.json()) as Record<string, unknown>
        body.axes = knobsOf(body.axes as Record<string, unknown>[])
        await route.fulfill({ response, json: body })
      },
    )
    await page.route(
      (url) => url.pathname === '/api/models/hctz/app',
      async (route) => {
        const response = await route.fetch()
        const body = (await response.json()) as {
          shared: Record<string, { knob: Record<string, unknown>; panels: unknown[] }[]>
        }
        const shared = body.shared.patient ?? []
        const panels = shared[0]?.panels ?? []
        body.shared.patient = knobsOf(shared.map((one) => one.knob)).map((knob) => ({
          knob,
          panels,
        }))
        await route.fulfill({ response, json: body })
      },
    )
  }

  /** The card of the shared controls as it is laid out: its grid, its knobs and the examples. */
  interface Card {
    inner: number
    gap: number
    tracks: number[]
    knobs: { top: number; left: number; width: number; centre: number }[]
    scenario: { left: number; width: number; centre: number } | null
  }

  /** Read the card of the shared controls of an app. */
  function card(app: Locator): Promise<Card> {
    return app.evaluate((element) => {
      const root = element.shadowRoot
      const grid = root?.querySelector('.knobs-grid')
      if (grid === null || grid === undefined) {
        throw new Error('no card')
      }
      const style = getComputedStyle(grid)
      const centre = (box: DOMRect): number => (box.top + box.bottom) / 2
      const select = (one: Element): DOMRect =>
        (one.querySelector('select, .knob-row') ?? one).getBoundingClientRect()
      const scenario = grid.querySelector(':scope > .scenario')
      return {
        inner: grid.clientWidth,
        gap: Number.parseFloat(style.columnGap),
        tracks: style.gridTemplateColumns.split(' ').map(Number.parseFloat),
        knobs: [...grid.querySelectorAll(':scope > .knob:not(.scenario)')].map((one) => {
          const box = one.getBoundingClientRect()
          return {
            top: box.top,
            left: box.left,
            width: select(one).width,
            centre: centre(select(one)),
          }
        }),
        scenario:
          scenario === null
            ? null
            : {
                left: select(scenario).left,
                width: select(scenario).width,
                centre: centre(select(scenario)),
              },
      }
    })
  }

  /**
   * The problems of a card against the rule of its columns: balanced rows of
   * knobs at their natural width, the examples on a line above.
   */
  function cardProblems(layout: Card): string[] {
    const problems: string[] = []
    const count = layout.knobs.length
    const fit = Math.max(1, Math.floor((layout.inner + layout.gap) / (200 + layout.gap)))
    // the lines of the knobs, by their top
    const lines: number[] = []
    let top = Number.NaN
    for (const one of layout.knobs) {
      if (!(Math.abs(one.top - top) < 0.5)) {
        lines.push(0)
        top = one.top
      }
      lines[lines.length - 1] = (lines.at(-1) ?? 0) + 1
    }
    // as few lines as the columns which fit allow, and as even as they can be
    const fewest = Math.ceil(count / Math.min(fit, count))
    if (lines.length !== fewest) {
      problems.push(`${String(lines.length)} lines of ${lines.join(' + ')}, not ${String(fewest)}`)
    }
    if (Math.max(...lines) - Math.min(...lines) > 1) {
      problems.push(`uneven lines ${lines.join(' + ')}`)
    }
    // every column of the knobs as wide as the card gives it up to 20rem: the
    // columns of the longest line share the card
    const widths = [
      ...layout.knobs.map((one) => one.width),
      ...(layout.scenario ? [layout.scenario.width] : []),
    ]
    const columns = Math.max(...lines)
    const natural = Math.min(320, (layout.inner - (columns - 1) * layout.gap) / columns)
    for (const width of widths) {
      if (Math.abs(width - natural) > 0.5) {
        problems.push(`a select of ${String(width)} px, not ${String(natural)}`)
      }
    }
    return problems
  }

  for (const width of [390, 640, 768, 1024, 1280]) {
    test(`balances the rows of the shared knobs at their natural width, whatever the root font of the page, at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      const found: string[] = []
      // the patient page with its two knobs and grown to 3 to 7, with examples,
      // and the dose page, two knobs and no examples
      const pages = [
        ...[2, 3, 4, 5, 6, 7].map((count) => ({ id: 'patient', count })),
        { id: 'dose', count: 2 },
      ]
      const knobs = { count: 2 }
      await patientKnobs(page, knobs)
      // the root font of a page, which a documentation theme sets to 125 %: the
      // card is laid out alike at every one of them
      const cards = new Map<string, Card[]>()
      for (const root of ['100%', '125%', '75%']) {
        const laid: Card[] = []
        for (const one of pages) {
          knobs.count = one.count
          await page.goto('/demo/app.html')
          await page.evaluate(
            ({ id, size }) => {
              document.documentElement.style.fontSize = size
              document.querySelector('sbmlsim-app')?.setAttribute('page', id)
            },
            { id: one.id, size: root },
          )
          expect(
            await page.evaluate(() => getComputedStyle(document.documentElement).fontSize),
          ).toBe(`${String((16 * Number.parseFloat(root)) / 100)}px`)
          const app = page.locator('sbmlsim-app')
          await expect(app.locator('.knobs .knob:not(.scenario)')).toHaveCount(one.count)
          const layout = await card(app)
          laid.push(layout)
          for (const problem of cardProblems(layout)) {
            found.push(`${root} ${one.id} ${String(one.count)}: ${problem}`)
          }
        }
        cards.set(root, laid)
      }
      expect(found).toEqual([])
      // the same rows, columns and selects at every root font
      expect(cards.get('125%')).toEqual(cards.get('100%'))
      expect(cards.get('75%')).toEqual(cards.get('100%'))
    })
  }

  for (const width of [390, 1024, 1280]) {
    test(`fits a card to its panel and a shared control to the page at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      const app = await openApp(page)
      await expect(app.locator('sbmlsim-panel').nth(1).locator('svg path').first()).toBeVisible()
      const sizes = await app.evaluate((element) => {
        const root = element.shadowRoot
        // the room of a card beyond what its panel draws: between the head and
        // the body, between the body and the foot, and under the foot, each read
        // off the text and not off the boxes, which a row of the grid stretches
        const cells = [...(root?.querySelectorAll('.cell') ?? [])].map((cell) => {
          const inner = cell.querySelector('sbmlsim-panel')?.shadowRoot
          const box = (selector: string): DOMRect | undefined =>
            inner?.querySelector(selector)?.getBoundingClientRect()
          const head = box('.head > :last-child')?.bottom ?? 0
          const body = box('.body')
          const foot = box('.foot > :first-child')?.top ?? 0
          const end = box('.foot > :last-child')?.bottom ?? 0
          const style = getComputedStyle(cell)
          const inside =
            cell.getBoundingClientRect().bottom -
            Number.parseFloat(style.paddingBottom) -
            Number.parseFloat(style.borderBottomWidth)
          return (body?.top ?? 0) - head - 8 + (foot - (body?.bottom ?? 0) - 8) + (inside - end)
        })
        const grid = root?.querySelector('.knobs-grid')
        const knob = root?.querySelector('.knobs .knob')?.getBoundingClientRect().width ?? 0
        const track = grid
          ? Number.parseFloat(getComputedStyle(grid).gridTemplateColumns.split(' ')[0] ?? '')
          : Number.NaN
        return { cells, knob, inner: grid?.clientWidth ?? 0, track }
      })
      // a card holds its panel and no empty room under it
      for (const left of sizes.cells) {
        expect(left).toBeCloseTo(0, 0)
      }
      // a control fills its column, which is at most 20rem: a phone, and no
      // wider on a wide page
      expect(sizes.knob).toBeCloseTo(sizes.track, 0)
      expect(sizes.knob).toBeLessThanOrEqual(Math.min(320, sizes.inner) + 0.5)
    })
  }

  /** The plot box of every panel of the app and the room between the parts of each. */
  function rows(app: Locator): Promise<
    {
      top: number
      bottom: number
      lines: number
      room: number
      error: boolean
    }[]
  > {
    return app.locator('sbmlsim-panel').evaluateAll((all) =>
      all.map((panel) => {
        const inner = panel.shadowRoot
        const box = (selector: string): DOMRect | undefined =>
          inner?.querySelector(selector)?.getBoundingClientRect()
        const plot = box('g.axis.y .axis-line')
        // the text of the head and not its box, which a row of the grid stretches
        const text = box('.head > :last-child')
        const head = box('.head > :first-child')
        const body = box('.body')
        return {
          top: plot?.top ?? 0,
          bottom: plot?.bottom ?? 0,
          lines: (text?.bottom ?? 0) - (head?.top ?? 0),
          // the room between the head and the body beyond the gap of the panel
          room: (body?.top ?? 0) - (text?.bottom ?? 0) - 8,
          error: inner?.querySelector('.error') !== null,
        }
      }),
    )
  }

  /** Give the subtitle of the urine panel more lines than the one of the plasma panel. */
  async function longerUrineSubtitle(page: Page): Promise<void> {
    // as the apixaban panels have between 1060 and 1180 px; the service is untouched
    await page.route('**/api/models/hctz/panels/renal_urine', async (route) => {
      const response = await route.fetch()
      const body = (await response.json()) as { panel: Record<string, string> }
      body.panel.subtitle = `${body.panel.subtitle ?? ''}, ${'and more words of it '.repeat(6)}`
      await route.fulfill({ response, json: body })
    })
  }

  for (const width of [390, 1280]) {
    test(`lines up the plots of a row whose titles take other lines at ${String(width)} px`, async ({
      page,
    }) => {
      await longerUrineSubtitle(page)
      await page.setViewportSize({ width, height: 900 })
      const app = await openApp(page)
      await expect(app.locator('sbmlsim-panel').nth(1).locator('svg path').first()).toBeVisible()
      const [plasma, urine] = await rows(app)
      if (plasma === undefined || urine === undefined) {
        throw new Error('the page has two panels')
      }
      // the heads differ by lines either way
      expect(urine.lines - plasma.lines).toBeGreaterThan(15)
      if (width === 1280) {
        expect(Math.abs(urine.top - plasma.top)).toBeLessThan(0.5)
        expect(Math.abs(urine.bottom - plasma.bottom)).toBeLessThan(0.5)
        // the plasma panel takes the lines it lacks as room above its body
        expect(plasma.room).toBeCloseTo(urine.lines - plasma.lines, 0)
        expect(urine.room).toBeCloseTo(0, 0)
      } else {
        // one column: every card is as tall as its own panel and has no room to place
        expect(plasma.room).toBeCloseTo(0, 0)
        expect(urine.room).toBeCloseTo(0, 0)
      }
    })
  }

  test('lines up the plots of a row when one has an error line under it', async ({ page }) => {
    await longerUrineSubtitle(page)
    // the second run of the plasma panel fails, and every one after it
    let runs = 0
    await page.route('**/panels/renal_plasma/simulate', async (route) => {
      runs += 1
      await (runs > 1 ? route.abort() : route.continue())
    })
    await page.setViewportSize({ width: 1280, height: 900 })
    const app = await openApp(page)
    const panels = app.locator('sbmlsim-panel')
    await expect(panels.nth(1).locator('svg path').first()).toBeVisible()
    const dose = app.locator('.knobs select').nth(1)
    // a dose the plasma panel cannot run, and back to the one it drew: it draws
    // that figure again with the line of its failure under it
    await dose.selectOption({ label: '50 mg' })
    await expect(panels.nth(0).locator('.error')).toContainText('cannot be drawn')
    await expect(panels.nth(0).locator('svg path')).toHaveCount(0)
    await dose.selectOption({ label: '25 mg' })
    await expect(panels.nth(0).locator('svg path').first()).toBeVisible()
    await expect(panels.nth(0).locator('.error')).toBeVisible()
    const [plasma, urine] = await rows(app)
    if (plasma === undefined || urine === undefined) {
      throw new Error('the page has two panels')
    }
    expect(plasma.error).toBe(true)
    expect(urine.error).toBe(false)
    expect(Math.abs(urine.top - plasma.top)).toBeLessThan(0.5)
    expect(Math.abs(urine.bottom - plasma.bottom)).toBeLessThan(0.5)
  })

  test('lines up the plot of a panel without a head with the plots beside it', async ({ page }) => {
    // a panel whose declaration names neither a title nor a subtitle draws no
    // head, and its body and its foot keep their rows of the grid
    await page.route('**/api/models/hctz/panels/renal_urine', async (route) => {
      const response = await route.fetch()
      const body = (await response.json()) as { panel: Record<string, string> }
      body.panel.title = ''
      body.panel.subtitle = ''
      await route.fulfill({ response, json: body })
    })
    await page.setViewportSize({ width: 1280, height: 900 })
    const app = await openApp(page)
    const panels = app.locator('sbmlsim-panel')
    await expect(panels.nth(1).locator('svg path').first()).toBeVisible()
    await expect(panels.nth(1).locator('.head')).toHaveCount(0)
    const [plasma, urine] = await rows(app)
    if (plasma === undefined || urine === undefined) {
      throw new Error('the page has two panels')
    }
    expect(Math.abs(urine.top - plasma.top)).toBeLessThan(0.5)
    const order = await panels.nth(1).evaluate((element) => {
      const inner = element.shadowRoot
      const body = inner?.querySelector('.body')?.getBoundingClientRect()
      const foot = inner?.querySelector('.foot')?.getBoundingClientRect()
      return (foot?.top ?? 0) - (body?.bottom ?? 0)
    })
    expect(order).toBeCloseTo(8, 0)
  })

  /**
   * Heads which wrap to several lines and differ between the two panels of a
   * row, so the head row of a card is as tall as the tallest of them.
   */
  const LONG_HEADS: Record<string, { title: string; subtitle: string }> = {
    renal_plasma: {
      title: 'Plasma concentration of the drug over the renal function of the patient',
      subtitle:
        'How the concentration in the plasma follows the renal function after a single oral dose, from a normal function down to an impaired one, as the studies of the model measured it.',
    },
    renal_urine: {
      title: 'Urinary excretion over the renal function',
      subtitle:
        'How much of the dose reaches the urine, and how much later, as the function of the kidneys falls from normal to impaired, for every dose of the studies, after a single oral dose of the drug and over the two days after it.',
    },
  }

  for (const [width, long] of [
    [390, false],
    [1280, false],
    [390, true],
    [1280, true],
  ] as const) {
    const heads = long ? ', with heads of several lines' : ''
    test(`moves nothing while the panels load at ${String(width)} px${heads}`, async ({ page }) => {
      if (long) {
        // the app and the declarations name the same heads, as the service
        // derives both from the panels
        await page.route('**/api/models/hctz/app', async (route) => {
          const response = await route.fetch()
          const body = (await response.json()) as {
            heads: Record<string, { id: string; title: string; subtitle: string }[]>
          }
          for (const one of Object.values(body.heads).flat()) {
            Object.assign(one, LONG_HEADS[one.id] ?? {})
          }
          await route.fulfill({ response, json: body })
        })
      }
      // the service answers before the first paint, so its answers are held
      // back as a remote one holds them: the declarations 400 ms, the runs 300 ms
      await page.route(/\/panels\/[^/]+$/, async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 400))
        if (!long) {
          await route.continue()
          return
        }
        const response = await route.fetch()
        const body = (await response.json()) as { panel: { id: string } }
        Object.assign(body.panel, LONG_HEADS[body.panel.id] ?? {})
        await route.fulfill({ response, json: body })
      })
      await page.route('**/simulate', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 300))
        await route.continue()
      })
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/demo/app.html')
      // where the second card and the footer are on every frame until both
      // figures are drawn, from the frame the grid is first laid out
      const tops = await page.evaluate(
        () =>
          new Promise<string[]>((done) => {
            const seen: string[] = []
            const tick = (): void => {
              const root = document.querySelector('sbmlsim-app')?.shadowRoot
              const cells = [...(root?.querySelectorAll('.cell') ?? [])]
              const footer = root?.querySelector('.footer')
              const drawn = [...(root?.querySelectorAll('sbmlsim-panel') ?? [])].filter(
                (one) => one.shadowRoot?.querySelector('svg') !== null,
              ).length
              if (cells.length === 2 && footer) {
                const key = `${String(cells[1]?.getBoundingClientRect().top)} ${String(footer.getBoundingClientRect().top)}`
                if (seen.at(-1) !== key) {
                  seen.push(key)
                }
              }
              if (drawn === 2) {
                done(seen)
                return
              }
              requestAnimationFrame(tick)
            }
            requestAnimationFrame(tick)
          }),
      )
      expect(tops).toHaveLength(1)
    })
  }

  test('adds the panel of a part of the drawing a reader presses, and marks the part', async ({
    page,
  }) => {
    // the app of the demo with the drawing of a model, in which one part opens the second panel
    // of its first page: the page shows the first panel before any click
    await page.route(
      (url) => url.pathname === '/api/models/hctz/app',
      async (route) => {
        const response = await route.fetch()
        const body = (await response.json()) as {
          pages: { panels: string[]; figure?: boolean; shown?: string[] }[]
          figure?: unknown
        }
        const [first, second] = body.pages[0]?.panels ?? []
        if (body.pages[0] === undefined || first === undefined || second === undefined) {
          throw new Error('the first page of the demo has fewer than two panels')
        }
        body.pages[0].figure = true
        body.pages[0].shown = [first]
        body.figure = {
          svg: '<svg viewBox="0 0 100 100"><g data-k="organ"><rect x="10" y="10" width="80" height="80" /></g></svg>',
          title: 'The body',
          credit: '',
          panels: { organ: [second] },
          knobs: {},
          values: {},
        }
        await route.fulfill({ response, json: body })
      },
    )
    await page.goto('/demo/app.html')
    const app = page.locator('sbmlsim-app')
    const organ = app.locator('sbmlsim-figure [data-k=organ]')
    await expect(app.locator('sbmlsim-panel')).toHaveCount(1)
    await expect(organ).toHaveAttribute('aria-pressed', 'false')
    await organ.locator('rect:not(.k-hit)').click()
    await expect(app.locator('sbmlsim-panel')).toHaveCount(2)
    await expect(organ).toHaveAttribute('aria-pressed', 'true')
    // a second press takes the panel away again
    await organ.locator('rect:not(.k-hit)').click()
    await expect(app.locator('sbmlsim-panel')).toHaveCount(1)
    await expect(organ).toHaveAttribute('aria-pressed', 'false')
  })

  test('keeps the focus on the Reset of the page it was pressed with', async ({ page }) => {
    const app = await openApp(page)
    await app.locator('.knobs select').first().selectOption({ label: 'impaired' })
    const reset = app.locator('.settings button.reset')
    await reset.focus()
    await page.keyboard.press('Enter')
    await expect(app.locator('.knobs select').first()).toHaveValue('1')
    // the focus is still on the button, which the press did not move
    expect(
      await app.evaluate((element) => element.shadowRoot?.activeElement?.className ?? null),
    ).toBe('reset')
  })

  test('keeps the room of the unread draws on a wide page and gives it up on a phone', async ({
    page,
  }) => {
    // no panel runs, so the draws control stays unread and drawn without its text
    let release: (() => void) | null = null
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/simulate', async (route) => {
      await held
      await route.continue()
    })
    // the cells of the card, from the shadow root of the app
    const cells = (app: Locator) =>
      app.evaluate((element) => {
        const box = (selector: string) => {
          const one = element.shadowRoot?.querySelector(selector)
          if (one === null || one === undefined) return null
          const { x, y, width } = one.getBoundingClientRect()
          return { x, y, width, display: getComputedStyle(one).display }
        }
        return {
          log: box('.setting'),
          unread: box('.setting.unread'),
          reset: box('.setting-reset'),
        }
      })
    for (const [width, wide] of [
      [1280, true],
      [390, false],
    ] as const) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/demo/app.html')
      const app = page.locator('sbmlsim-app')
      await expect(app.locator('.settings')).toBeVisible()
      const found = await cells(app)
      expect(found.log).not.toBeNull()
      expect(found.unread).not.toBeNull()
      expect(found.reset).not.toBeNull()
      if (wide) {
        // the placeholder keeps its room between the checkbox and the Reset, so the card does
        // not change its height when the first answer arrives
        expect(found.unread?.display).not.toBe('none')
        expect(found.unread?.width ?? 0).toBeGreaterThan(40)
        expect(found.reset?.x ?? 0).toBeGreaterThan(
          (found.unread?.x ?? 0) + (found.unread?.width ?? 0) - 1,
        )
      } else {
        // on a phone it takes no room: the Reset follows the checkbox on its line
        expect(found.unread?.display).toBe('none')
        expect(found.reset?.y).toBeCloseTo(found.log?.y ?? 0, -1)
        expect(found.reset?.x ?? 0).toBeLessThan((found.log?.x ?? 0) + (found.log?.width ?? 0) + 40)
      }
    }
    ;(release as unknown as () => void)()
  })

  /** A drawing of the size of the whole-body figure of a package, with a label of 11 px. */
  const WHOLE_BODY =
    '<svg width="1460" height="818" viewBox="0 0 1460 818">' +
    '<rect width="1460" height="818" fill="#fff" />' +
    '<g data-k="organ"><rect x="600" y="300" width="200" height="200" /></g>' +
    '<text x="20" y="40" font-size="11">a label of 11 px</text></svg>'

  /**
   * Give the app of the demo the pages of the HCTZ app of a release: the renal impairment and the
   * whole-body model, whose first page draws the figure of the model, a drawing of the size of
   * the whole-body figure of a package (1460 x 818 px) with one part which opens a panel.
   */
  async function hctzPages(
    page: Page,
    svg: string = WHOLE_BODY,
    more: Record<string, unknown> = {},
  ): Promise<void> {
    await page.route(
      (url) => url.pathname === '/api/models/hctz/app',
      async (route) => {
        const response = await route.fetch()
        const body = (await response.json()) as {
          pages: { title: string; panels: string[]; figure?: boolean; shown?: string[] }[]
          figure?: unknown
        }
        const [renal, dose] = body.pages
        const [opened] = dose?.panels ?? []
        if (renal === undefined || dose === undefined || opened === undefined) {
          throw new Error('the demo has fewer than two pages')
        }
        renal.title = 'Renal impairment'
        dose.title = 'Whole-body model'
        dose.figure = true
        dose.shown = []
        body.pages = [renal, dose]
        body.figure = {
          svg,
          title: 'Whole-body model',
          credit: '',
          panels: { organ: [opened] },
          knobs: {},
          values: {},
        }
        Object.assign(body, more)
        await route.fulfill({ response, json: body })
      },
    )
  }

  /** The citation of the HCTZ app of hctz-model 0.15.1, whose url broke inside its DOI (#62). */
  const RELEASE_CITATION =
    'Schwaiger, A. & König, M. (2026). Physiologically based pharmacokinetic/pharmacodynamic ' +
    '(PBPK/PD) model of hydrochlorothiazide. Zenodo. https://doi.org/10.5281/zenodo.15427418'

  /**
   * Read where the lines of the view of the app which is shown break its texts: every break
   * between two characters of a tab title and of a url which are drawn on two lines, the two
   * characters around it and whether a space lies between them, the urls which are drawn, the
   * most lines one of them takes, and how far the page scrolls sideways.
   */
  function breaks(app: Locator): Promise<{
    titles: string[]
    urls: string[]
    shown: number
    lines: number
    overflow: number
  }> {
    return app.evaluate((element) => {
      const root = element.shadowRoot
      /**
       * The breaks of the lines of an element, each as the character before it, a space where
       * one lies between, and the character after it.
       */
      const broken = (within: Element): string[] => {
        const found: string[] = []
        let last: { char: string; top: number; before: string } | null = null
        let space = false
        const walker = document.createTreeWalker(within, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const text = node.textContent ?? ''
          for (let at = 0; at < text.length; at += 1) {
            const char = text[at] ?? ''
            if (/\s/.test(char)) {
              space = true
              continue
            }
            const range = document.createRange()
            range.setStart(node, at)
            range.setEnd(node, at + 1)
            const box = range.getClientRects()[0]
            if (box === undefined) {
              continue
            }
            const before: string = last === null ? '' : last.char
            if (last !== null && box.top > last.top + box.height / 2) {
              found.push(`${last.before}${last.char}${space ? ' ' : ''}|${char}`)
            }
            last = { char, top: box.top, before }
            space = false
          }
        }
        return found
      }
      const urls = [...(root?.querySelectorAll<HTMLElement>('.url') ?? [])].filter(
        (url) => url.getClientRects().length > 0,
      )
      const citations = [
        ...(root?.querySelectorAll('.citation, .facts a, .information-facts a') ?? []),
      ]
      return {
        // a title breaks nowhere, at a space neither (0.14.3) nor at the hyphen of `Whole-body` (#63)
        titles: [...(root?.querySelectorAll('.nav .tab') ?? [])].flatMap((tab) => broken(tab)),
        // a url breaks at a space before it, after a slash, or after a dot which is not between
        // two digits, and never inside a number of the DOI (#62)
        urls: citations
          .flatMap((one) => broken(one))
          .filter((one) => !one.includes(' |') && !/^.[/]\|/.test(one) && !/^\D\.\|/.test(one)),
        shown: urls.length,
        // the lines of the text of a url, which is one box of its line (`.url` is an atom of it)
        lines: Math.max(
          0,
          ...urls.map((url) => {
            const range = document.createRange()
            range.selectNodeContents(url)
            return new Set(
              [...range.getClientRects()]
                .filter((box) => box.width > 0)
                .map((box) => Math.round(box.top)),
            ).size
          }),
        ),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      }
    })
  }

  for (const scheme of ['light', 'dark'] as const) {
    for (const width of [320, 360, 390, 1440]) {
      test(`keeps the tab titles whole and breaks a url only at a slash or a dot, at ${String(width)} px in ${scheme}`, async ({
        page,
      }) => {
        await hctzPages(page, WHOLE_BODY, {
          citation: RELEASE_CITATION,
          doi: '10.5281/zenodo.15427418',
        })
        await page.emulateMedia({ colorScheme: scheme })
        await page.setViewportSize({ width, height: 900 })
        const app = await openApp(page)
        await expect(app.locator('.nav .tab')).toHaveText([
          'Renal impairment',
          'Whole-body model',
          'Information',
        ])
        for (const tab of ['Renal impairment', 'Whole-body model', 'Information']) {
          await app.locator('.nav .tab', { hasText: tab }).click()
          await expect(app.locator('.nav .tab[aria-current=page]')).toHaveText(tab)
          const found = await breaks(app)
          // no title breaks, at a space (0.14.3) or inside a word with a hyphen (#63)
          expect(found.titles, tab).toEqual([])
          // the citation and the DOI are drawn as urls, in the footer of a page and in the
          // information, and no line breaks one but after a slash or a dot (#62)
          expect(found.shown, tab).toBe(2)
          expect(found.urls, tab).toEqual([])
          // the page never scrolls sideways
          expect(found.overflow, tab).toBe(0)
          if (width === 320 && tab === 'Information') {
            // a phone of 320 px has no room for the url of the citation of the information even
            // on a line of its own, so the test sees it break, after a slash or a dot (the footer
            // draws it smaller, where it fits)
            expect(found.lines, tab).toBeGreaterThan(1)
          }
        }
      })
    }
  }

  /** The row of the tabs of an app: the lines of every title and whether the row scrolls. */
  async function titleLines(nav: Locator): Promise<{
    inside: boolean
    scrolls: boolean
    tops: number[]
    heights: number[]
    lines: number[]
  }> {
    return nav.evaluate((one) => {
      const box = one.getBoundingClientRect()
      const tabs = [...one.querySelectorAll('.tab')]
      return {
        inside: tabs.every((tab) => {
          const it = tab.getBoundingClientRect()
          return it.left >= box.left - 0.5 && it.right <= box.right + 0.5
        }),
        scrolls: one.scrollWidth > one.clientWidth + 1,
        tops: tabs.map((tab) => tab.getBoundingClientRect().top),
        heights: tabs.map((tab) => tab.getBoundingClientRect().height),
        // the lines of a title: the boxes of its text of distinct tops
        lines: tabs.map((tab) => {
          const range = document.createRange()
          range.selectNodeContents(tab)
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
        }),
      }
    })
  }

  test('shows every tab of an app of three pages at 600 px, each title on one line', async ({
    page,
  }) => {
    await hctzPages(page)
    await page.setViewportSize({ width: 600, height: 844 })
    const app = await openApp(page)
    const nav = app.locator('.nav')
    await expect(app.locator('.nav .tab')).toHaveText([
      'Renal impairment',
      'Whole-body model',
      'Information',
    ])
    // no tab beyond an edge of the row and none cut off by it, the last one included
    const row = await titleLines(nav)
    expect(row.inside).toBe(true)
    expect(row.scrolls).toBe(false)
    expect(row.lines).toEqual([1, 1, 1])
    // a row which fits has no buttons to step it, as in 0.7.5
    for (const one of await app.locator('.nav-step').all()) {
      await expect(one).toBeHidden()
    }
    await expect(nav).not.toHaveClass(/more-end/)
    await expect(nav).not.toHaveClass(/more-start/)
    // one row of tabs, each as tall as the others
    expect(new Set(row.tops).size).toBe(1)
    expect(new Set(row.heights).size).toBe(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(600)
  })

  for (const width of [390, 320, 300]) {
    test(`keeps every title of the tabs on one line at ${String(width)} px, where the row scrolls`, async ({
      page,
    }) => {
      await hctzPages(page)
      await page.setViewportSize({ width, height: 844 })
      const app = await openApp(page)
      const nav = app.locator('.nav')
      const row = await titleLines(nav)
      // a title never breaks onto a second line of its tab, at the hyphen of `Whole-body` least
      // of all (#63), which made a row of tabs of one and of two lines (0.14.3): the titles keep
      // one line and the row scrolls between its buttons, as in 0.7.7
      expect(row.lines).toEqual([1, 1, 1])
      expect(row.scrolls).toBe(true)
      await expect(app.locator('.tabs')).toHaveClass(/scrolls/)
      await expect(nav).not.toHaveClass(/wrap/)
      await expect(app.locator('.nav-step').first()).toBeVisible()
      await expect(app.locator('.nav-step').last()).toBeVisible()
      expect(new Set(row.tops).size).toBe(1)
      expect(new Set(row.heights).size).toBe(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    })
  }

  test('keeps the head and the tabs where they are on every page, the one of the figure included', async ({
    page,
  }) => {
    await hctzPages(page)
    await page.setViewportSize({ width: 1600, height: 1000 })
    const app = await openApp(page)
    /** The boxes of the shell, the title and the tabs, which a switch of the page must not move. */
    const boxes = (): Promise<number[][]> =>
      app.evaluate((element) => {
        const root = element.shadowRoot
        return ['.shell', '.title', '.bar', '.tab'].map((selector) => {
          const box = root?.querySelector(selector)?.getBoundingClientRect()
          return box === undefined ? [] : [box.left, box.top, box.width]
        })
      })
    const first = await boxes()
    // the reading width of the shell, 1216 px, centred in the window
    expect(first[0]?.[2]).toBe(1216)
    for (const tab of ['Whole-body model', 'Information', 'Renal impairment']) {
      await app.locator('.nav .tab', { hasText: tab }).click()
      await expect(app.locator('.nav .tab[aria-current=page]')).toHaveText(tab)
      expect(await boxes(), tab).toEqual(first)
    }
  })

  test('draws the figure at its own size in the dialog on a phone, which pans over it', async ({
    page,
  }) => {
    await hctzPages(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page)
    const app = page.locator('sbmlsim-app')
    await app.locator('.nav .tab', { hasText: 'Whole-body model' }).click()
    const figure = app.locator('sbmlsim-figure')
    await figure.locator('.zoom').click()
    const dialog = figure.locator('dialog')
    await expect(dialog).toBeVisible()
    /** The sizes of the stage, of the drawing and of the label of 11 px of it. */
    const sizes = (): Promise<{
      stage: number
      scroll: number
      drawing: number
      label: number
      close: boolean
    }> =>
      dialog.evaluate((one) => {
        const stage = one.querySelector<HTMLElement>('.stage')
        const close = one.querySelector('.close')?.getBoundingClientRect()
        const box = one.getBoundingClientRect()
        return {
          stage: stage?.clientWidth ?? 0,
          scroll: stage?.scrollWidth ?? 0,
          drawing: one.querySelector('.drawing svg')?.getBoundingClientRect().width ?? 0,
          label: one.querySelector('.drawing text')?.getBoundingClientRect().height ?? 0,
          close:
            close !== undefined &&
            close.left >= box.left &&
            close.right <= box.right &&
            close.top >= box.top,
        }
      })
    const actual = await sizes()
    // the drawing at the size its package drew it, its labels as tall as drawn, in a stage which
    // is narrower and scrolls sideways
    expect(actual.drawing).toBe(1460)
    expect(actual.scroll).toBe(1460)
    expect(actual.stage).toBeLessThan(390)
    expect(actual.label).toBeGreaterThan(10)
    // it opens centred on what it draws, the label and the organ without the backdrop, and not
    // at the empty corner of the backdrop
    const centred = (): Promise<{ middle: number; half: number; scrolled: number }> =>
      dialog.evaluate((one) => {
        const stage = one.querySelector<HTMLElement>('.stage')
        const parts = ['[data-k=organ]', '.drawing text'].map((selector) =>
          one.querySelector(selector)?.getBoundingClientRect(),
        )
        const box = stage?.getBoundingClientRect()
        const left = Math.min(...parts.map((part) => part?.left ?? 0))
        const right = Math.max(...parts.map((part) => part?.right ?? 0))
        return {
          middle: (left + right) / 2 - (box?.left ?? 0),
          half: (stage?.clientWidth ?? 0) / 2,
          scrolled: stage?.scrollLeft ?? 0,
        }
      })
    const opened = await centred()
    expect(opened.scrolled).toBeGreaterThan(100)
    expect(Math.abs(opened.middle - opened.half)).toBeLessThan(2)
    // the stage pans and the buttons stay in the head of the dialog
    await dialog.locator('.stage').evaluate((stage) => {
      stage.scrollLeft = 600
    })
    expect((await sizes()).close).toBe(true)
    expect(await dialog.locator('.stage').evaluate((stage) => stage.scrollLeft)).toBe(600)
    // the button of the head fits it into the window, and the page does not scroll sideways
    await dialog.locator('.scale').click()
    const fitted = await sizes()
    // the client width of the stage is rounded to a whole pixel
    expect(fitted.drawing).toBeLessThanOrEqual(fitted.stage + 1)
    expect(fitted.scroll).toBe(fitted.stage)
    // a part of the drawing at its own size opens its panel and closes the dialog; drawn at its
    // own size again, it is centred again
    await dialog.locator('.scale').click()
    await expect.poll(async () => Math.abs((await centred()).middle - opened.half)).toBeLessThan(2)
    await dialog.locator('[data-k=organ] rect:not(.k-hit)').click()
    await expect(dialog).toBeHidden()
    await expect(app.locator('sbmlsim-panel')).toHaveCount(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })

  test('makes the figure a preview on a phone, which a tap enlarges centred on the tap', async ({
    page,
  }) => {
    await hctzPages(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page)
    const app = page.locator('sbmlsim-app')
    await app.locator('.nav .tab', { hasText: 'Whole-body model' }).click()
    const figure = app.locator('sbmlsim-figure')
    // the card of the settings says what its controls wait for, in the line of its run
    const hint = app.locator('.settings [part=settings-hint]')
    await expect(hint).toHaveText('Select a part of the figure to see its curves.')
    await expect(app.locator('.settings [part=settings-run]')).toBeHidden()
    // the caption says that a tap enlarges the drawing, on its line and inside the window
    const enlarge = figure.locator('.hint')
    await expect(enlarge).toBeVisible()
    // the words of a pointer of this browser, a mouse
    await expect(enlarge).toHaveText(/^\s*Click to enlarge\s*$/, { useInnerText: true })
    const caption = await figure.locator('.caption').evaluate((one) => {
      const title = one.querySelector('.title')?.getBoundingClientRect()
      const end = one.querySelector('.hint')?.getBoundingClientRect()
      return { titleTop: title?.top ?? 0, hintTop: end?.top ?? 0, hintRight: end?.right ?? 0 }
    })
    expect(Math.abs(caption.titleTop - caption.hintTop)).toBeLessThan(4)
    expect(caption.hintRight).toBeLessThanOrEqual(390 - 16 + 0.5)
    // a tap on the organ in the page, whose label is far too small to aim at, enlarges the
    // drawing and picks nothing
    await figure.locator('[data-k=organ] rect:not(.k-hit)').click()
    const dialog = figure.locator('dialog')
    await expect(dialog).toBeVisible()
    await expect(app.locator('sbmlsim-panel')).toHaveCount(0)
    // it opens on the organ which was tapped, in the middle of the stage
    const offset = await dialog.evaluate((one) => {
      const stage = one.querySelector<HTMLElement>('.stage')
      const organ = one.querySelector('[data-k=organ]')?.getBoundingClientRect()
      const box = stage?.getBoundingClientRect()
      if (stage === null || organ === undefined || box === undefined) {
        return { x: Number.NaN, y: Number.NaN }
      }
      return {
        x: organ.left + organ.width / 2 - (box.left + stage.clientLeft + stage.clientWidth / 2),
        y: organ.top + organ.height / 2 - (box.top + stage.clientTop + stage.clientHeight / 2),
      }
    })
    // within a pixel of the tap in the page, a whole pixel of a mouse event, which the drawing
    // at its own size magnifies by 1460 / 358
    expect(Math.abs(offset.x)).toBeLessThan(6)
    expect(Math.abs(offset.y)).toBeLessThan(6)
    // the organ is picked in the enlarged drawing, which closes on its panel, whose run replaces
    // the hint of the card
    await dialog.locator('[data-k=organ] rect:not(.k-hit)').click()
    await expect(dialog).toBeHidden()
    await expect(app.locator('sbmlsim-panel')).toHaveCount(1)
    await expect(hint).toHaveCount(0)
    await expect(app.locator('.settings [part=settings-run]')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })

  test('opens a drawing of small labels at the scale which reads them, on a phone', async ({
    page,
  }) => {
    // labels of 8 px at the size of the drawing, which the dialog draws at 11 px
    await hctzPages(
      page,
      '<svg width="1460" height="818" viewBox="0 0 1460 818">' +
        '<rect width="1460" height="818" fill="#fff" />' +
        '<g data-k="organ"><rect x="600" y="300" width="200" height="200" />' +
        '<text x="600" y="290" font-size="8">organ</text></g></svg>',
    )
    await page.setViewportSize({ width: 390, height: 844 })
    await openApp(page)
    const app = page.locator('sbmlsim-app')
    await app.locator('.nav .tab', { hasText: 'Whole-body model' }).click()
    const figure = app.locator('sbmlsim-figure')
    await figure.locator('.zoom').click()
    const dialog = figure.locator('dialog')
    await expect(dialog).toBeVisible()
    const sizes = await dialog.evaluate((one) => ({
      drawing: one.querySelector('.drawing svg')?.getBoundingClientRect().width ?? 0,
      label: Number.parseFloat(
        getComputedStyle(one.querySelector('.drawing text') ?? one).fontSize,
      ),
      scale: (one.querySelector('.drawing svg')?.getBoundingClientRect().width ?? 0) / 1460,
    }))
    expect(sizes.drawing).toBeCloseTo(1460 * (11 / 8), 0)
    expect(sizes.label * sizes.scale).toBeCloseTo(11, 1)
  })

  test('keeps the click of an organ and shows no hint of a preview on a wide page', async ({
    page,
  }) => {
    await hctzPages(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)
    const app = page.locator('sbmlsim-app')
    await app.locator('.nav .tab', { hasText: 'Whole-body model' }).click()
    const figure = app.locator('sbmlsim-figure')
    await expect(app.locator('.settings [part=settings-hint]')).toHaveText(
      'Select a part of the figure to see its curves.',
    )
    await expect(figure.locator('.hint')).toHaveCount(0)
    await figure.locator('[data-k=organ] rect:not(.k-hit)').click()
    await expect(figure.locator('dialog')).toBeHidden()
    await expect(app.locator('sbmlsim-panel')).toHaveCount(1)
    await expect(app.locator('.settings [part=settings-hint]')).toHaveCount(0)
  })

  for (const width of [1440, 390]) {
    test(`moves nothing in the settings card when a part of the figure is picked at ${String(width)} px`, async ({
      page,
    }) => {
      await hctzPages(page)
      await page.setViewportSize({ width, height: 900 })
      await openApp(page)
      const app = page.locator('sbmlsim-app')
      await app.locator('.nav .tab', { hasText: 'Whole-body model' }).click()
      /** The boxes of the controls of the card, which a pick must not move (#36). */
      const controls = (): Promise<string> =>
        app.evaluate((element) =>
          [
            'settings',
            'settings-log',
            'settings-draws',
            'settings-reset',
            'settings-clear',
            'settings-freeze',
          ]
            .map((one) => {
              const box = element.shadowRoot
                ?.querySelector(`[part=${one}]`)
                ?.getBoundingClientRect()
              return box === undefined
                ? `${one} none`
                : `${one} ${[box.left, box.top, box.width, box.height].map(Math.round).join(' ')}`
            })
            .join('|'),
        )
      await expect(app.locator('.settings [part=settings-hint]')).toBeVisible()
      // before a pick the draws are drawn idle in their place, as the buttons beside them
      const draws = app.locator('.settings [part=settings-draws]')
      await expect(draws).toBeVisible()
      await expect(draws.locator('input')).toBeDisabled()
      const before = await controls()
      const figure = app.locator('sbmlsim-figure')
      await figure.locator('[data-k=organ] rect:not(.k-hit)').click()
      const dialog = figure.locator('dialog')
      if (width < 480) {
        // on a phone the tap enlarges the drawing, where the organ is picked
        await expect(dialog).toBeVisible()
        await dialog.locator('[data-k=organ] rect:not(.k-hit)').click()
      }
      await expect(dialog).toBeHidden()
      await expect(app.locator('sbmlsim-panel')).toHaveCount(1)
      await expect(app.locator('.settings [part=settings-run]')).toBeVisible()
      await expect(draws.locator('input')).toBeEnabled()
      expect(await controls()).toBe(before)
    })
  }

  test('draws a panel of a figure as the panels of the other pages, without an empty strip', async ({
    page,
  }) => {
    await hctzPages(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    await openApp(page)
    const app = page.locator('sbmlsim-app')
    await app.locator('.nav .tab', { hasText: 'Whole-body model' }).click()
    await app.locator('sbmlsim-figure [data-k=organ] rect:not(.k-hit)').click()
    const panel = app.locator('sbmlsim-panel')
    await expect(panel).toHaveCount(1)
    // its own switch, its Reset and the line of its run, as every card of the app has (#37)
    await expect(panel.locator('.options')).toBeVisible()
    await expect(panel.locator('.provenance')).toBeVisible()
    // the line of the run is the last of the card, which ends the padding of the card below it
    const gap = await app.evaluate((element) => {
      const cell = element.shadowRoot?.querySelector('.grid .cell')
      const panelRoot = cell?.querySelector('sbmlsim-panel')?.shadowRoot
      const line = panelRoot?.querySelector('.provenance')?.getBoundingClientRect()
      const card = cell?.getBoundingClientRect()
      return card === undefined || line === undefined ? Number.NaN : card.bottom - line.bottom
    })
    expect(gap).toBeGreaterThan(0)
    expect(gap).toBeLessThan(24)
    // the footer of the app names the citation and no versions (#38)
    await expect(app.locator('.footer .simulated')).toHaveCount(0)
  })

  test('centres the Reset of the settings card on the line of its switch and its draws', async ({
    page,
  }) => {
    const app = await openApp(page)
    const middles = await app.evaluate((element) => {
      // the draws field where it is drawn: the demo model carries no uncertainty, which hides it
      return ['.settings input[type=checkbox]', '.settings input.draws', '.settings button.reset']
        .map((selector) => element.shadowRoot?.querySelector(selector)?.getBoundingClientRect())
        .filter((box) => box !== undefined && box.height > 0)
        .map((box) => (box?.top ?? 0) + (box?.height ?? 0) / 2)
    })
    expect(middles.length).toBeGreaterThanOrEqual(2)
    for (const one of middles) {
      expect(one).toBeCloseTo(middles[0] ?? 0, 0)
    }
  })

  /** The tops and the bottoms of the controls of the settings card, by their part. */
  async function settingsLines(app: Locator): Promise<Record<string, [number, number]>> {
    return app.evaluate((element) => {
      const root = element.shadowRoot
      const found: Record<string, [number, number]> = {}
      for (const part of ['settings-log', 'settings-reset', 'settings-clear', 'settings-freeze']) {
        const box = root?.querySelector(`[part=${part}]`)?.getBoundingClientRect()
        if (box !== undefined && box.height > 0) {
          found[part] = [box.top, box.bottom]
        }
      }
      return found
    })
  }

  test('keeps the controls of the settings card on one line where they fit, at 1440 px', async ({
    page,
  }) => {
    await hctzPages(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    const app = await openApp(page)
    /** Whether every control of the card overlaps the line of its switch. */
    const oneLine = async (expected: string[]): Promise<void> => {
      const lines = await settingsLines(app)
      expect(Object.keys(lines).sort()).toEqual([...expected].sort())
      const [top, bottom] = lines['settings-log'] ?? [0, 0]
      for (const [part, [itsTop, itsBottom]] of Object.entries(lines)) {
        expect(itsTop, part).toBeLessThan(bottom)
        expect(itsBottom, part).toBeGreaterThan(top)
      }
    }
    // the Freeze follows the Reset on its line, with about 900 px free on it
    await oneLine(['settings-log', 'settings-reset', 'settings-freeze'])
    // and so do the Clear selection and the Freeze of the page of the figure
    await app.locator('.nav .tab', { hasText: 'Whole-body model' }).click()
    await expect(app.locator('[part=settings-clear]')).toBeVisible()
    await oneLine(['settings-log', 'settings-reset', 'settings-clear', 'settings-freeze'])
  })

  test('wraps the comparison controls of the settings card where they do not fit, and moves nothing for them', async ({
    page,
  }) => {
    // a page of the demo on a phone, where the controls with the draws counted are wider than the
    // card: the comparison controls take a line of their own before and after the first answer,
    // which hides the draws of a model without uncertainty
    await page.route('**/simulate', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 300))
      await route.continue()
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/demo/app.html')
    const app = page.locator('sbmlsim-app')
    await expect(app.locator('.settings')).toBeVisible()
    const before = await settingsLines(app)
    await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
    await expect(app.locator('[part=settings-draws]')).toBeHidden()
    const after = await settingsLines(app)
    expect(after['settings-freeze']).toEqual(before['settings-freeze'])
    expect(after['settings-freeze']?.[0] ?? 0).toBeGreaterThanOrEqual(
      after['settings-log']?.[1] ?? 0,
    )
    // the card does not scroll sideways
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })

  test('draws the Reset of the page as one with nothing to do at the defaults, as the panels do', async ({
    page,
  }) => {
    const app = await openApp(page)
    const reset = app.locator('.settings button.reset')
    const ownResets = app.locator('sbmlsim-panel button.reset')
    await expect(ownResets).toHaveCount(2)
    for (const one of await ownResets.all()) {
      await expect(one).toHaveAttribute('aria-disabled', 'true')
    }
    await expect(reset).toHaveAttribute('aria-disabled', 'true')
    // a shared knob away from its default
    const select = app.locator('.knobs select').first()
    const options = await select.locator('option').allTextContents()
    const shown = await select.evaluate((one) => (one as HTMLSelectElement).selectedIndex)
    await select.selectOption({ index: shown === 0 ? 1 : 0 })
    expect(options.length).toBeGreaterThan(1)
    await expect(reset).not.toHaveAttribute('aria-disabled')
    await reset.click()
    await expect(reset).toHaveAttribute('aria-disabled', 'true')
    // the own switch of a panel
    await app.locator('sbmlsim-panel').first().locator('.toggle input').click()
    await expect(reset).not.toHaveAttribute('aria-disabled')
    await reset.click()
    await expect(reset).toHaveAttribute('aria-disabled', 'true')
    await expect(app.locator('sbmlsim-panel').first().locator('.toggle input')).not.toBeChecked()
    // the switch of the page, and once more back, which leaves every axis as declared
    const pageLog = app.locator('.settings input[type=checkbox]')
    await pageLog.click()
    await expect(reset).not.toHaveAttribute('aria-disabled')
    await pageLog.click()
    await expect(reset).toHaveAttribute('aria-disabled', 'true')
  })

  /** Give the app of the demo six tabs: its four pages, a copy of the second and Information. */
  async function sixTabs(page: Page): Promise<void> {
    await page.route(
      (url) => url.pathname === '/api/models/hctz/app',
      async (route) => {
        const response = await route.fetch()
        const body = (await response.json()) as {
          pages: { id: string; title: string }[]
          heads: Record<string, unknown>
          shared: Record<string, unknown>
        }
        const dose = body.pages[1]
        if (body.pages.length !== 4 || dose === undefined) {
          throw new Error('the demo has no four pages')
        }
        body.pages.push({ ...dose, id: 'body', title: 'Whole body' })
        body.heads.body = body.heads[dose.id]
        body.shared.body = body.shared[dose.id]
        await route.fulfill({ response, json: body })
      },
    )
  }

  /** The row of the tabs as it is drawn: where each tab is and what the row shows of them. */
  async function tabRow(app: Locator): Promise<{
    tabs: { title: string; left: number; right: number }[]
    left: number
    right: number
    scroll: number
    cut: { start: number; end: number }
    mask: string
    start: boolean
    end: boolean
    steps: string[]
  }> {
    return app.evaluate((element) => {
      const root = element.shadowRoot
      const nav = root?.querySelector<HTMLElement>('.nav')
      const box = nav?.getBoundingClientRect()
      const style = nav === null || nav === undefined ? null : getComputedStyle(nav)
      return {
        tabs: [...(nav?.querySelectorAll('.tab') ?? [])].map((tab) => {
          const it = tab.getBoundingClientRect()
          return { title: tab.textContent.trim(), left: it.left, right: it.right }
        }),
        left: box?.left ?? 0,
        right: box?.right ?? 0,
        scroll: nav?.scrollLeft ?? 0,
        cut: {
          start: Number.parseFloat(style?.getPropertyValue('--_nav-cut-start') ?? '') || 0,
          end: Number.parseFloat(style?.getPropertyValue('--_nav-cut-end') ?? '') || 0,
        },
        mask: style?.maskImage ?? '',
        start: nav?.classList.contains('more-start') ?? false,
        end: nav?.classList.contains('more-end') ?? false,
        steps: [...(root?.querySelectorAll('.nav-step') ?? [])].map(
          (one) => getComputedStyle(one).display,
        ),
      }
    })
  }

  /** The row once its scroll, smooth or snapping, has come to rest. */
  async function restingRow(app: Locator): ReturnType<typeof tabRow> {
    let before = await tabRow(app)
    for (let tries = 0; tries < 40; tries += 1) {
      await app.page().waitForTimeout(150)
      const now = await tabRow(app)
      if (Math.abs(now.scroll - before.scroll) < 0.5) {
        return now
      }
      before = now
    }
    throw new Error('the row of the tabs does not come to rest')
  }

  /**
   * Check that a row at rest shows no cut title: the drawn part of the view starts with a whole
   * tab at the start of the view and ends with the last whole tab, and every tab is drawn whole or
   * not at all, by a mask which is transparent where a tab is cut.
   */
  function noCutTitle(row: Awaited<ReturnType<typeof tabRow>>, where: string): void {
    const whole = row.tabs.filter((one) => one.left >= row.left - 1 && one.right <= row.right + 1)
    const first = whole[0]
    const last = whole.at(-1)
    expect(first, where).toBeDefined()
    expect(last, where).toBeDefined()
    // the drawn part is exactly the whole tabs
    expect(row.left + row.cut.start, where).toBeCloseTo(first?.left ?? 0, 0)
    expect(row.right - row.cut.end, where).toBeCloseTo(last?.right ?? 0, 0)
    // at rest at a stop: the first whole tab begins at the start of the view, beside the button
    expect(first?.left ?? 0, where).toBeCloseTo(row.left, 0)
    // a cut tab lies wholly in the hidden part, which the mask draws transparent
    for (const one of row.tabs) {
      const drawn =
        one.left >= row.left + row.cut.start - 1 && one.right <= row.right - row.cut.end + 1
      const hidden =
        one.right <= row.left + row.cut.start + 1 || one.left >= row.right - row.cut.end - 1
      expect(drawn || hidden, `${where}: ${one.title}`).toBe(true)
    }
    expect(row.mask, where).toMatch(/transparent|rgba\(0, 0, 0, 0\)/)
  }

  for (const width of [390, 320]) {
    test(`steps a row of six tabs by whole tabs at ${String(width)} px, and shows no cut title`, async ({
      page,
    }) => {
      await sixTabs(page)
      await page.setViewportSize({ width, height: 844 })
      const app = await openApp(page)
      await expect(app.locator('.nav .tab')).toHaveCount(6)
      const [back, forward] = await app.locator('.nav-step').all()
      if (back === undefined || forward === undefined) {
        throw new Error('the row has no buttons')
      }
      await expect(back).toBeVisible()
      await expect(forward).toBeVisible()
      await expect(back).toHaveAttribute('aria-disabled', 'true')
      await expect(forward).not.toHaveAttribute('aria-disabled')
      let row = await restingRow(app)
      expect(row.end).toBe(true)
      noCutTitle(row, 'at the start')
      // forward to the end, every step at a stop with no cut title
      const seen = new Set<string>()
      const note = (): void => {
        for (const one of row.tabs) {
          if (one.left >= row.left - 1 && one.right <= row.right + 1) {
            seen.add(one.title)
          }
        }
      }
      note()
      for (let step = 1; step < 8 && row.end; step += 1) {
        await forward.click()
        row = await restingRow(app)
        noCutTitle(row, `forward ${String(step)}`)
        note()
      }
      // every tab was shown whole on the way, and the last one ends the view
      expect(seen.size).toBe(6)
      expect(row.end).toBe(false)
      expect(row.tabs.at(-1)?.right ?? 0).toBeLessThanOrEqual(row.right + 1)
      await expect(forward).toHaveAttribute('aria-disabled', 'true')
      await expect(back).not.toHaveAttribute('aria-disabled')
      // and back to the start
      for (let step = 1; step < 8 && row.start; step += 1) {
        await back.click()
        row = await restingRow(app)
        noCutTitle(row, `back ${String(step)}`)
      }
      expect(row.start).toBe(false)
      expect(row.tabs[0]?.left ?? 0).toBeCloseTo(row.left, 0)
      // the page does not scroll sideways
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    })

    test(`comes to rest on whole tabs after a swipe at ${String(width)} px`, async ({
      browser,
    }) => {
      // a phone, whose touch screen the swipe is made on
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        hasTouch: true,
        isMobile: true,
      })
      const page = await context.newPage()
      await sixTabs(page)
      const app = await openApp(page)
      const box = await app.locator('.nav').boundingBox()
      if (box === null) {
        throw new Error('the row has no box')
      }
      // a finger swipes the row by distances which end inside a tab, both ways
      const client = await page.context().newCDPSession(page)
      const rests = new Set<number>()
      const y = box.y + box.height / 2
      for (const distance of [-70, -45, -150, 60, 110]) {
        const x = box.x + box.width / 2 - distance / 2
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y }],
        })
        for (let step = 1; step <= 8; step += 1) {
          await client.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: x + (distance * step) / 8, y }],
          })
        }
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        const row = await restingRow(app)
        noCutTitle(row, `swipe ${String(distance)}`)
        rests.add(Math.round(row.scroll))
      }
      // the swipes moved the row, to more than one place
      expect(rests.size).toBeGreaterThan(1)
      await context.close()
    })
  }

  test('moves through the tabs with the keyboard, which skips the buttons and shows each whole', async ({
    page,
  }) => {
    await sixTabs(page)
    await page.setViewportSize({ width: 390, height: 844 })
    const app = await openApp(page)
    const titles = (await tabRow(app)).tabs.map((one) => one.title)
    await app.locator('.nav .tab').first().focus()
    for (let tab = 1; tab < titles.length; tab += 1) {
      await page.keyboard.press('Tab')
      const row = await restingRow(app)
      const focused = await app.evaluate(
        (element) => element.shadowRoot?.activeElement?.textContent.trim() ?? '',
      )
      expect(focused).toBe(titles[tab])
      const it = row.tabs[tab]
      expect(it?.left ?? 0, focused).toBeGreaterThanOrEqual(row.left + row.cut.start - 1)
      expect(it?.right ?? 0, focused).toBeLessThanOrEqual(row.right - row.cut.end + 1)
      noCutTitle(row, focused)
    }
  })

  test('draws no buttons of the row where every tab fits', async ({ page }) => {
    await sixTabs(page)
    await page.setViewportSize({ width: 1440, height: 900 })
    const app = await openApp(page)
    const row = await tabRow(app)
    expect(row.steps).toEqual(['none', 'none'])
    expect(row.start || row.end).toBe(false)
  })

  test('draws no figure of the variant before when the run of a switch fails', async ({ page }) => {
    const reads = await twoVariants(page)
    // the service knows one variant: the plasma panel cannot run the other,
    // which fails once the test lets it, the urine panel is answered without it
    let fail: (() => void) | null = null
    const failing = new Promise<void>((resolve) => {
      fail = resolve
    })
    await page.route('**/simulate', async (route) => {
      const request = route.request()
      const sent = request.postDataJSON() as Record<string, unknown>
      if (request.url().includes('renal_plasma') && sent.variant === 'impaired') {
        await failing
        await route.abort()
        return
      }
      await route.continue({ postData: JSON.stringify({ values: sent.values, grid: sent.grid }) })
    })
    const app = await openApp(page)
    const panels = app.locator('sbmlsim-panel')
    await expect(panels.nth(1).locator('svg path').first()).toBeVisible()
    await app.locator('.variant-select').selectOption('impaired')
    // while its run is pending the panel holds the figure of the variant
    // before, dimmed and inert, and draws none as a figure of the variant shown
    await expect(panels.nth(0).locator('.held svg path').first()).toBeAttached()
    await expect(panels.nth(0).locator('.plot')).toHaveCount(0)
    expect(reads.asked()).toContain('renal_plasma impaired')
    ;(fail as unknown as () => void)()
    await expect(panels.nth(0).locator('.error')).toContainText('cannot be drawn')
    // the failure drops it at once
    await expect(panels.nth(0).locator('svg path')).toHaveCount(0)
    await expect(panels.nth(0).locator('.provenance')).toHaveCount(0)
    await expect(panels.nth(1).locator('svg path').first()).toBeVisible()
    // back on the variant it drew, it draws it again
    await app.locator('.variant-select').selectOption('default')
    await expect(panels.nth(0).locator('svg path').first()).toBeVisible()
  })

  test('a panel whose run failed follows the shared controls once it runs again', async ({
    page,
  }) => {
    let failing = false
    await page.route('**/panels/renal_plasma/simulate', async (route) => {
      await (failing ? route.abort() : route.continue())
    })
    const app = await openApp(page)
    const panels = app.locator('sbmlsim-panel')
    await expect(panels.nth(1).locator('svg path').first()).toBeVisible()
    const [renal, dose] = [app.locator('.knobs select').nth(0), app.locator('.knobs select').nth(1)]
    failing = true
    await dose.selectOption({ label: '50 mg' })
    await expect(panels.nth(0).locator('.error')).toContainText('cannot be drawn')
    // the panel draws no figure of a state the controls do not show, also
    // where the grid it holds covers the knob which moves
    await renal.selectOption({ label: 'impaired' })
    await expect(panels.nth(0).locator('svg path')).toHaveCount(0)
    failing = false
    await renal.selectOption({ label: 'normal' })
    await expect(panels.nth(0).locator('svg path').first()).toBeVisible()
    await expect(panels.nth(0).locator('.error')).toHaveCount(0)
    // its figure is the one a panel alone of its width draws at that state
    const shown = await panels
      .nth(0)
      .locator('svg path')
      .evaluateAll((all) => all.map((one) => one.getAttribute('d') ?? '').join('|'))
    const width = await panels.nth(0).evaluate((element) => element.getBoundingClientRect().width)
    await page.goto('/demo/plain.html')
    await page.evaluate((wide) => {
      document.querySelector('sbmlsim-panel')?.remove()
      const one = document.createElement('sbmlsim-panel')
      one.style.width = `${String(wide)}px`
      for (const [name, value] of Object.entries({
        endpoint: '',
        model: 'hctz',
        panel: 'renal_plasma',
        values: '{"egfr":1,"dose":50}',
        auto: '',
      })) {
        one.setAttribute(name, value)
      }
      document.body.append(one)
    }, width)
    const alone = page.locator('sbmlsim-panel')
    await expect(alone.locator('svg path').first()).toBeVisible()
    await expect
      .poll(() =>
        alone
          .locator('svg path')
          .evaluateAll((all) => all.map((one) => one.getAttribute('d') ?? '').join('|')),
      )
      .toBe(shown)
  })

  test('keeps the shared controls of a page whose panel cannot be read', async ({ page }) => {
    await page.route('**/api/models/hctz/panels/renal_urine', (route) => route.abort())
    const app = await openApp(page)
    await expect(app.locator('.knobs label')).toHaveText(['renal function', 'dose'])
    await expect(app.locator('sbmlsim-panel').nth(0).locator('select')).toHaveCount(0)
    await expect(app.locator('sbmlsim-panel').nth(1).locator('.error')).toBeVisible()
  })

  test('sends the chosen variant to every panel of the page', async ({ page }) => {
    // the HCTZ project has one SBML file, so the app declares one variant; the
    // wire is what is under test here, so the declaration is given two and the
    // service, which knows only the one, answers the simulations without it
    await twoVariants(page)
    const sent: (string | undefined)[] = []
    await page.route('**/simulate', async (route) => {
      const request = route.request().postDataJSON() as Record<string, unknown>
      sent.push(request.variant as string | undefined)
      await route.continue({
        postData: JSON.stringify({ values: request.values, grid: request.grid }),
      })
    })
    const app = await openApp(page)
    await expect.poll(() => sent.length).toBe(2)
    expect(sent).toEqual(['default', 'default'])
    await app.locator('.tab', { hasText: 'Dose' }).click()
    await expect(app.locator('sbmlsim-panel')).toHaveCount(2)
    await expect.poll(() => sent.length).toBe(4)
    expect(sent.slice(2)).toEqual(['default', 'default'])
    await app.locator('.variant-select').selectOption('impaired')
    await expect.poll(() => sent.length).toBe(6)
    expect(sent.slice(4)).toEqual(['impaired', 'impaired'])
  })

  test('shows one readable line and no frame when the endpoint cannot be reached', async ({
    page,
  }) => {
    await page.route('**/api/models/hctz/app', (route) => route.abort())
    await page.goto('/demo/app.html')
    const app = page.locator('sbmlsim-app')
    await expect(app.locator('[role=alert]')).toHaveText(
      'The simulation endpoint could not be reached.',
    )
    for (const gone of ['.head', '.bar', '.grid', '.footer', 'sbmlsim-panel']) {
      await expect(app.locator(gone)).toHaveCount(0)
    }
    await expect(app.locator('[role=alert]')).not.toContainText('127.0.0.1')
  })

  for (const { width, columns } of [
    { width: 1280, columns: 2 },
    { width: 800, columns: 1 },
    { width: 390, columns: 1 },
  ]) {
    test(`lays the page out in ${String(columns)} column(s) at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      const app = await openApp(page)
      await app.locator('.tab', { hasText: 'Dose' }).click()
      await expect(app.locator('sbmlsim-panel')).toHaveCount(2)
      await expect(app.locator('sbmlsim-panel svg path').nth(1)).toBeVisible()
      const geometry = await app.evaluate((element) => {
        const root = element.shadowRoot
        const box = (selector: string): DOMRect => {
          const found = root?.querySelector(selector)
          if (!found) {
            throw new Error(`no ${selector}`)
          }
          return found.getBoundingClientRect()
        }
        const cells = [...(root?.querySelectorAll('.cell') ?? [])].map((one) =>
          one.getBoundingClientRect(),
        )
        const footer = box('.footer')
        return {
          columns: new Set(cells.map((one) => Math.round(one.x))).size,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          // the footer starts below the last card and the cards stay in the shell
          gap: footer.top - Math.max(...cells.map((one) => one.bottom)),
          widest: Math.max(...cells.map((one) => one.right)) - box('.shell').right,
        }
      })
      expect(geometry.columns).toBe(columns)
      expect(geometry.overflow).toBe(0)
      expect(geometry.gap).toBeGreaterThanOrEqual(12)
      expect(geometry.widest).toBeLessThanOrEqual(0)
    })
  }

  test('keeps its navigation where it is when the page changes', async ({ page }) => {
    const app = await openApp(page)
    const position = (): Promise<number[]> =>
      app.locator('.tab').evaluateAll((all) => all.map((one) => one.getBoundingClientRect().x))
    const before = await position()
    await app.locator('.tab', { hasText: 'Dose' }).click()
    await expect(app.locator('sbmlsim-panel')).toHaveCount(2)
    expect(await position()).toEqual(before)
  })

  /**
   * Measure the contrast of the text of the shell against what it sits on.
   *
   * The background behind an element is the first one which is painted on the
   * way up, through the shadow roots, so the measure is of the surface the
   * reader sees and not of one the element happens not to sit on.
   */
  async function contrasts(app: Locator): Promise<Record<string, number>> {
    return app.evaluate((element) => {
      const parse = (text: string): number[] => (text.match(/[\d.]+/g) ?? []).map(Number)
      const lin = (c: number): number => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      }
      const luminance = ([r = 0, g = 0, b = 0]: number[]): number =>
        0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
      const ratio = (a: string, b: string): number => {
        const [x, y] = [luminance(parse(a)), luminance(parse(b))]
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
      }
      const behind = (start: Element): string => {
        let node: Node | null = start
        while (node !== null) {
          if (node instanceof Element) {
            const paint = getComputedStyle(node).backgroundColor
            if (parse(paint).length < 4 || parse(paint)[3] !== 0) {
              return paint
            }
          }
          node = node.parentNode instanceof ShadowRoot ? node.parentNode.host : node.parentNode
        }
        return 'rgb(255, 255, 255)'
      }
      const root = element.shadowRoot
      const measure = (selector: string): number => {
        const found = root?.querySelector(selector)
        if (!found) {
          throw new Error(`no ${selector}`)
        }
        return ratio(getComputedStyle(found).color, behind(found))
      }
      const shell = root?.querySelector('.shell')
      return {
        title: measure('.title'),
        subtitle: measure('.subtitle'),
        idle: measure('.tab:not([aria-current])'),
        current: measure('.tab[aria-current]'),
        citation: measure('.citation'),
        link: measure('.footer a'),
        // the surface itself, against the white of a page which is not dark
        surface: ratio(shell ? behind(shell) : '', 'rgb(255, 255, 255)'),
      }
    })
  }

  test('is readable with theme dark on a light page', async ({ page }) => {
    await page.goto('/demo/app.html')
    const app = page.locator('sbmlsim-app')
    await app.evaluate((element) => {
      element.setAttribute('theme', 'dark')
    })
    await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
    const ratios = await contrasts(app)
    // the surface is dark, so the light text of the dark table sits on it
    expect(ratios.surface).toBeGreaterThan(10)
    expect(ratios.title).toBeGreaterThan(7)
    for (const name of ['subtitle', 'idle', 'current', 'citation', 'link']) {
      expect(ratios[name], name).toBeGreaterThan(4.5)
    }
  })

  test('is readable under a dark colour scheme on the unmodified page', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/demo/app.html')
    const app = page.locator('sbmlsim-app')
    await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
    const ratios = await contrasts(app)
    expect(ratios.surface).toBeGreaterThan(10)
    expect(ratios.title).toBeGreaterThan(7)
    for (const name of ['subtitle', 'idle', 'current', 'citation', 'link']) {
      expect(ratios[name], name).toBeGreaterThan(4.5)
    }
  })

  test('is readable in the light theme', async ({ page }) => {
    await page.goto('/demo/app.html')
    const app = page.locator('sbmlsim-app')
    await expect(app.locator('sbmlsim-panel svg path').first()).toBeVisible()
    const ratios = await contrasts(app)
    expect(ratios.surface).toBeLessThan(1.1)
    expect(ratios.title).toBeGreaterThan(7)
    for (const name of ['subtitle', 'idle', 'current', 'citation', 'link']) {
      expect(ratios[name], name).toBeGreaterThan(4.5)
    }
  })

  test('announces a page change and tells the page', async ({ page }) => {
    const app = await openApp(page)
    await app.evaluate((element) => {
      const heard: unknown[] = []
      element.addEventListener('sbmlsim-page', (event) => heard.push((event as CustomEvent).detail))
      ;(window as unknown as { heard: unknown[] }).heard = heard
    })
    await app.locator('.tab', { hasText: 'Dose' }).click()
    await expect(app.locator('.live')).toHaveText('Showing Dose')
    expect(await page.evaluate(() => (window as unknown as { heard: unknown[] }).heard)).toEqual([
      { page: 'dose' },
    ])
    await expect(app.locator('main')).toHaveCount(0)
  })

  test('lets a lone panel take the row', async ({ page }) => {
    // every page of the HCTZ app shows two panels, since a panel draws one
    // quantity; the layout of a page of one panel is what is under test, so
    // the declaration is given such a page and the service is untouched
    await page.route('**/api/models/hctz/app', async (route) => {
      const response = await route.fetch()
      const body = (await response.json()) as Record<string, unknown>
      const pages = body.pages as Record<string, unknown>[]
      body.pages = [{ ...pages[0], panels: ['renal_plasma'] }]
      await route.fulfill({ response, json: body })
    })
    await page.setViewportSize({ width: 1280, height: 900 })
    const app = await openApp(page)
    await expect(app.locator('sbmlsim-panel')).toHaveCount(1)
    const widths = await app.evaluate((element) => {
      const root = element.shadowRoot
      const cell = root?.querySelector('.cell')?.getBoundingClientRect()
      const grid = root?.querySelector('.grid')?.getBoundingClientRect()
      return { cell: cell?.width ?? 0, grid: grid?.width ?? 0 }
    })
    expect(widths.cell).toBeCloseTo(widths.grid, 0)
  })
})

test.describe('the page of a patient', () => {
  /** Open the app on a page of a model and wait until both of its plots are drawn. */
  async function openPage(page: Page, model: string, id: string): Promise<Locator> {
    // the shell of the demo page is replaced by one of the model and the page,
    // so nothing of the app of another model is ever drawn on it
    await page.goto('/demo/app.html')
    await page.evaluate(
      ({ name, shown }) => {
        document.querySelector('sbmlsim-app')?.remove()
        const one = document.createElement('sbmlsim-app')
        for (const [attribute, value] of Object.entries({
          endpoint: '',
          model: name,
          page: shown,
        })) {
          one.setAttribute(attribute, value)
        }
        document.body.append(one)
      },
      { name: model, shown: id },
    )
    const app = page.locator('sbmlsim-app')
    await expect(app.locator('sbmlsim-panel').nth(1).locator('svg path').first()).toBeVisible()
    await expect(app.locator('sbmlsim-panel').nth(0).locator('svg path').first()).toBeVisible()
    // the study data of the panels and the stored answers arrive on their own:
    // a test reads the page once nothing is on its way any more
    await page.waitForLoadState('networkidle')
    return app
  }

  for (const width of [320, 360, 390, 1440]) {
    test(`keeps every card in its column and scrolls a wide table in its own box, at ${String(width)} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 })
      const app = await openPage(page, 'hctz', 'patient')
      await expect(app.locator('sbmlsim-panel').first().locator('table.pk')).toBeVisible()
      const found = await app.evaluate((element) => {
        const root = element.shadowRoot
        return {
          overflow: document.documentElement.scrollWidth - window.innerWidth,
          // a panel wider than the content of its card runs over the border of the card (#64)
          cards: [...(root?.querySelectorAll<HTMLElement>('.cell') ?? [])].map((cell) => {
            const box = cell.getBoundingClientRect()
            const panel = cell.querySelector('sbmlsim-panel')?.getBoundingClientRect()
            return (panel?.right ?? 0) <= box.right - 1 + 0.5
          }),
          tables: [...(root?.querySelectorAll('sbmlsim-panel') ?? [])].flatMap((panel) => {
            const scroll = panel.shadowRoot?.querySelector<HTMLElement>('.pk-scroll')
            return scroll === null || scroll === undefined
              ? []
              : [{ inside: scroll.clientWidth, table: scroll.scrollWidth }]
          }),
        }
      })
      expect(found.overflow).toBe(0)
      expect(found.cards.length).toBeGreaterThan(0)
      expect(found.cards.every(Boolean)).toBe(true)
      expect(found.tables.length).toBeGreaterThan(0)
      if (width === 1440) {
        // a wide card has room for the table, which scrolls nothing there
        for (const one of found.tables) {
          expect(one.table).toBeLessThanOrEqual(one.inside)
        }
      }
    })
  }

  /** The frame of the figure of a panel: its axes and the labels of its legend, empty while it draws none. */
  function frameOf(panel: Locator): Promise<{ axes: string; legend: string[] }> {
    return panel.evaluate((element) => {
      const svg = element.shadowRoot?.querySelector('.plot svg')
      return {
        axes: [...(svg?.querySelectorAll('.axis') ?? [])].map((axis) => axis.outerHTML).join(''),
        legend: [...(svg?.querySelectorAll('.legend-entry text') ?? [])].map(
          (text) => text.textContent,
        ),
      }
    })
  }

  for (const [shown, label] of [
    ['patient', 'its value axis fixed'],
    ['renal', 'its value axis holding its data'],
  ] as const) {
    test(`keeps the frame of a panel with study data, ${label}, whichever of the run and the data answers first`, async ({
      page,
    }) => {
      // the frame of a load whose data is not held back
      const settledApp = await openPage(page, 'hctz', shown)
      const urine = settledApp.locator('sbmlsim-panel').nth(1)
      const expected = await frameOf(urine)
      expect(expected.legend.length).toBeGreaterThan(0)
      // the study data held back until the run of the panel has answered
      const panel = `${shown}_urine`
      let release: () => void = () => undefined
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      await page.route(
        (url) => url.pathname.endsWith(`/panels/${panel}/data`),
        async (route) => {
          await gate
          await route.continue()
        },
      )
      const requested = page.waitForRequest((request) =>
        request.url().endsWith(`/panels/${panel}/data`),
      )
      const ran = page.waitForResponse((response) =>
        response.url().endsWith(`/panels/${panel}/simulate`),
      )
      await page.goto('/demo/app.html')
      await page.evaluate((id) => {
        document.querySelector('sbmlsim-app')?.setAttribute('page', id)
      }, shown)
      const app = page.locator('sbmlsim-app')
      await requested
      await ran
      const frames = (): Promise<unknown> =>
        page.evaluate(
          () =>
            new Promise((resolve) => {
              requestAnimationFrame(() => requestAnimationFrame(resolve))
            }),
        )
      await frames()
      const held = await frameOf(app.locator('sbmlsim-panel').nth(1))
      if (shown === 'patient') {
        // a panel whose axis is fixed draws its curves before its data, with the
        // legend it declares
        expect(held).toEqual(expected)
      } else {
        // a panel whose value axis holds its data waits for it
        expect(held.axes).toBe('')
      }
      const answered = page.waitForResponse((response) =>
        response.url().endsWith(`/panels/${panel}/data`),
      )
      release()
      await answered
      await expect
        .poll(async () => (await frameOf(app.locator('sbmlsim-panel').nth(1))).axes)
        .not.toBe('')
      await frames()
      expect(await frameOf(app.locator('sbmlsim-panel').nth(1))).toEqual(expected)
    })
  }

  /** The axes of the figures of a page: every axis line and tick, which are where a figure is laid out. */
  function axesOf(app: Locator): Promise<string[]> {
    return app
      .locator('sbmlsim-panel')
      .evaluateAll((all) =>
        all.map((one) =>
          [...(one.shadowRoot?.querySelectorAll('svg .axis') ?? [])]
            .map((axis) => axis.outerHTML)
            .join(''),
        ),
      )
  }

  /** The curves of every figure of a page. */
  function curvesOf(app: Locator): Promise<string[]> {
    return app
      .locator('sbmlsim-panel')
      .evaluateAll((all) =>
        all.map((one) =>
          [...(one.shadowRoot?.querySelectorAll('svg path.curve') ?? [])]
            .map((path) => path.getAttribute('d') ?? '')
            .join('|'),
        ),
      )
  }

  test('picks a scenario, which moves both plots, the select of the stops and the slider', async ({
    page,
  }) => {
    // the runs of the patient page, not of the page the demo opens on first
    const simulations = countAsked(
      page,
      (request) => request.method() === 'POST' && request.url().includes('/panels/patient_'),
    )
    const app = await openPage(page, 'hctz', 'patient')
    await expect.poll(simulations.count).toBe(2)
    const scenario = app.locator('#scenario')
    // the defaults are the healthy patient of 25 mg
    await expect(scenario).toHaveValue('healthy')
    await expect(app.locator('.knobs label').first()).toHaveText('Example')
    const before = await curvesOf(app)
    await scenario.selectOption({ label: 'severe impairment, 12.5 mg' })
    await expect.poll(async () => (await curvesOf(app))[0]).not.toBe(before[0])
    await expect.poll(async () => (await curvesOf(app))[1]).not.toBe(before[1])
    await expect(app.locator('#knob-crcl-stops')).toHaveValue('20')
    await expect(app.locator('#knob-crcl')).toHaveValue('20')
    await expect(app.locator('#knob-dose')).toHaveValue('12.5')
    for (const one of await app.locator('sbmlsim-panel').all()) {
      await expect(one).toHaveAttribute('values', '{"crcl":20,"dose":12.5}')
    }
    // one state: one run per panel for both knobs, and the pause is longer
    // than the debounce of a release
    await page.waitForTimeout(500)
    expect(simulations.count()).toBe(4)
    // a knob moved away from the scenario leaves it, which is no pick
    await app.locator('#knob-crcl-stops').selectOption({ label: 'mild impairment' })
    await expect(scenario).toHaveValue('')
    await expect(scenario.locator('option[value=""]')).toHaveText('custom')
    await expect(scenario.locator('option[value=""]')).toBeDisabled()
    // and Reset brings the defaults back, which the select follows
    await app.locator('.settings button.reset').click()
    await expect(scenario).toHaveValue('healthy')
  })

  test('keeps the select of the stops and the slider in step', async ({ page }) => {
    const app = await openPage(page, 'hctz', 'patient')
    const stops = app.locator('#knob-crcl-stops')
    const slider = app.locator('#knob-crcl')
    await expect(stops).toHaveValue('110')
    await stops.selectOption({ label: 'moderate impairment' })
    await expect(slider).toHaveValue('45')
    await expect(app.locator('.knobs .knob-value').first()).toHaveText('45')
    // a step of the slider off the stop is no stop, and a step back is it again
    await slider.focus()
    await page.keyboard.press('ArrowRight')
    await expect(slider).toHaveValue('46')
    await expect(stops).toHaveValue('custom')
    await page.keyboard.press('ArrowLeft')
    await expect(slider).toHaveValue('45')
    await expect(stops).toHaveValue('45')
    // both are reached with the keyboard and named for a screen reader
    const names = await app.evaluate((element) => {
      const root = element.shadowRoot
      return {
        stops: root?.getElementById('knob-crcl-stops')?.getAttribute('aria-label') ?? '',
        slider: root?.querySelector('label[for="knob-crcl"]')?.textContent.trim() ?? '',
      }
    })
    expect(names).toEqual({
      stops: 'creatinine clearance [ml/min] named value',
      slider: 'creatinine clearance [ml/min]',
    })
  })

  test('holds the axes of its plots still as the knobs move', async ({ page }) => {
    const app = await openPage(page, 'hctz', 'patient')
    const axes = await axesOf(app)
    // the declared ends: 0 to 2 uM, 0 to 100 umol, 24 h
    expect(axes[0]).toContain('>2<')
    expect(axes[1]).toContain('>100<')
    const before = await curvesOf(app)
    await app.locator('#knob-crcl-stops').selectOption({ label: 'kidney failure' })
    await expect.poll(async () => (await curvesOf(app))[0]).not.toBe(before[0])
    expect(await axesOf(app)).toEqual(axes)
    const failing = await curvesOf(app)
    await app.locator('#knob-dose').selectOption({ label: '50 mg' })
    await expect.poll(async () => (await curvesOf(app))[0]).not.toBe(failing[0])
    expect(await axesOf(app)).toEqual(axes)
    const heavy = await curvesOf(app)
    await app.locator('#scenario').selectOption({ label: 'healthy, 25 mg' })
    await expect.poll(async () => (await curvesOf(app))[0]).not.toBe(heavy[0])
    expect(await axesOf(app)).toEqual(axes)
  })

  test('holds the figures of the variant before, dimmed under a caption, until the new ones are drawn', async ({
    page,
  }) => {
    // the app of the variant and the runs of it are held back until the test
    // lets them go, so the switch is seen half way
    const gates: Record<string, () => void> = {}
    const gate = (name: string): Promise<void> =>
      new Promise((resolve) => {
        gates[name] = resolve
      })
    const appRead = gate('app')
    const declarations = gate('declarations')
    const runs = gate('runs')
    await page.route(
      (url) => url.pathname.endsWith('/app') && url.searchParams.get('variant') === 'low_reference',
      async (route) => {
        await appRead
        await route.continue()
      },
    )
    await page.route(
      (url) =>
        url.pathname.includes('/panels/') &&
        !url.pathname.endsWith('/data') &&
        url.searchParams.get('variant') === 'low_reference',
      async (route) => {
        await declarations
        await route.continue()
      },
    )
    await page.route('**/simulate', async (route) => {
      const sent = route.request().postDataJSON() as Record<string, unknown>
      if (sent.variant === 'low_reference') {
        await runs
      }
      await route.continue()
    })
    const app = await openPage(page, 'hctz_variants', 'patient')
    const cells = (): Promise<string> =>
      app
        .locator('.cell')
        .evaluateAll((all) =>
          all.map((one) => JSON.stringify(one.getBoundingClientRect().toJSON())).join('|'),
        )
    // every box of the page above the footer, which a caption must not move
    const boxes = async (): Promise<string> =>
      `${await cells()}|${await app.evaluate((element) =>
        ['.bar', '.knobs', '.grid', '.variant', '.switch-caption']
          .map((one) =>
            JSON.stringify(
              element.shadowRoot?.querySelector(one)?.getBoundingClientRect().toJSON(),
            ),
          )
          .join('|'),
      )}`
    const before = await boxes()
    const first = await curvesOf(app)
    const caption = app.locator('.variant .caption')
    const line = app.locator('.settings [part=settings-run]')
    await expect(caption).toHaveText('')
    const provenance = await line.textContent()
    await app.locator('.variant-select').selectOption({ label: 'reference 90 ml/min' })
    // the app of the variant is read: the figures before stay, dimmed, inert
    // and hidden from a reader, under the caption which names the variant
    await expect(caption).toHaveText('Switching to reference 90 ml/min …')
    for (const one of await app.locator('sbmlsim-panel').all()) {
      await expect(one).toHaveAttribute('inert', '')
      await expect(one).toHaveAttribute('aria-hidden', 'true')
    }
    expect(await curvesOf(app)).toEqual(first)
    expect(await boxes()).toBe(before)
    // the provenance of the figures before stays, dimmed as they are
    await expect(line).toHaveText(provenance ?? '')
    await expect(line).toHaveClass(/held/)
    gates.app?.()
    // the app of the variant names the heads of its panels, which the cards
    // show at once, while the panels still read their declarations
    await expect(app.locator('sbmlsim-panel .title')).toHaveText([
      'Plasma concentration of a patient (reference 90 ml/min)',
      'Urinary excretion of a patient (reference 90 ml/min)',
    ])
    // the table of the parameters under the plasma is held with its figure, so
    // the cards keep their height
    await expect(app.locator('sbmlsim-panel').nth(0).locator('table.pk.held')).toBeAttached()
    expect(await boxes()).toBe(before)
    gates.declarations?.()
    // the panels read their declarations of the variant and hold the figures
    // before until their runs answer
    await expect(app.locator('sbmlsim-panel .title').first()).toHaveText(
      'Plasma concentration of a patient (reference 90 ml/min)',
    )
    for (const one of await app.locator('sbmlsim-panel').all()) {
      await expect(one.locator('.held svg path').first()).toBeAttached()
      await expect(one.locator('.plot')).toHaveCount(0)
      await expect(one).not.toHaveAttribute('inert')
    }
    await expect(caption).toHaveText('Switching to reference 90 ml/min …')
    expect(await boxes()).toBe(before)
    await expect(line).toHaveClass(/held/)
    gates.runs?.()
    await expect(app.locator('sbmlsim-panel .held')).toHaveCount(0)
    await expect(
      app.locator('sbmlsim-panel').nth(0).locator('.plot svg path').first(),
    ).toBeVisible()
    await expect(
      app.locator('sbmlsim-panel').nth(1).locator('.plot svg path').first(),
    ).toBeVisible()
    await expect(caption).toHaveText('')
    expect(await boxes()).toBe(before)
    await expect(line).not.toHaveClass(/held/)
  })

  test('keeps the height of a panel alone while it is switched to another variant', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 900 })
    let release: (() => void) | null = null
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route(
      (url) =>
        url.pathname.includes('/panels/') && url.searchParams.get('variant') === 'low_reference',
      async (route) => {
        await held
        await route.continue()
      },
    )
    await page.goto('/demo/plain.html')
    await page.evaluate(() => {
      document.querySelector('sbmlsim-panel')?.remove()
      const one = document.createElement('sbmlsim-panel')
      for (const [name, value] of Object.entries({
        endpoint: '',
        model: 'hctz_variants',
        panel: 'patient_plasma',
        variant: 'default',
        auto: '',
      })) {
        one.setAttribute(name, value)
      }
      document.body.append(one)
    })
    const alone = page.locator('sbmlsim-panel')
    await expect(alone.locator('.plot svg path').first()).toBeVisible()
    // the height of the panel on every frame from the switch until its new figure
    await page.evaluate(() => {
      const panel = document.querySelector('sbmlsim-panel')
      const heights: number[] = []
      ;(window as unknown as { heights: number[] }).heights = heights
      const tick = (): void => {
        heights.push(panel?.getBoundingClientRect().height ?? 0)
        if (heights.length < 2000) {
          requestAnimationFrame(tick)
        }
      }
      requestAnimationFrame(tick)
      panel?.setAttribute('variant', 'low_reference')
    })
    await page.waitForTimeout(500)
    // the head, the controls and the provenance of the variant before stay
    await expect(alone.locator('.held svg path').first()).toBeAttached()
    await expect(alone.locator('.provenance.held')).toHaveCount(1)
    ;(release as unknown as () => void)()
    await expect(alone.locator('.plot svg path').first()).toBeVisible()
    await page.waitForTimeout(300)
    const heights = await page.evaluate(() => (window as unknown as { heights: number[] }).heights)
    expect(heights.length).toBeGreaterThan(10)
    expect(new Set(heights).size).toBe(1)
  })

  test('switches the declaration on screen with the variant', async ({ page }) => {
    const app = await openPage(page, 'hctz_variants', 'patient')
    const titles = app.locator('sbmlsim-panel .title')
    await expect(titles).toHaveText([
      'Plasma concentration of a patient',
      'Urinary excretion of a patient',
    ])
    // a clearance below both references, so the two derive other renal functions
    await app.locator('#scenario').selectOption({ label: 'moderate impairment, 25 mg' })
    await expect(app.locator('#knob-crcl')).toHaveValue('45')
    await expect(app.locator('sbmlsim-panel').nth(0)).toHaveAttribute(
      'values',
      '{"crcl":45,"dose":25}',
    )
    await expect.poll(async () => (await curvesOf(app))[0]).not.toBe('')
    const first = await curvesOf(app)
    await app.locator('.variant-select').selectOption({ label: 'reference 90 ml/min' })
    await expect(titles).toHaveText([
      'Plasma concentration of a patient (reference 90 ml/min)',
      'Urinary excretion of a patient (reference 90 ml/min)',
    ])
    // the heads of the cards are the ones of that variant, and the knobs keep
    // the values which are values of the knobs of that variant
    await expect(app.locator('.reserve-title')).toHaveText([
      'Plasma concentration of a patient (reference 90 ml/min)',
      'Urinary excretion of a patient (reference 90 ml/min)',
    ])
    await expect(app.locator('#knob-crcl')).toHaveValue('45')
    await expect.poll(async () => (await curvesOf(app))[0]).not.toBe('')
    await expect.poll(async () => (await curvesOf(app))[0]).not.toBe(first[0])
    // and back, to the declaration and the curves of the first variant
    await app.locator('.variant-select').selectOption({ label: 'reference 110 ml/min' })
    await expect(titles).toHaveText([
      'Plasma concentration of a patient',
      'Urinary excretion of a patient',
    ])
    await expect.poll(async () => (await curvesOf(app))[0]).toBe(first[0])
  })
})

<script setup lang="ts">
/*
 * `<sbmlsim-app>`: the shell of the app of a model, in any HTML page.
 *
 * A model app is configuration and not code: the element reads the `app/1`
 * declaration of the model, once per variant a reader chooses, and draws its title, the navigation of its
 * pages, the switcher of its variants, the controls of the knobs the panels of
 * a page share, a grid of `<sbmlsim-panel>` elements of the page which is shown
 * and a provenance footer. That is all it does. It owns no simulation logic: it
 * reads the app and nothing else, never simulates and never reads into the
 * shadow root of a panel, which it lays out on the rows of its grid through the
 * part the panel exposes and nothing more, so what a panel shows, and how it
 * fails, is the element of the panel alone.
 *
 * It has the shadow root, the tokens and the typography of the panel
 * (`SbmlsimPanel.ce.vue` has the reasons, and `theme.css` the table): it
 * declares no colour of its own, so a host which sets a `--sbmlsim-*` token
 * moves the shell and its panels together. Unlike a panel, which is a figure
 * in the prose of a page, the shell is a page level region with a title, a
 * navigation, a grid and a footer, so it paints its own surface (`--_bg`, which
 * is dark under `theme="dark"` and on a page which declares a dark
 * `color-scheme`) and
 * its text is read against that surface and not against whatever page it sits
 * in; the text never inherits the colour of the page.
 *
 * ## The grid
 *
 * The grid has as many columns as fit panels of at least 480px, and a track
 * which would stay empty collapses, so a lone panel takes the row: two columns
 * from about 976px of the width of the shell, one below it, which is also the
 * one column of a phone. The width is the one of the shell and not of the
 * window, so an app in a column of a page is as narrow as its column. A page of
 * small panels (`AppPage.size`, many readouts side by side) has columns of at
 * least 280px, four in the width of the shell, and every panel of it draws its
 * figure small (`size` of the panel).
 *
 * The cards of a row share the rows of the grid: a card spans three, the head,
 * the body and the foot of its panel, and lays its panel out on them as a
 * subgrid, through the shadow root of the panel (`::part(panel)`). Two panels
 * side by side whose titles take other numbers of lines, or of which one has an
 * error line under its plot, draw their plots at one height; a panel alone in
 * a page is a column of its own and is laid out as it always is.
 *
 * The head of a card is reserved before its panel has read its declaration:
 * the app carries the title and the subtitle of every panel of a page
 * (`heads`), and each card holds a copy of the head of its panel which is laid
 * out and never drawn, in the fonts, the line height and the gap of the head
 * of the panel and at the width of the card, so the browser wraps it into the
 * lines the panel's head will take and the head row of the grid is as tall as
 * the tallest head of the row from the first frame. The panel reserves the
 * height of its figure from its width itself, and the foot row holds one line
 * of the provenance, so nothing of a page moves while its panels load.
 *
 * ## What happens to a page
 *
 * The declaration is read once per variant, and a switch of the
 * page, which is the attribute `page` (the id of a page, the first page for one
 * which is missing or unknown), only swaps which panels are in the grid. The
 * panels of the page which is shown are mounted with `auto`, so they start
 * themselves, and the panels of the page which is left are frozen
 * (`freeze()`, which stops their requests) and removed: the DOM holds the
 * panels of one page and never of every page. A panel is therefore created
 * again when its page is returned to, with the knobs at the values of its
 * declaration and not at the ones the reader left them at, and it asks the
 * endpoint for its declaration and its first grid again, which the endpoint
 * answers from its cache of the simulations; the navigation, the title and the
 * footer stay where they are. A reader's switch of the page is announced to a
 * screen reader in a polite live region and to the page with `sbmlsim-page`,
 * whose `detail` is `{ page }`, the id of the page; the page can give its pages
 * addresses with it and answer the back button by setting `page` again.
 * The event is for the reader's switch, not for the attribute being set from
 * outside, which the page which set it knows.
 *
 * An app with the attribute `address` does that itself (`address.ts`): it opens
 * on the page the query of the address of its document names (`?page=<id>`),
 * which wins over the attribute `page`, and keeps the value of `page` there
 * whenever it changes, rewriting the address in place (`history.replaceState`)
 * and so adding no entry to the history. An unknown id opens the first page, as
 * an unknown `page` does, and an app in an iframe rewrites the address of its
 * frame alone, so a page which embeds one app twice opens each on its own page.
 *
 * ## The knobs a page shares
 *
 * A knob id which more than one panel of the page declares is one knob of the
 * page: the shell draws one control of it above the grid and every panel which
 * declares it is set from that control, so every plot of the page is of the
 * state the controls show; a panel whose run failed says that it cannot draw
 * that state rather than draw another one. A knob id one panel of the page
 * declares stays in that panel. Its control is `KnobControl.ce.vue`, the
 * control the panel would have drawn, described for a screen reader by the
 * titles of the panels it sets (`aria-describedby`).
 *
 * Which knobs those are is stated by the service in the app (`shared`): it
 * works them out of the panels of each page when it starts, refuses a page two
 * of whose panels declare one id differently, and hands the shell each shared
 * knob with its declaration and the panels it sets. The shell reads no
 * declaration of a panel, so a panel which cannot be read changes nothing of
 * the controls of its page, and the panels are placed with the app. The
 * controls are listed in the order the first panel which declares one lists
 * them, start at the declared default, start there again whenever the page is
 * shown, as the knobs of its panels do; the Reset of the page puts them back
 * with the rest of the card.
 *
 * Every panel a shared knob sets gets the attribute `values`, a JSON object of
 * exactly the shared knobs which set it, written again on every movement of a
 * control (`input` and `change` alike); a panel takes it as the release of its
 * own control, so the knob its grid covers is read out of the grid while it is
 * dragged and any other one costs one run. A panel no shared knob sets gets no
 * `values`, so a movement of a shared knob changes nothing of it.
 *
 * ## The variant
 *
 * An app with more than one variant has a switcher, a select with the variants
 * in the order of the declaration, the first one chosen. The chosen variant is
 * the attribute `variant` of every panel of the page, which simulates it, and
 * stays chosen while the page changes. An app of one variant or none has no
 * switcher, and its panels simulate the variant their declaration names.
 *
 * The declarations of the panels may differ by the variant, and so may what
 * the app derives from them: the shell reads the app again in the variant a
 * reader switches to (`switchTo`). While it does, the panels keep the figures
 * of the variant before, dimmed, inert and hidden from a screen reader, under a
 * caption beside the switcher which names the variant they are switched to; then it draws the
 * controls, the scenarios and the heads of that variant and gives every panel
 * the variant and the values of the shared knobs at once, a value kept where
 * the knob of that variant takes it (`adopt`), and each panel holds its figure
 * of the variant before, dimmed, until it draws one of the new variant
 * (`awaiting`). The app names the variant it answers (`variant`): the first one
 * the shell reads is the variant the switcher starts at, every app is kept by
 * its variant, and an app of another variant than the one asked for is a body
 * which is no app.
 *
 * ## The scenarios of a page
 *
 * A page may name scenarios, states of its shared knobs such as example
 * patients: a select of them above the shared controls sets every knob a
 * scenario names in one state and shows the scenario the knobs are at, or the
 * entry `custom`, which cannot be picked (`ScenarioControl.ce.vue`).
 *
 * ## The scan of a page
 *
 * A page may declare the knobs a reader scans (`scan`, `AppPage.scan`), each a knob of the page
 * with the values it runs over. Its card of settings has the control of the scan
 * (`ScanControl.ce.vue`): a select of the knob which is scanned, `none` without (or the scan the
 * page declares `on`), and the legend of its values, a chip per value in the colour every panel
 * draws it in, which a reader switches off and on again. While a scan is on, every panel and map
 * of the page gets the attribute `scan` (`scan.ts`): the knob, the values which are on, the
 * position of each on the colour ramp among all values of the scan, so a colour is one value on
 * the whole page whatever is switched off, and the text it is read by. A panel which declares the
 * knob draws every curve once per value, as one request of a grid of the values, and the panels
 * which run one simulation share one run of the scan in the endpoint. Every other knob stays
 * live: a change of a control runs the scan again. The control of the scanned knob itself takes
 * no movement while it is scanned, a page draws no band (the draws are idle) and freezes no run.
 * A map panel and a live figure show one state at a time: the maps show the value the select of
 * the card names (`maps at`, the first value on without), coloured on one scale over every value,
 * and the curves of a zone draw every value; a live figure is drawn at that value as well, which
 * is the value of the scanned knob in its attribute `values`. A switch of the page starts the scan
 * the page declares again, and so does the Reset of the page.
 *
 * ## The footer
 *
 * The citation, the DOI and the licenses of the declaration. The versions which
 * simulated are named in the information view, as a note in the body font of
 * its secondary text under the facts of the declaration: the shell listens to
 * `sbmlsim-result` of its panels, which carries the provenance of every
 * successful simulation, keeps the latest one of each panel, and names the
 * version of sbmlsim, the engine and the short hash of the model of those
 * answers, so the line says what the page shows and not what the service
 * happens to run, and it does not grow with the moves of a knob. The footer
 * does not repeat that line: it would appear under the citation with the first
 * run and say again what the run lines and the page around the app say. An app
 * which declares no citation, DOI and license draws no provenance footer.
 *
 * ## The footer of the lab
 *
 * Every app ends in it, after what the page slots in below the app (`footer`),
 * on every page, the information and a failure included: the disclaimer and one
 * line of what the app is built with, sbmlsim-web at the release of the build
 * (`__SBMLSIM_WEB_VERSION__`, which `vite.config.ts` reads from `package.json`)
 * and sbmlsim, whose service and bundles write every app the element reads,
 * with its repository and license, and of the lab which develops it. The page
 * names its app in the slots of that line, `footer-app` before it,
 * `footer-libraries` after the libraries of every app, `footer-repository`,
 * `footer-license` and `footer-copyright` in place of the ones of sbmlsim-web,
 * so the line of the lab stays whole whatever the page adds.
 *
 * ## A failure
 *
 * An endpoint which cannot be reached, a model which has no app, or a body
 * which is no app leave the element with one line in the voice of the panel
 * (`FAILURE_MESSAGES`), which names no url, no host and no status, and with no
 * navigation, no grid and no footer: an app which cannot be read has nothing
 * to frame. `sbmlsim-error` is dispatched as the panel does it.
 */

import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useHost,
  useTemplateRef,
  watch,
} from 'vue'
import type { PropType } from 'vue'

import { keepPageInAddress, pageOfAddress } from './address'
import {
  DEFAULT_TIMEOUT,
  PanelClient,
  PanelRequestError,
  failureDetail,
  failureKind,
  failureReason,
  failureText,
} from './client'
import type { FailureKind } from './client'
import type { AppFigure } from './contract'
import { figureOf, kindOf, showsFigure, shownPanels as shownOf } from './contract'
import type {
  AppDeclaration,
  AppPage,
  PanelAxis,
  PanelSummary,
  Provenance,
  Scenario,
  SharedKnob,
} from './contract'
import KnobControl from './KnobControl.ce.vue'
import { iconGutter } from './icons'
import { cardLevels } from './columns'
import { tabReveal, tabStep, tabWindow } from './geometry'
import WrappedText from './WrappedText.ce.vue'
import ResetButton from './ResetButton.ce.vue'
import ScanControl from './ScanControl.ce.vue'
import ScenarioControl from './ScenarioControl.ce.vue'
import { rowOrder } from './order'
import { scanLabel, scanState, scanText } from './scan'
import type { ScanChoice, ScanState } from './scan'
import {
  drawableKnob,
  drivesText,
  keepControlKeys,
  knobLabel,
  knobValueText,
  ownValue,
  sameValue,
  snapValue,
  validValue,
} from './knob'
import { FROZEN_RUNS, frozenDash, shareColour } from './plot'
import {
  placedFigureTag,
  placedLiveTag,
  placedMapTag,
  placedPanelTag,
  placedPopulationTag,
} from './tags'
import { allowZoom } from './viewport'

/** Which values of the design tokens the element asks for. */
type ThemeName = 'auto' | 'light' | 'dark'

/** The smallest level a heading of HTML has. */
const LEAST_HEADING = 1
/** The largest level a heading of HTML has. */
const MOST_HEADING = 6
/** The characters of the hash of a model the footer shows. */
const HASH_LENGTH = 8
/** The release of sbmlsim-web the element is built from, which the build writes in (`vite.config.ts`). */
const VERSION = __SBMLSIM_WEB_VERSION__
/** The repository of sbmlsim-web, which the footer of the lab links when the page names none. */
const REPOSITORY_URL = 'https://github.com/matthiaskoenig/sbmlsim-web'
/** The documentation of sbmlsim-web. */
const DOCS_URL = 'https://matthiaskoenig.github.io/sbmlsim-web/'
/** The notes of the release the element is built from. */
const RELEASE_URL = `${REPOSITORY_URL}/releases/tag/v${VERSION}`
/** The documentation of sbmlsim, whose service and bundles write every app the element reads. */
const SBMLSIM_URL = 'https://matthiaskoenig.github.io/sbmlsim/'
/** The website of the lab which develops sbmlsim-web. */
const LAB_URL = 'https://livermetabolism.com'
/** What the footer of the lab says of every app, whatever the page adds. */
const DISCLAIMER = 'A research tool, provided as is.'
/** The separator of the parts of a line of the card and of the information, see `separatedParts`. */
const SEPARATOR = ' · '
/** The digits of the seconds of the last run. */
const RUN_DIGITS = 3
/** The doi resolver a doi is linked to. */
const DOI_RESOLVER = 'https://doi.org/'
/** What a doi may be written with in front of its number. */
const DOI_PREFIX = /^https?:\/\/(?:dx\.)?doi\.org\//i
/** What the line of a switch of the variant which failed says after the failure. */
const SWITCH_MESSAGE = 'The panels of the variant shown cannot be drawn.'
/** The label of the select of the scenarios of a page, which are examples of its knobs. */
const SCENARIO_LABEL = 'Example'
/** The value of `page` which shows the information of the app, unless a page of the app has that id. */
const INFORMATION_PAGE = 'information'
/** The label of the information tab, the last entry of the tab row. */
const INFORMATION_LABEL = 'Information'
/** What the button which undoes the panels a reader picked from the drawing says it does. */
const CLEAR_TITLE = 'Show the panels the page starts with'
/**
 * What the settings card of a page which draws the figure of its model says while it shows no
 * panel: its controls act on curves, and there is none before a reader picks a part of the figure.
 */
const PICK_HINT = 'Select a part of the figure to see its curves.'
/** What the control which freezes the curves of the page says. */
const FREEZE_LABEL = 'Freeze'
/** The title of the control of a shared knob while the page scans it. */
const SCANNED_TITLE = 'The page scans this knob; switch the scan off to set it.'
/** What it says it does. */
const FREEZE_TITLE =
  'Keep the curves as they are now, so the ones of the next state of the knobs are read against them'
/**
 * What a scan leaves out, which the draws and the Freeze say as their titles while a scan is on
 * and the live region says when one is switched on.
 */
const SCAN_NOTE = 'No bands and no frozen runs while a scan is on.'
/** What the draws field says it does. */
const DRAWS_TITLE =
  'The draws of the uncertainty of every plot, 0 is no band; empty goes back to the attribute'
/** What the control which drops every frozen run says it does. */
const THAW_TITLE = 'Drop the runs which are kept'
/** The separator of the knobs in the text of a frozen run, which no label of a stop carries. */
const STATE_SEPARATOR = ' · '

const props = defineProps({
  /** The endpoint of the service, empty is the origin of the page. */
  endpoint: { type: String, default: '' },
  /** The id of the model, as the endpoint serves it. */
  model: { type: String, default: '' },
  /** The id of the page which is shown, the first page of the app without. */
  page: { type: String, default: '' },
  /**
   * Whether the page is in the address of the document: the app opens on the page the query
   * names (`?page=<id>`) and keeps the page shown there, without an entry of the history.
   */
  address: { type: Boolean, default: false },
  /**
   * The ids of the panels of the page which are shown, comma separated; absent for the panels
   * the page declares as shown. The shell writes it when a reader clicks the figure and the
   * page may set it, as it may set `page`; an empty value is a page with no panel shown.
   */
  selection: { type: String, default: undefined },
  /** Which values of the tokens are used: `auto` (the default), `light` or `dark`. */
  theme: { type: String as PropType<ThemeName>, default: 'auto' },
  /**
   * The draws of the uncertainty every panel of the page asks for, absent for
   * the number each of them declares; it is passed on as it is given, so `0`
   * is a page without a band and a page of a model which declares no
   * uncertainty draws none whatever it says.
   *
   * It is one attribute of the app and not one per panel, so a control of the
   * page moves the bands of its figures together.
   */
  draws: { type: Number, default: undefined },
  /** The milliseconds one request is given before it is stopped. */
  timeout: { type: Number, default: DEFAULT_TIMEOUT },
  /**
   * The level the title of the app is drawn at, 1 by default; its panels are
   * drawn one level below it, so a page which embeds the app under a heading of
   * its own writes the level below that.
   */
  headingLevel: { type: Number, default: 1 },
})

const host = useHost()
const grid = useTemplateRef<HTMLElement>('grid')

/** The app, `null` until it arrived and where it could not be read. */
const app = shallowRef<AppDeclaration | null>(null)
/** What went wrong, `null` while nothing did. */
const failure = ref<FailureKind | null>(null)
/** The reason the endpoint gave for `failure`, `null` for none (`plainReason`). */
const failedReason = ref<string | null>(null)
/** The id of the variant the reader chose, empty where the app has none. */
const chosen = ref('')
/**
 * The id of the variant the app which is drawn was read in: the variant its
 * panels simulate and its controls, its scenarios and its heads are of. It is
 * the chosen one once the app of that variant has been read.
 */
const shownVariant = ref('')
/** Whether the app of the chosen variant is being read, or could not be, and the panels are not drawn. */
const switching = ref(false)
/** What went wrong reading the app of the chosen variant, `null` while nothing did. */
const switchFailure = ref<FailureKind | null>(null)
/** The reason the endpoint gave for `switchFailure`, `null` for none (`plainReason`). */
const switchReason = ref<string | null>(null)
/**
 * The panels of the page which have not drawn the variant the app was switched
 * to yet, by their id: each draws the figure of the variant before, dimmed,
 * until it draws its first of the new one or fails, and the caption of the
 * switch stays over the grid until none is left.
 */
const awaiting = ref<ReadonlySet<string>>(new Set())
/** The apps of the variants which were read, by the id of the variant, for a reader who switches back. */
const read = new Map<string, AppDeclaration>()
/** The provenance of the latest answer of each panel of the page, by the id of the panel. */
const answers = ref<Record<string, Provenance>>({})
/** The scale of the y axis the reader set for every plot of the page, `undefined` while no one did. */
const logAll = ref<boolean | undefined>(undefined)
/** The draws the reader set for every plot of the page, `undefined` while the attribute `draws` rules. */
const drawsAll = ref<number | undefined>(undefined)
/** The scale of the y axis of every panel, by the id of the panel, as the panels announce it. */
const scales = ref<Record<string, boolean>>({})
/**
 * Whether every panel draws what its declaration states, by the id of the panel, as the panels
 * announce it (`pristine` of `sbmlsim-resettable`): what the reset of the page puts back.
 */
const pristines = ref<Record<string, boolean>>({})
/**
 * The draws the latest run of every panel was asked for (`ran`) and the most its endpoint holds
 * (`max`, `0` for a model without uncertainty, absent from a panel which does not say), by the id
 * of the panel.
 */
const used = ref<Record<string, { ran: number; max: number | undefined }>>({})
/** The id of the page which was shown last, which the information view keeps on screen under it. */
const lastPage = ref('')
/** What the live region says, the page which was switched to; empty until a reader switches. */
const announced = ref('')

/** The controller of the request of the app, so a superseded one is dropped. */
let flight: AbortController | null = null
/** The controller of the request of the app of a variant, so a superseded switch is dropped. */
let switchFlight: AbortController | null = null

/** The value of every knob the panels of the page share, by its id. */
const shared = ref<Record<string, number>>({})

/** The knob of the scan of the page which is on, empty for none. */
const scanKnob = ref('')
/** The values of every scan of the page which a reader switched off, by the knob id. */
const scanOff = ref<Record<string, number[]>>({})
/** The value of the scan the maps and the live figures show, `null` for the first one on. */
const scanShown = ref<number | null>(null)

/** The page which is shown: the one `page` names, else the first one. */
const current = computed<AppPage | null>(() => {
  const pages = app.value?.pages ?? []
  const named = pages.find((one) => one.id === props.page)
  if (named !== undefined) {
    return named
  }
  // the information is a value of `page` and no page of its own: the page which was shown
  // before it stays the current one, so a switch to it and back moves nothing
  return (
    (props.page === INFORMATION_PAGE
      ? pages.find((one) => one.id === lastPage.value)
      : undefined) ??
    pages[0] ??
    null
  )
})

/** Whether the information tab is shown in place of the panels of the page. */
const information = computed<boolean>(
  () =>
    props.page === INFORMATION_PAGE &&
    !(app.value?.pages ?? []).some((one) => one.id === props.page),
)

watch(
  () => current.value?.id,
  (id) => {
    if (id !== undefined && !information.value) {
      lastPage.value = id
    }
  },
  { immediate: true },
)

/**
 * The row of the tabs, one row which shows every tab where it can and scrolls where it cannot.
 *
 * The tabs never wrap onto a second row, which reads as a second row of pages under the first,
 * and their titles never break onto a second line of their tab, which made a row of titles of
 * one and of two lines, uneven on a phone (0.14.3): every tab is one line of the same height and
 * padding. Where they are wider than the app, the row scrolls sideways (`navScroll`) between a
 * button at either end of it, which steps it by whole tabs and is drawn as one with nothing to do
 * where no tab lies beyond its end (`navMore`). The row comes to rest only where a tab begins at
 * its start, whether a button, a finger or the wheel scrolled it (`tabStops`, a snap of every
 * tab, with room after the last one, `navRoom`), and only the tabs wholly in view are drawn
 * (`navCut`): a
 * title is shown whole or not at all, and never as cut text. The current tab is scrolled into
 * view whenever the page changes and whenever the row is laid out again, after a resize, and so is
 * a tab the keyboard moves to.
 */
const nav = useTemplateRef<HTMLElement>('nav')
/** Whether tabs lie beyond the start and beyond the end of the row of the tabs. */
const navMore = ref({ start: false, end: false })
/** Whether the row of the tabs scrolls, with a button at either end which steps it. */
const navScroll = ref(false)
/** The px of the view of a row which scrolls hidden at its start and its end, the tabs it cuts. */
const navCut = ref({ start: 0, end: 0 })
/**
 * The room after the last tab of a row which scrolls, in px: enough for the last view of whole
 * tabs to begin at the start of the row as every other view does, so the row always shows its
 * tabs from its start and leaves what is free at its end.
 */
const navRoom = ref(0)
/** The px of a scroll within which an edge counts as reached, the fraction of a scaled screen. */
const NAV_EDGE = 1

/** The tabs of the row, in px of the content of the row which scrolls, from its start. */
function navTabs(row: HTMLElement): { left: number; right: number }[] {
  const origin = row.getBoundingClientRect().left + row.clientLeft - row.scrollLeft
  return [...row.querySelectorAll<HTMLElement>('.tab')].map((one) => {
    const box = one.getBoundingClientRect()
    return { left: box.left - origin, right: box.right - origin }
  })
}

/** Read whether the row of the tabs goes on beyond either of its edges, and which tabs it cuts. */
function measureNav(): void {
  const row = nav.value
  const start = row !== null && row.scrollLeft > NAV_EDGE
  const end = row !== null && row.scrollLeft + row.clientWidth < row.scrollWidth - NAV_EDGE
  if (start !== navMore.value.start || end !== navMore.value.end) {
    navMore.value = { start, end }
  }
  const cut =
    row !== null && navScroll.value
      ? tabWindow(navTabs(row), row.scrollLeft, row.clientWidth)
      : { start: 0, end: 0 }
  if (cut.start !== navCut.value.start || cut.end !== navCut.value.end) {
    navCut.value = cut
  }
}

/**
 * Lay the row of the tabs out: the titles on one line, in a row which scrolls between its two
 * buttons where they do not fit.
 *
 * The row is measured in one pass of layout, before anything is painted, and the class is left as
 * the binding of the template says, so a render of Vue keeps it. The buttons are drawn only where
 * the row scrolls, so it is measured without them.
 */
function fitNav(): void {
  const row = nav.value
  const bar = row?.parentElement ?? null
  if (row === null || bar === null) {
    return
  }
  bar.classList.remove('scrolls')
  const scroll = row.scrollWidth > row.clientWidth + NAV_EDGE
  bar.classList.toggle('scrolls', scroll)
  navScroll.value = scroll
  let room = 0
  if (scroll) {
    const tabs = navTabs(row)
    const end = tabs.at(-1)?.right ?? 0
    const width = row.clientWidth
    const last = tabs.find((one) => end - one.left <= width + NAV_EDGE)
    const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0
    room = last === undefined ? 0 : Math.max(0, width - (end - last.left) - gap)
  }
  // set at once as well, so the end of the row is where it is before the next render
  row.style.setProperty('--_nav-room', `${String(room)}px`)
  navRoom.value = room
  // a row laid out again, e.g. narrower after a resize, keeps the current tab in view
  revealTab(undefined, true)
  measureNav()
}

/** The most the row of the tabs scrolls. */
function navMax(row: HTMLElement): number {
  return Math.max(0, row.scrollWidth - row.clientWidth)
}

/**
 * Scroll a tab wholly into view, at a stop of the row (`tabReveal`): smoothly where a reader moves
 * to it and motion is not reduced (the `scroll-behavior` of the row), at once where the row was
 * laid out again, after a resize, whose smooth scroll would trail the frames of the resize.
 *
 * @param tab the tab, the current one where none is given
 * @param instant whether the row jumps to the tab rather than scroll to it
 */
function revealTab(tab?: HTMLElement, instant = false): void {
  const row = nav.value
  const one = tab ?? row?.querySelector<HTMLElement>('.tab[aria-current=page]') ?? null
  if (row === null || one === null || !navScroll.value) {
    return
  }
  const index = [...row.querySelectorAll('.tab')].indexOf(one)
  const left = tabReveal(navTabs(row), index, row.scrollLeft, row.clientWidth, navMax(row))
  if (Math.abs(left - row.scrollLeft) > NAV_EDGE) {
    row.scrollTo(instant ? { left, behavior: 'instant' } : { left })
  }
}

/**
 * Take a tab the keyboard moved to, which the browser scrolls into the row anywhere.
 *
 * @param event the `focusin` of the row
 */
function onNavFocus(event: FocusEvent): void {
  if (event.target instanceof HTMLElement && event.target.classList.contains('tab')) {
    revealTab(event.target)
  }
}

/**
 * Step the row of the tabs by a view of whole tabs (`tabStep`), towards its end or its start.
 *
 * @param forward whether the step goes towards the end of the row
 */
function stepNav(forward: boolean): void {
  const row = nav.value
  if (row === null) {
    return
  }
  const left = tabStep(navTabs(row), row.scrollLeft, row.clientWidth, navMax(row), forward)
  if (Math.abs(left - row.scrollLeft) > NAV_EDGE) {
    row.scrollTo({ left })
  }
}

// the row and its tabs are observed, so a resize of the app and a font which arrives late,
// which widens the tabs and not the row, both lay it out again; in the next frame, since a
// layout which breaks the titles resizes the tabs it observes
watch(
  [nav, () => app.value?.pages],
  ([row], _, onCleanup) => {
    if (row === null) {
      return
    }
    fitNav()
    if (!('ResizeObserver' in globalThis)) {
      return
    }
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fitNav)
    })
    observer.observe(row)
    for (const tab of row.querySelectorAll('.tab')) {
      observer.observe(tab)
    }
    onCleanup(() => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    })
  },
  { flush: 'post' },
)

watch(
  [nav, () => current.value?.id, information],
  () => {
    revealTab()
    measureNav()
  },
  { flush: 'post' },
)

/** The variants the reader switches between, empty for an app which has fewer than two. */
const variants = computed(() => {
  const all = app.value?.variants ?? []
  return all.length > 1 ? all : []
})

/**
 * The variant the panels simulate, empty for the one their declaration names:
 * the variant of the app which is drawn, so a panel reads its declaration in
 * the variant its controls are of, and never in one whose app is still read.
 */
const variantOfPanels = computed<string>(() =>
  variants.value.length > 0 ? shownVariant.value : '',
)

/**
 * The knobs the panels of the page share, as the service states them in the
 * app: the ids more than one of its panels declares, each with its declaration
 * and the panels it sets, in the order the first panel which declares one
 * lists them.
 */
const sharedKnobs = computed<SharedKnob[]>(() => {
  const page = current.value
  // a knob whose control cannot be built is left out, as a panel leaves it out
  // of its own controls (`drawableKnob`), and the rest of the page is drawn; a
  // population panel owns its knobs, so it is no panel a shared knob sets,
  // which a service never names, and a knob of populations alone is none
  return page === null
    ? []
    : (app.value?.shared[page.id] ?? []).flatMap((one) => {
        const panels = one.panels.filter(
          (panel) => kindOf(heads.value.get(panel.id)) !== 'population',
        )
        return drawableKnob(one.knob) && panels.length > 0 ? [{ ...one, panels }] : []
      })
})

/**
 * The scans of the page with the knob each scans, as the page shares it: a scan of a knob the
 * page does not share, which the service refuses, or whose control cannot be drawn is left out.
 */
const pageScans = computed<ScanChoice[]>(() =>
  (current.value?.scan ?? []).flatMap((one) => {
    const knob = sharedKnobs.value.find((shared) => shared.knob.id === one.knob)?.knob
    return knob === undefined || one.values.length === 0
      ? []
      : [{ knob, values: one.values, labels: one.values.map((value) => scanLabel(knob, value)) }]
  }),
)

/** The ids of the knobs the page may scan, which draw a scan button. */
const scannable = computed<Set<string>>(() => new Set(pageScans.value.map((one) => one.knob.id)))

/**
 * Get the marks the slider of a knob draws while the page scans it: the values of the scan which
 * are on, each in the colour every panel draws it in.
 *
 * @param id the id of the knob
 * @returns the marks, none for a knob which is not scanned
 */
function marksOf(id: string): { value: number; colour: string }[] {
  const scan = activeScan.value
  if (scan?.knob !== id) {
    return []
  }
  return scan.values.map((value, index) => ({
    value,
    colour: shareColour(scan.shares[index] ?? 0),
  }))
}

/**
 * Take a press of the scan button of a knob, in the card or in a region of the drawing: the scan
 * of the knob on, off where it is on, and the scan of another knob off, one scan at a time.
 *
 * @param id the id of the knob
 */
function toggleScan(id: string): void {
  pickScan(scanKnob.value === id ? '' : id)
}

/**
 * Take a press of the scan button of a knob in a region of the drawing.
 *
 * @param event the `sbmlsim-figure-scan` of the figure
 */
function scanFromFigure(event: Event): void {
  const knob = (event as CustomEvent<{ knob: string }>).detail.knob
  if (typeof knob === 'string' && scannable.value.has(knob)) {
    toggleScan(knob)
  }
}

/** The scan a page declares it opens with, empty for none. */
const declaredScan = computed<string>(() => {
  const on = (current.value?.scan ?? []).find((one) => one.on === true)?.knob ?? ''
  return pageScans.value.some((one) => one.knob.id === on) ? on : ''
})

/** The scan which is on as the panels are given it, `null` while none is. */
const activeScan = computed<ScanState | null>(() => {
  const choice = pageScans.value.find((one) => one.knob.id === scanKnob.value)
  if (choice === undefined) {
    return null
  }
  const off = new Set(scanOff.value[choice.knob.id] ?? [])
  const on = new Set(choice.values.filter((value) => !off.has(value)))
  return scanState(
    { knob: choice.knob.id, values: choice.values },
    choice.knob,
    on,
    scanShown.value ?? undefined,
  )
})

/** The attribute `scan` of a panel and a map of the page, absent while no scan is on. */
const scanAttribute = computed<string | undefined>(() =>
  activeScan.value === null ? undefined : scanText(activeScan.value),
)

/** The values of the scan which is on that are on, for the legend of the card. */
const scanOn = computed<number[] | undefined>(() => activeScan.value?.values)

/**
 * Whether the card of the settings draws the select of the value a live figure shows: on a page
 * of live figures and no map panel. A map panel draws that select in its time row, beside the
 * maps it sets, and says a pick (`sbmlsim-scan-show`), which every map and live figure of the
 * page then shows.
 */
const liveShownSelect = computed<boolean>(
  () =>
    placed.value.some((id) => kindOf(heads.value.get(id)) === 'figure') &&
    !placed.value.some((id) => kindOf(heads.value.get(id)) === 'map'),
)

/**
 * Take the value of the scan a reader picked on a map panel for the maps to show.
 *
 * @param event the `sbmlsim-scan-show` of the map panel
 */
function showFromMap(event: Event): void {
  const value = (event as CustomEvent<{ value?: unknown }>).detail.value
  if (typeof value === 'number' && Number.isFinite(value)) {
    showScanValue(value)
  }
}

/**
 * Take the pick of the knob to scan, or of no scan.
 *
 * @param knob the knob id, empty for no scan
 */
function pickScan(knob: string): void {
  const scan = pageScans.value.find((one) => one.knob.id === knob)
  scanKnob.value = scan === undefined ? '' : knob
  scanShown.value = null
  announced.value =
    scan === undefined ? 'No scan' : `Scanning ${knobLabel(scan.knob)}. ${SCAN_NOTE}`
}

/**
 * Switch a value of the scan which is on off, or on again.
 *
 * @param value the value
 */
function toggleScanValue(value: number): void {
  const knob = scanKnob.value
  const off = scanOff.value[knob] ?? []
  const next = off.includes(value) ? off.filter((one) => one !== value) : [...off, value]
  scanOff.value = { ...scanOff.value, [knob]: next }
}

/**
 * Take the pick of the value the maps and the live figures show.
 *
 * @param value the value
 */
function showScanValue(value: number): void {
  scanShown.value = value
}

/*
 * The scans of the page change with its variant, whose shared knobs and values may differ: a scan
 * of a knob the page no longer scans is off, and a value which no longer is one is neither off nor
 * shown, so the panels are never given a scan the page does not offer.
 */
watch(pageScans, (scans) => {
  const scan = scans.find((one) => one.knob.id === scanKnob.value)
  if (scan === undefined) {
    scanKnob.value = ''
    scanShown.value = null
  } else if (scanShown.value !== null && !scan.values.includes(scanShown.value)) {
    scanShown.value = null
  }
  scanOff.value = Object.fromEntries(
    scans.map((one) => [
      one.knob.id,
      (scanOff.value[one.knob.id] ?? []).filter((value) => one.values.includes(value)),
    ]),
  )
})

/** Start the scan the page declares again, every value on. */
function resetScan(): void {
  scanKnob.value = declaredScan.value
  scanOff.value = {}
  scanShown.value = null
}

/** The label of the variant the app is switched to, empty while no switch is under way. */
const switchCaption = computed<string>(() => {
  if (switchFailure.value !== null || (!switching.value && awaiting.value.size === 0)) {
    return ''
  }
  const label = variants.value.find((one) => one.id === chosen.value)?.label ?? chosen.value
  return captionOf(label)
})

/**
 * Get the caption of a switch to a variant.
 *
 * @param label the label of the variant
 * @returns the caption which names it
 */
function captionOf(label: string): string {
  return `Switching to ${label} …`
}

/**
 * Whether the provenance line names answers of the variant before a switch: it
 * stays, dimmed like the figures, until the answers of the new variant replace
 * it, and the answer of a panel whose switch failed is dropped as its figure is.
 */
const simulatedHeld = computed<boolean>(() => switching.value || awaiting.value.size > 0)

/**
 * The versions which simulated what the page shows, as the information view names them:
 * none while the app of a variant cannot be read, whose figures of the variant
 * before are not drawn, and the answers of the variant which is drawn again
 * when the reader returns to it. The footer of a page does not repeat them: the
 * run lines of the card and of every panel name the engine of a run, and the
 * page which hosts the app states its versions below it (#38). Nor does the
 * information view name the last run, which is no fact of the app (#42).
 */
const simulatedShown = computed<string>(() => (switchFailure.value === null ? simulated.value : ''))

/** The scenarios of the page which is shown, none for a page without. */
const scenarios = computed<Scenario[]>(() => current.value?.scenarios ?? [])

/**
 * The layout of the card of the shared knobs at every number of columns which
 * fit it (`columns.ts`): the columns of its grid as the custom properties
 * `--_columns-<fit>`, which the container query of the width of the card reads,
 * and the classes `start-<fit>` of the knobs which start a line at that width.
 */
const levels = computed(() => cardLevels(cardKnobs.value.length))

/**
 * The columns of the grid of the card at every level, as custom properties: the
 * columns of the knobs.
 */
const levelStyle = computed<Record<string, string>>(() =>
  Object.fromEntries(
    levels.value.flatMap((level, index): [string, string][] => [
      [`--_columns-${String(index + 1)}`, String(level.columns)],
    ]),
  ),
)

/**
 * Get the classes of a shared knob which starts a line at some widths of the card.
 *
 * @param position the position of the knob among the shared knobs
 * @returns a class `start-<fit>` for every level at which it starts a line
 */
function startsOf(position: number): string[] {
  return levels.value.flatMap((level, index) =>
    level.starts.includes(position) ? [`start-${String(index + 1)}`] : [],
  )
}

/**
 * The scenario the shared knobs of the page are at: the first whose every value
 * is the value its knob has now, `null` for knobs at none of them.
 */
const scenarioShown = computed<string | null>(() => {
  const knobs = new Map(sharedKnobs.value.map((one) => [one.knob.id, one.knob]))
  const at = scenarios.value.find((one) =>
    Object.entries(one.values).every(([id, value]) => {
      const knob = knobs.get(id)
      return knob !== undefined && sameValue(ownValue(shared.value, id) ?? knob.default, value)
    }),
  )
  return at?.id ?? null
})

/**
 * Set the shared knobs of the page to a scenario a reader picked.
 *
 * Every knob it names is set at once, in one state of the knobs, so a panel
 * takes the pick as one change of its attribute `values` and runs at most once
 * for it, whichever of its knobs moved; a knob it does not name keeps the value
 * it has. A value of a knob the page does not share is no knob of the page's,
 * which the service does not let a scenario name, and is left out.
 *
 * @param id the id of the scenario
 */
function pickScenario(id: string): void {
  const picked = scenarios.value.find((one) => one.id === id)
  if (picked === undefined) {
    return
  }
  const knobs = new Set(sharedKnobs.value.map((one) => one.knob.id))
  // built of entries, so every knob id is a property of its own, `__proto__` among them
  shared.value = Object.fromEntries([
    ...Object.entries(shared.value),
    ...Object.entries(picked.values).filter(([knob]) => knobs.has(knob)),
  ])
}

/** The heads of the panels of the page by the id of the panel, as the service states them in the app. */
const heads = computed<Map<string, PanelSummary>>(() => {
  const page = current.value
  return new Map(
    (page === null ? [] : (app.value?.heads[page.id] ?? [])).map((one) => [one.id, one]),
  )
})

/** The figure of the app, `null` without one and on a page which does not show it. */
const figure = computed(() => {
  const declared = app.value
  const page = current.value
  return declared === null || page === null || !showsFigure(page) ? null : figureOf(declared)
})

/**
 * The ids of the panels of the page which are shown, in the order the page lists them: the
 * attribute `selection` or, absent, the panels the page declares as shown. A page without the
 * figure shows every panel it lists. An id the page does not list is nothing to place.
 */
const placed = computed<string[]>(() => {
  const page = current.value
  if (page === null) {
    return []
  }
  if (figure.value === null) {
    return page.panels
  }
  const chosen =
    props.selection === undefined
      ? shownOf(page)
      : props.selection.split(',').filter((id) => id !== '')
  return page.panels.filter((id) => chosen.includes(id))
})

/** The panels a key path opens which the page lists: what a click on it toggles. */
function opensOf(key: string): string[] {
  const listed = current.value?.panels ?? []
  return (figure.value?.panels[key] ?? []).filter((id) => listed.includes(id))
}

/**
 * The figure as the page hands it to the drawing: the panels of every key cut to the ones this
 * page lists, so a key which opens nothing here is drawn as a decoration, not as a control which
 * does nothing.
 */
const figureOnPage = computed<AppFigure | null>(() => {
  const one = figure.value
  if (one === null) {
    return null
  }
  return {
    ...one,
    panels: Object.fromEntries(Object.keys(one.panels).map((key) => [key, opensOf(key)])),
    // a page of its knobs in the card alone opens none on the drawing, which still prints the
    // values of its regions, the state the card sets
    knobs: controls.value === 'knobs' ? {} : one.knobs,
  }
})

/**
 * The key paths of the figure every panel of which is on screen, drawn marked. A key only partly
 * on screen is not marked, and neither is a decoration, which opens nothing.
 */
const marked = computed<string[]>(() =>
  Object.keys(figure.value?.panels ?? {}).filter((key) => {
    const opens = opensOf(key)
    return opens.length > 0 && opens.every((id) => placed.value.includes(id))
  }),
)

/**
 * The name of each key path of the figure, the only human name the drawing has since its svg
 * carries no title: the title of the panel a key opens, of the first one for a key which opens
 * several.
 */
const labels = computed<Record<string, string>>(() =>
  Object.fromEntries(
    Object.keys(figure.value?.panels ?? {}).flatMap((key) => {
      const first = opensOf(key)[0]
      const title = first === undefined ? undefined : heads.value.get(first)?.title
      return title === undefined || title === '' ? [] : [[key, title]]
    }),
  ),
)

/**
 * Toggle the panels of the key path a reader clicked on the figure, and say so.
 *
 * A key every panel of which is shown removes them, any other adds the ones missing. Two keys
 * may open the same panel; a click on a key which is shown removes exactly the panels of that
 * key, even if another shown key shares one of them, so the click does what its key says and
 * the other key is then only partly shown and no longer marked.
 *
 * @param event the `sbmlsim-figure-select` of the figure
 */
function pick(event: Event): void {
  const key = (event as CustomEvent<{ key: string }>).detail.key
  const opens = opensOf(key)
  if (opens.length === 0) {
    return
  }
  const off = opens.every((id) => placed.value.includes(id))
  const next = (current.value?.panels ?? []).filter((id) =>
    off
      ? placed.value.includes(id) && !opens.includes(id)
      : placed.value.includes(id) || opens.includes(id),
  )
  host?.setAttribute('selection', next.join(','))
  tellSelection(next)
}

/**
 * Tell the page the panels it shows now.
 *
 * @param panels the ids of the panels shown
 */
function tellSelection(panels: string[]): void {
  host?.dispatchEvent(
    new CustomEvent('sbmlsim-selection', { detail: { panels }, bubbles: true, composed: true }),
  )
}

/**
 * Whether a reader picked the panels of the page from the drawing.
 *
 * It is the state the clear of the selection undoes: the panels shown are not the ones the page
 * declares as shown, in its order.
 */
const picked = computed<boolean>(() => {
  const page = current.value
  if (page === null || figure.value === null) {
    return false
  }
  const base = defaultPanels(page)
  const now = placed.value
  return now.length !== base.length || now.some((id, index) => id !== base[index])
})

/**
 * Show the panels the page declares again, which is what a reader picked undone.
 *
 * The attribute goes with them: a page which was given no selection is where this leaves the
 * shell, so the next page starts from its own panels as it does on a first visit.
 */
function clearSelection(): void {
  const page = current.value
  if (page === null) {
    return
  }
  host?.removeAttribute('selection')
  tellSelection(defaultPanels(page))
}

/**
 * Get the attribute `values` of a panel of the page.
 *
 * @param id the id of the panel
 * @returns the JSON of the shared knobs which set the panel, at their values,
 *   `undefined` for a panel no shared knob sets, which is placed without the
 *   attribute
 */
function valuesOf(id: string): string | undefined {
  // a population panel owns its knobs: the shell gives it none
  if (kindOf(heads.value.get(id)) === 'population') {
    return undefined
  }
  // the scanned knob of a live figure, which runs one state, is at the value the maps show; a
  // panel and a map run the values of the scan, which their attribute `scan` names, so the value
  // of the knob they are given does not move with the value the maps show and runs nothing
  const scan = activeScan.value
  const figure = kindOf(heads.value.get(id)) === 'figure'
  const given = sharedKnobs.value
    .filter((one) => one.panels.some((panel) => panel.id === id))
    .map((one): [string, number] => [
      one.knob.id,
      figure && scan !== null && one.knob.id === scan.knob && scan.shown !== undefined
        ? scan.shown
        : (ownValue(shared.value, one.knob.id) ?? one.knob.default),
    ])
  // built of entries, so every knob id is a property of its own, `__proto__` among them
  return given.length === 0 ? undefined : JSON.stringify(Object.fromEntries(given))
}

/**
 * Get the attribute `scan` of a part of the page.
 *
 * @param id the id of the part
 * @returns the scan which is on for a panel and a map, which run its values; `undefined` for a
 *   live figure, which runs the value the maps show, and for a population panel, which owns its
 *   knobs and scans one of them itself
 */
function scanOf(id: string): string | undefined {
  const kind = kindOf(heads.value.get(id))
  return kind === 'figure' || kind === 'population' ? undefined : scanAttribute.value
}

/**
 * Get the attribute `head` of a panel of the page.
 *
 * @param id the id of the panel
 * @returns the JSON of the title and the subtitle the app names for it, which
 *   the panel shows until it has read its declaration, so a card shows the head
 *   of the variant of the app at once; `undefined` for a panel the app names
 *   no head of
 */
function headOf(id: string): string | undefined {
  const one = heads.value.get(id)
  return one === undefined
    ? undefined
    : JSON.stringify({ title: one.title, subtitle: one.subtitle })
}

/**
 * Get the id of the text which says which panels a shared control sets.
 *
 * @param knob the knob
 * @returns an id which is unique inside the shadow root of the shell
 */
function drivesId(knob: PanelAxis): string {
  return `drives-${knob.id}`
}

/**
 * Get the text which says which panels a shared control sets.
 *
 * @param one the shared knob
 * @returns the titles of its panels, each once and a few of them at most (`drivesText`)
 */
function drivesOf(one: SharedKnob): string {
  return drivesText(
    one.panels.map((panel) => panel.title),
    current.value?.panels.length ?? 0,
  )
}

/**
 * Take a movement of the control of a shared knob.
 *
 * @param knob the knob
 * @param value the value its control was moved to
 */
function moveShared(knob: PanelAxis, value: number): void {
  shared.value = { ...shared.value, [knob.id]: value }
}

/** Put every shared knob of the page back to its declared default. */
function resetShared(): void {
  shared.value = Object.fromEntries(sharedKnobs.value.map((one) => [one.knob.id, one.knob.default]))
}

/** The draws every panel is given: the reader's number, else the attribute of the app. */
const drawsOfPanels = computed<number | undefined>(() => drawsAll.value ?? props.draws)

/** The value the logarithmic attribute of every placed panel has, absent while no one set it. */
const logOfPanels = computed<'true' | 'false' | undefined>(() =>
  logAll.value === undefined ? undefined : logAll.value ? 'true' : 'false',
)

/**
 * The scale of the plots of the page: `all` where every placed panel which announced its axis is
 * logarithmic, `none` where none is, `mixed` where they differ, so the switch shows the state
 * the plots are in and not the one the reader last asked for.
 */
const logState = computed<'all' | 'none' | 'mixed'>(() => {
  const known = placed.value.flatMap((id) =>
    id in scales.value ? [scales.value[id] === true] : [],
  )
  if (known.length === 0 || known.every((one) => !one)) {
    return 'none'
  }
  return known.every((one) => one) ? 'all' : 'mixed'
})

/** The draws the latest runs of the placed panels were made with, of the panels which ran. */
const ranDraws = computed<number[]>(() =>
  placed.value.flatMap((id) => (id in used.value ? [used.value[id]?.ran ?? 0] : [])),
)

/**
 * The most draws a run of the page may ask for: the largest sample the endpoints of the placed
 * panels which ran hold, `undefined` before any of them ran, when the bound is not known yet.
 */
const drawsMax = computed<number | undefined>(() => {
  const held = placed.value.flatMap((id) => {
    const max = used.value[id]?.max
    return max === undefined ? [] : [max]
  })
  return held.length > 0 ? Math.max(...held) : undefined
})

/**
 * The draws in effect: the most the latest runs of the placed panels were made with, which is the
 * number a panel held to the sample of its endpoint ran and not the one it was asked for; before
 * any run the number the reader typed or the attribute asks for.
 */
const drawsShown = computed<number | ''>(() => {
  const ran = ranDraws.value
  return ran.length > 0 ? Math.max(...ran) : (drawsOfPanels.value ?? '')
})

/**
 * Whether the draws control is drawn: not once every placed panel which ran reports no draw, which
 * is a model with no uncertainty, where the control could only say zero. Before the first run it
 * is drawn without its text (`unread`), so the card does not change its height when it answers.
 * A page which shows no panel and draws no figure has no draws and keeps no room for them between
 * the switch and the Reset.
 */
const drawsKnown = computed<boolean>(() => {
  if (placed.value.length === 0) {
    return false
  }
  const ran = ranDraws.value
  return ran.length === 0 || ran.some((one) => one > 0) || drawsAll.value !== undefined
})

/**
 * Whether the draws control keeps its room in the card whatever it shows: on a page which draws
 * the figure of its model, whose panels come and go with every part a reader picks, so neither
 * the first pick nor a part of a model without uncertainty moves the Reset and the comparison
 * controls after it (#36). Before a pick the field is drawn idle and empty, as the controls beside
 * it are, and where the panels of a pick report no draw it keeps its room unseen (`absent`).
 */
const drawsHeld = computed<boolean>(() => figure.value !== null)

/** Whether the draws control waits for a pick: a page with a figure which shows no panel yet. */
const drawsIdle = computed<boolean>(() => drawsHeld.value && placed.value.length === 0)

const drawsField = useTemplateRef<HTMLInputElement>('drawsField')

/**
 * The card of the settings, which lays its controls out on one line where they fit and wraps
 * them where they do not, and the group of the comparison controls in it.
 *
 * The group follows the Reset on its line where it fits there, and takes a line of its own where
 * it does not (`compareLine`). Whether it fits is measured with the room of the draws control
 * counted on every page which shows a panel, whether the field is drawn, waits for the first run
 * (`unread`, which takes no room on a phone) or is hidden for a model without uncertainty: which
 * of these it is is known only once the panels answer, and the lines of the card, and the page
 * below it, must not change when they do.
 */
const settingsCard = useTemplateRef<HTMLElement>('settingsCard')
const compareGroup = useTemplateRef<HTMLElement>('compareGroup')
/** Whether the comparison controls take a line of their own below the other settings. */
const compareLine = ref(false)

/** Lay the card of the settings out, in one pass of layout before anything is painted. */
function fitSettings(): void {
  const card = settingsCard.value
  const group = compareGroup.value
  // the first control of the line the group joins, after the line of the examples of a dashboard
  const first =
    [...(card?.children ?? [])].find((one) => !one.classList.contains('settings-examples')) ?? null
  if (card === null || group === null || first === null) {
    return
  }
  card.classList.remove('compare-line')
  card.classList.toggle('measure', placed.value.length > 0)
  // the group is on the first line where its top is above the foot of the first control
  const fits = group.getBoundingClientRect().top < first.getBoundingClientRect().bottom
  card.classList.remove('measure')
  card.classList.toggle('compare-line', !fits)
  compareLine.value = !fits
}

// what the card counts changes with the panels it shows
watch([() => placed.value.length > 0, drawsKnown], fitSettings, { flush: 'post' })

// the card and the controls in it are observed, so a resize of the app, a font which arrives
// late, a control which appears and a frozen run which is added all lay it out again
watch(
  settingsCard,
  (card, _, onCleanup) => {
    if (card === null) {
      return
    }
    fitSettings()
    if (!('ResizeObserver' in globalThis)) {
      return
    }
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fitSettings)
    })
    observer.observe(card)
    for (const one of card.children) {
      observer.observe(one)
    }
    onCleanup(() => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    })
  },
  { flush: 'post' },
)

/** Show the draws in effect in the field, which Vue leaves alone where the value it computes did not change. */
function syncDraws(): void {
  if (drawsField.value !== null && drawsField.value.value !== String(drawsShown.value)) {
    drawsField.value.value = String(drawsShown.value)
  }
}

/**
 * Take the logarithmic switch of the page, which sets the axis of every plot at once: it turns
 * them all off when they all are logarithmic and on otherwise. Where the panels differ, because
 * a panel of two scales keeps its own axis, a second click turns them off.
 *
 * @param event the `change` event of the checkbox
 */
function onLogAll(event: Event): void {
  if (!(event.target instanceof HTMLInputElement)) {
    return
  }
  const on = logState.value === 'mixed' ? logAll.value !== true : logState.value !== 'all'
  // the attribute is what a panel placed later and a reset start from
  logAll.value = on
  for (const one of shownPanels()) {
    ;(one as HTMLElement & { setLog?: (on: boolean) => void }).setLog?.(on)
  }
}

/**
 * Take the draws control of the page; an empty or invalid text goes back to the attribute.
 *
 * @param event the `change` event of the number input
 */
function onDrawsAll(event: Event): void {
  if (!(event.target instanceof HTMLInputElement)) {
    return
  }
  const asked = event.target.value.trim() === '' ? Number.NaN : Number(event.target.value)
  drawsAll.value = Number.isFinite(asked) ? Math.max(0, Math.trunc(asked)) : undefined
  // the field shows what is asked until the runs say what they used (`syncDraws`)
  event.target.value = String(drawsOfPanels.value ?? drawsShown.value)
}

/** One run the page froze: what every panel of it kept and what the reader is shown of it. */
interface FrozenState {
  /** The id the page gave it, which every panel of the page kept it under. */
  id: number
  /** Its place in the order of the runs, from 1, which picks its dash in every plot. */
  rank: number
  /** Its entry in the legends, which is its rank. */
  label: string
  /** The state of the shared knobs it was frozen at, the text of its chip. */
  state: string
}

/** The runs the page froze, in the order they were frozen in. */
const frozenRuns = ref<FrozenState[]>([])
/** The id of the next run, which never repeats, so a chip and the runs of the panels agree. */
let nextRun = 1

/**
 * Whether another run can be frozen: not on a page which shows no panel, a figure before a click
 * on it, which has no curve to keep, and no more than the dashes of the renderer tell apart.
 */
const canFreeze = computed<boolean>(
  () => curvesPlaced.value && frozenRuns.value.length < FROZEN_RUNS && activeScan.value === null,
)

/**
 * The state of the shared knobs as a reader reads it, the text of the chip of a frozen run.
 *
 * The value of every shared knob is the one a reader reads (`knobValueText`: the label of the
 * choice or of the stop it stands on, else its number and its unit). It is the state of the page
 * and not of a panel, since the chip belongs to the page: a knob a panel owns is in its own
 * controls and no part of what the page froze.
 *
 * @returns the knobs and their values, e.g. `dose 4 mg, renal function Normal`, empty for a page
 *   without a shared knob
 */
function knobState(): string {
  return sharedKnobs.value
    .map(
      ({ knob }) =>
        `${knob.label} ${knobValueText(knob, ownValue(shared.value, knob.id) ?? knob.default)}`,
    )
    .join(STATE_SEPARATOR)
}

/**
 * Keep the curves of every panel of the page as they are drawn now.
 *
 * Every panel keeps the run under the same id and rank, so one dash is one state of the knobs
 * across the page and the chip of the run stands for the dashed curves in every plot. A run is
 * kept only where a panel had something to keep, and the page shows it as soon as one panel did:
 * a panel which is still waiting for its first answer simply has no dashed curve.
 */
function freezeRun(): void {
  if (!canFreeze.value) {
    return
  }
  const taken = new Set(frozenRuns.value.map((run) => run.rank))
  const rank = [...Array(FROZEN_RUNS).keys()].map((one) => one + 1).find((one) => !taken.has(one))
  if (rank === undefined) {
    return
  }
  const id = nextRun
  nextRun += 1
  const label = `run ${String(rank)}`
  const kept = shownPanels().map((one) =>
    (one as HTMLElement & { keep?: (id: number, rank: number, label: string) => boolean }).keep?.(
      id,
      rank,
      label,
    ),
  )
  if (!kept.includes(true)) {
    return
  }
  frozenRuns.value = [...frozenRuns.value, { id, rank, label, state: knobState() }]
}

/**
 * Drop one run the page froze, in every panel of it.
 *
 * @param id the id of the run
 */
function dropRun(id: number): void {
  for (const one of shownPanels()) {
    ;(one as HTMLElement & { drop?: (id: number) => void }).drop?.(id)
  }
  frozenRuns.value = frozenRuns.value.filter((run) => run.id !== id)
}

/** Drop every run the page froze, which a switch of the page or of the variant does as well. */
function thawRuns(): void {
  for (const one of shownPanels()) {
    ;(one as HTMLElement & { clearKept?: () => void }).clearKept?.()
  }
  frozenRuns.value = []
}

/**
 * Put the page back as it was drawn: the shared knobs, the scale and the draws of the page, and
 * the own controls of every panel. The selection stays.
 */
async function resetPage(): Promise<void> {
  logAll.value = undefined
  drawsAll.value = undefined
  resetShared()
  resetScan()
  // the panels read the attributes this wrote before they reset themselves
  await nextTick()
  for (const one of shownPanels()) {
    ;(one as HTMLElement & { reset?: () => void }).reset?.()
  }
}

/**
 * Whether the reset of the page has nothing to put back, so it is drawn as one which does
 * nothing, as the own Reset of a panel is: every shared knob at its default, no draws of the page
 * other than the attribute's, and every placed panel drawn as its declaration states, its own
 * knobs and the scale of its axis, which the switch of the page sets as well. The selection, the
 * variant and the frozen runs are no part of what it resets.
 */
const pageIdle = computed<boolean>(() => {
  const knobs = sharedKnobs.value.every(({ knob }) =>
    sameValue(ownValue(shared.value, knob.id) ?? knob.default, knob.default),
  )
  const draws = drawsAll.value === undefined || drawsAll.value === props.draws
  const panels = placed.value.every((id) => pristines.value[id] !== false)
  const scan =
    scanKnob.value === declaredScan.value &&
    Object.values(scanOff.value).every((off) => off.length === 0) &&
    scanShown.value === null
  return knobs && draws && panels && scan
})

/**
 * The line of the last run: its seconds and its engine, from the provenance the shell collects of
 * every answer. The latest of the panels is the one which was created last.
 */
const runLine = computed<string>(() => {
  const latest = Object.values(answers.value).reduce<Provenance | null>(
    (last, one) =>
      last === null || Date.parse(one.created) > Date.parse(last.created) ? one : last,
    null,
  )
  if (latest === null) {
    return ''
  }
  const seconds = Number(latest.seconds.toFixed(RUN_DIGITS))
  return `Last run ${String(seconds)} s${SEPARATOR}${latest.engine}`
})

/** The level of the title of the app, within the levels HTML has. */
const titleTag = computed<string>(() => {
  const asked = Math.round(props.headingLevel)
  const level = Number.isFinite(asked) ? asked : LEAST_HEADING
  return `h${String(Math.min(MOST_HEADING, Math.max(LEAST_HEADING, level)))}`
})

/** The level of the title of a panel, the one below the title of the app. */
const panelLevel = computed<number>(() => {
  const own = Number(titleTag.value.slice(1))
  return Math.min(MOST_HEADING, own + 1)
})

/**
 * The tag this shell places its panels under.
 *
 * It is read once, when the shell is created, and not on every render: a page
 * which registers the elements again under other names gets shells of the new
 * names which place the new panel, while the shells it already has on the page
 * keep placing the panel they were built with.
 */
const panelTag = placedPanelTag()
const figureTag = placedFigureTag()
const mapTag = placedMapTag()
const liveTag = placedLiveTag()
const populationTag = placedPopulationTag()

/**
 * Get the tag of the element of a part of the page: a map panel, a live figure, a population
 * panel or a panel of curves, as the app names its kind in the heads of the page.
 *
 * @param id the id of the part
 * @returns the tag
 */
function tagOf(id: string): string {
  switch (kindOf(heads.value.get(id))) {
    case 'map':
      return mapTag
    case 'figure':
      return liveTag
    case 'population':
      return populationTag
    default:
      return panelTag
  }
}

/**
 * Whether a panel of curves is placed: the scale of the y axis and the frozen runs are settings
 * of its plots, which a map panel and a live figure, figures of the renderer, do not take.
 */
const curvesPlaced = computed<boolean>(() =>
  placed.value.some((id) => kindOf(heads.value.get(id)) === 'panel'),
)

/**
 * Whether the page shows map panels and live figures alone, figures of the renderer, which take
 * none of the settings of the plots of panels of curves: the scale of y, the draws and the frozen
 * runs, so the card of the settings draws none of them.
 */
const figuresOnly = computed<boolean>(() => placed.value.length > 0 && !curvesPlaced.value)

/**
 * Whether the card of the settings is drawn: not on a page of map panels and live figures alone
 * without a drawing of the model and without shared knobs, where its Reset would repeat the
 * Reset of each figure and nothing else would be in it.
 */
const settingsShown = computed<boolean>(
  () =>
    !figuresOnly.value ||
    figure.value !== null ||
    sharedKnobs.value.length > 0 ||
    pageScans.value.length > 0,
)

/** The knobs the regions of the figure open, the shared knobs of the page. */
const figureKnobs = computed<PanelAxis[]>(() => sharedKnobs.value.map((one) => one.knob))

/** The ids of the knobs a region of the figure of the page opens, none without the figure. */
const openedByFigure = computed<Set<string>>(
  () => new Set(Object.values(figure.value?.knobs ?? {}).flat()),
)

/**
 * The shared knobs of the page the card of the knobs shows: every one but those a region of the
 * figure opens, which the drawing shows beside the part they belong to, so a page with a figure
 * has one control of a knob and not two. The figure still takes every shared knob, and a knob
 * no region opens stays in the card.
 */
const cardKnobs = computed<SharedKnob[]>(() =>
  figure.value !== null && controls.value === 'figure'
    ? sharedKnobs.value.filter((one) => !openedByFigure.value.has(one.knob.id))
    : sharedKnobs.value,
)

/**
 * Where the page draws the controls of the knobs of the regions of its drawing (`AppPage.controls`):
 * `both`, the default and the reading of a page of a service which predates it, the regions and
 * the card; `figure` the regions alone; `knobs` the card alone.
 */
const controls = computed<'both' | 'figure' | 'knobs'>(() => {
  const given = current.value?.controls
  return given === 'figure' || given === 'knobs' ? given : 'both'
})

/**
 * Whether the page is an explorer: a page of the drawing of its model whose card shows every
 * knob of the page, beside the drawing where both fit and under it below, see `.stage.explorer`.
 * A dashboard keeps its band of the drawing and its cards.
 */
const explorer = computed<boolean>(
  () => figure.value !== null && controls.value !== 'figure' && !dashboard.value,
)

/**
 * Whether the card of the knobs comes after the drawing: on every page of the figure whose card
 * holds the knobs of its regions, an explorer and a dashboard alike, so the column of a phone
 * shows the drawing and the card under it, in the order of the keyboard; the layouts beside the
 * drawing place the card by their areas whatever its place.
 */
const cardAfter = computed<boolean>(() => figure.value !== null && controls.value !== 'figure')

/**
 * Whether the examples of the page are the first line of the card of the settings and not a card
 * of their own: on a dashboard whose every knob a region of the drawing opens, where a card of one
 * select would be one card more to read in the band.
 */
const examplesInSettings = computed<boolean>(
  () =>
    dashboard.value &&
    cardKnobs.value.length === 0 &&
    sharedKnobs.value.length > 0 &&
    scenarios.value.length > 0,
)

/**
 * Get the values the examples of the page set a knob to, which its readout reserves its width for.
 *
 * @param id the id of the knob
 * @returns the values, in the order of the examples
 */
function scenarioValues(id: string): number[] {
  return scenarios.value.flatMap((one) => {
    const value = one.values[id]
    return value === undefined ? [] : [value]
  })
}

/** Whether the card of the knobs is drawn: it has a knob or the examples of the page. */
const knobsCard = computed<boolean>(
  () =>
    cardKnobs.value.length > 0 ||
    (sharedKnobs.value.length > 0 && scenarios.value.length > 0 && !examplesInSettings.value),
)

/**
 * Whether the page is a dashboard: a page of small panels which draws the figure of its model.
 * The drawing and the cards of the settings share a band above the panels, which take the whole
 * width of the shell, see the style of `.stage.dashboard`.
 */
const dashboard = computed<boolean>(() => figure.value !== null && current.value?.size === 'small')

/**
 * Whether the cards of the page are drawn compact, a plot and nothing else: on a page of small
 * panels, whose card of the settings carries the switch of the axes, the Reset and the line of
 * the run of every panel, which each small card would repeat.
 */
const compactCards = computed<boolean>(() => current.value?.size === 'small')

/** The values of the shared knobs of the page, by their ids. */
const sharedValues = computed<Record<string, number>>(() =>
  Object.fromEntries(
    sharedKnobs.value.map((one): [string, number] => [
      one.knob.id,
      ownValue(shared.value, one.knob.id) ?? one.knob.default,
    ]),
  ),
)

/**
 * Take a movement of a control of a region of the figure, a shared knob of the page.
 *
 * @param event the `sbmlsim-figure-knob` of the figure
 */
function moveFromFigure(event: Event): void {
  const { knob, value } = (event as CustomEvent<{ knob: string; value: number }>).detail
  const one = sharedKnobs.value.find((shared) => shared.knob.id === knob)
  if (one !== undefined && typeof value === 'number' && Number.isFinite(value)) {
    moveShared(one.knob, value)
  }
}

/** The link of the DOI, `null` for an app which declares none. */
const doiLink = computed<string | null>(() => {
  const doi = app.value?.doi.trim().replace(DOI_PREFIX, '') ?? ''
  return doi === '' ? null : `${DOI_RESOLVER}${encodeURI(doi)}`
})

/** The text of the DOI as it is shown, without its resolver. */
const doiText = computed<string>(() => app.value?.doi.trim().replace(DOI_PREFIX, '') ?? '')

/**
 * Whether the declaration names anything of its provenance, a citation, a DOI or a license: an
 * app which names none draws no provenance footer, whose rule would stand alone over the footer
 * of the lab.
 */
const provenanced = computed<boolean>(
  () =>
    app.value !== null &&
    (app.value.citation !== '' || doiLink.value !== null || app.value.licenses.length > 0),
)

/**
 * The data URL of an image, the only kind of text the information figure is shown from: an image
 * runs no script and loads nothing, and a url of the network would load from it.
 */
const IMAGE_DATA_URL = /^data:image\//i

/**
 * The static figure of the information view, the data URL of its drawing, `null` for an app
 * without one and for a text which is no data URL of an image, which is not shown.
 */
const informationFigure = computed<string | null>(() => {
  const figure = app.value?.information_figure
  return typeof figure === 'string' && IMAGE_DATA_URL.test(figure) ? figure : null
})

/** The name of the button which opens the drawing of the information view at full size. */
const OPEN_DRAWING = 'Open the drawing at full size'

/** The name of the button which closes the drawing at full size. */
const CLOSE_DRAWING = 'Close the drawing'

/** The drawing of the information view in the view. */
const drawingImage = ref<HTMLImageElement | null>(null)

/** The button which opens the drawing at full size. */
const drawingButton = ref<HTMLButtonElement | null>(null)

/** The dialog which shows the drawing at full size while it is open. */
const drawingDialog = ref<HTMLDialogElement | null>(null)

/** The button which closes the drawing at full size. */
const drawingClose = ref<HTMLButtonElement | null>(null)

/** The box of the dialog which pans and zooms over the drawing. */
const drawingStage = ref<HTMLElement | null>(null)

/**
 * The width the drawing is shown at in the dialog, in px, the width the drawing states for
 * itself: the dialog shows it at that width or at the width of the window where that is wider,
 * `null` while it is closed.
 */
const drawingWidth = ref<number | null>(null)

/** The element the focus was on before the drawing opened, which it returns to when it closes. */
let drawingOpener: HTMLElement | null = null

/** Give the meta viewport of the page its own content back, which the open drawing relaxed. */
let restoreZoom: (() => void) | null = null

/**
 * Open the drawing of the information view at full size.
 *
 * The drawing in the view is as wide as the view, which on a phone draws its text too small to
 * read and leaves no zoom of its own, so a tap or a click on it, or its button, shows it in a
 * dialog over the whole window: at the width it states for itself, or at the width of the window
 * where that is wider, panned in both directions and zoomed with two fingers, the page's own
 * viewport relaxed meanwhile where it forbids a zoom (`allowZoom`). The focus moves to the close
 * button and back where it was when the dialog closes, by the button or by Escape.
 */
async function openDrawing(): Promise<void> {
  if (drawingWidth.value !== null) {
    return
  }
  // where no control has the focus, a tap on the drawing, it returns to the button of the drawing
  const active = host?.shadowRoot?.activeElement ?? document.activeElement
  drawingOpener =
    active instanceof HTMLElement && active !== document.body ? active : drawingButton.value
  const natural = drawingImage.value?.naturalWidth ?? 0
  drawingWidth.value = natural > 0 ? natural : 0
  await nextTick()
  const dialog = drawingDialog.value
  if (dialog === null || dialog.open) {
    return
  }
  restoreZoom = allowZoom(document)
  dialog.showModal()
  // the focus on the close button, as `autofocus` asks, also where a browser does not move it
  drawingClose.value?.focus()
  drawingStage.value?.scrollTo({ left: 0, top: 0 })
}

/** Close the drawing at full size, by its button. */
function closeDrawing(): void {
  drawingDialog.value?.close()
}

/** Tidy up after the dialog closed, however it closed: the viewport of the page and the focus. */
function drawingClosed(): void {
  restoreZoom?.()
  restoreZoom = null
  drawingWidth.value = null
  const opener = drawingOpener
  drawingOpener = null
  if (opener?.isConnected === true) {
    opener.focus()
  }
}

/** Whether the information view has a fact of the declaration to list: a DOI, a license or a variant. */
const facts = computed<boolean>(
  () =>
    doiLink.value !== null || (app.value?.licenses.length ?? 0) > 0 || variants.value.length > 0,
)

/**
 * Get the parts of a line of parts, which it draws each on one line with the separator before
 * it, which vanishes where the line wraps (`separated.css`).
 *
 * @param line the line, its parts joined by `SEPARATOR`
 * @returns its parts, none for an empty line
 */
function separatedParts(line: string): string[] {
  return line === '' ? [] : line.split(SEPARATOR)
}

/**
 * The versions which simulated what the page shows, empty before the first answer. An answer
 * which simulated no model, a live figure of study data alone, has an empty `model_sha256` and
 * names no model, and the line names none when no answer simulated one.
 */
const simulated = computed<string>(() => {
  const latest = Object.values(answers.value)
  if (latest.length === 0) {
    return ''
  }
  const versions = [...new Set(latest.map((one) => `sbmlsim ${one.sbmlsim}`))]
  const engines = [...new Set(latest.map((one) => one.engine))]
  const models = [
    ...new Set(
      latest
        .filter((one) => one.model_sha256 !== '')
        .map((one) => one.model_sha256.slice(0, HASH_LENGTH)),
    ),
  ]
  return [
    `Simulated with ${versions.join(', ')}`,
    engines.join(', '),
    ...(models.length === 0 ? [] : [`model ${models.join(', ')}`]),
  ].join(SEPARATOR)
})

/**
 * Tell the page that something failed, as a panel does.
 *
 * @param kind what failed, a short machine string
 * @param reason the reason the endpoint gave, `null` for none
 */
function announce(kind: FailureKind, reason: string | null = null): void {
  host?.dispatchEvent(
    new CustomEvent('sbmlsim-error', {
      detail: failureDetail(kind, reason),
      bubbles: true,
      composed: true,
    }),
  )
}

/** Read the app of the model; its failure is the one line the element shows. */
async function load(): Promise<void> {
  flight?.abort()
  switchFlight?.abort()
  switchFlight = null
  read.clear()
  switching.value = false
  switchFailure.value = null
  awaiting.value = new Set()
  const controller = new AbortController()
  flight = controller
  app.value = null
  failure.value = null
  try {
    const declared = await new PanelClient(props.endpoint, props.timeout).app(
      props.model,
      controller.signal,
    )
    if (declared.pages.length === 0) {
      // an app without a page has nothing to show, which is a body which is no app
      failure.value = 'body'
      failedReason.value = null
      announce('body')
      return
    }
    if (declared.variants.length > 1 && declared.variant === '') {
      // a switcher of the variants needs to know which of them the app is of,
      // which an app of the version without `variant` does not say
      throw new PanelRequestError('body')
    }
    app.value = declared
    shownVariant.value = declared.variant
    read.set(declared.variant, declared)
    // the switcher shows the variant the app is of; an app whose default
    // variant is none it lists is switched to the first one it lists
    const listed = declared.variants.some((one) => one.id === declared.variant)
    chosen.value = listed ? declared.variant : (declared.variants[0]?.id ?? '')
  } catch (error) {
    if (controller.signal.aborted && flight !== controller) {
      return
    }
    const kind = failureKind(error)
    if (kind !== 'aborted') {
      failure.value = kind
      failedReason.value = failureReason(error)
      announce(kind, failedReason.value)
    }
  } finally {
    if (flight === controller) {
      flight = null
    }
  }
}

/**
 * Draw the app of another variant: its pages, its controls, its scenarios and
 * the heads of its panels, and its panels in that variant, all at once.
 *
 * A shared knob of the page keeps its value where the knob is a shared knob of
 * the page in that variant too and the value is one it takes there; any other
 * starts at its default. The panels get the variant and the values in one
 * render, so each reads its declaration of that variant once and runs it at
 * those values.
 *
 * @param declared the app of the variant
 * @param variant the id of the variant
 */
function adopt(declared: AppDeclaration, variant: string): void {
  const page = declared.pages.find((one) => one.id === current.value?.id) ?? declared.pages[0]
  const knobs = page === undefined ? [] : (declared.shared[page.id] ?? [])
  // built of entries, so every knob id is a property of its own, `__proto__` among them
  shared.value = Object.fromEntries(
    knobs.map((one) => {
      const value = ownValue(shared.value, one.knob.id)
      return [
        one.knob.id,
        value !== undefined && validValue(one.knob, value)
          ? snapValue(one.knob, value)
          : one.knob.default,
      ]
    }),
  )
  app.value = declared
  // a selection which names no panel the page lists in this variant would draw a blank grid, so
  // the page starts from what it declares as shown, as a change of the page does
  const kept = props.selection
  const now = current.value
  if (
    kept !== undefined &&
    kept !== '' &&
    now !== null &&
    !kept.split(',').some((one) => now.panels.includes(one))
  ) {
    host?.removeAttribute('selection')
    tellSelection(defaultPanels(now))
  }
  shownVariant.value = variant
  switching.value = false
  switchFailure.value = null
  // only the panels on screen answer, the ones of the page which are not selected are not mounted
  awaiting.value = new Set(placed.value)
}

/**
 * Switch the app to the variant a reader chose.
 *
 * The declarations of the panels may differ by the variant, and so may the
 * knobs a page shares, its scenarios and the heads of its cards: the app is
 * read again in that variant (`?variant=`). While it is, its panels keep the
 * figures of the variant before, dimmed, inert and hidden from a screen reader
 * under the caption of the switch, and its controls and tabs take no movement,
 * so no figure of the variant before is presented as one of the variant the
 * switcher shows, and none is drawn of the declaration of one variant and the
 * controls of another. A failure clears them at once, with a line which says
 * what failed. A reader who switches back to a variant whose app was read gets
 * it back without a request.
 *
 * @param variant the id of the variant
 */
async function switchTo(variant: string): Promise<void> {
  switchFlight?.abort()
  switchFlight = null
  switchFailure.value = null
  if (variant === shownVariant.value) {
    switching.value = false
    return
  }
  switching.value = true
  const known = read.get(variant)
  if (known !== undefined) {
    adopt(known, variant)
    return
  }
  const controller = new AbortController()
  switchFlight = controller
  try {
    const declared = await new PanelClient(props.endpoint, props.timeout).app(
      props.model,
      controller.signal,
      variant,
    )
    if (switchFlight !== controller) {
      return
    }
    if (declared.pages.length === 0 || declared.variant !== variant) {
      // an app without a page has nothing to show, and an app of another
      // variant than the one asked for would draw its controls under the
      // switcher of this one: both are bodies which are no app of the switch
      throw new PanelRequestError('body')
    }
    read.set(variant, declared)
    adopt(declared, variant)
  } catch (error) {
    if (switchFlight !== controller) {
      return
    }
    const kind = failureKind(error)
    if (kind !== 'aborted') {
      switchFailure.value = kind
      switchReason.value = failureReason(error)
      announce(kind, switchReason.value)
    }
  } finally {
    if (switchFlight === controller) {
      switchFlight = null
    }
  }
}

/** Get the panels in the grid, the elements the shell itself placed. */
function shownPanels(): HTMLElement[] {
  return grid.value === null
    ? []
    : [
        ...grid.value.querySelectorAll<HTMLElement>(
          `${panelTag}, ${mapTag}, ${liveTag}, ${populationTag}`,
        ),
      ]
}

/**
 * Freeze the panels of the page which is left, before they are removed.
 *
 * It runs before the grid is patched, so a request of a panel which is on its
 * way is stopped and not left to answer into an element which is gone.
 */
function freezeShown(): void {
  for (const one of shownPanels()) {
    ;(one as HTMLElement & { freeze?: () => void }).freeze?.()
  }
}

/**
 * Collect the provenance of an answer a panel announced.
 *
 * @param event the `sbmlsim-result` event of a panel
 */
function collect(event: Event): void {
  const provenance = (event as CustomEvent<{ provenance?: Provenance }>).detail.provenance
  if (provenance !== undefined) {
    // keyed by the panel the shell placed, which a failure of it is dropped by
    const id = event.target instanceof Element ? event.target.getAttribute('panel') : null
    answers.value = { ...answers.value, [id ?? provenance.panel]: provenance }
    const { draws, max_draws: max } = (event as CustomEvent<{ draws?: number; max_draws?: number }>)
      .detail
    if (draws !== undefined) {
      used.value = { ...used.value, [id ?? provenance.panel]: { ran: draws, max } }
      void nextTick(syncDraws)
    }
    settle(event)
  }
}

/**
 * Take the scale of the y axis a panel announced.
 *
 * @param event the `sbmlsim-scale` event of a panel
 */
function collectScale(event: Event): void {
  const log = (event as CustomEvent<{ log?: boolean }>).detail.log
  const id = event.target instanceof Element ? event.target.getAttribute('panel') : null
  if (id !== null && typeof log === 'boolean') {
    scales.value = { ...scales.value, [id]: log }
  }
}

/**
 * Take whether a panel draws what its declaration states, as the panel announced it.
 *
 * @param event the `sbmlsim-resettable` event of a panel
 */
function collectPristine(event: Event): void {
  const pristine = (event as CustomEvent<{ pristine?: boolean }>).detail.pristine
  const id = event.target instanceof Element ? event.target.getAttribute('panel') : null
  if (id !== null && typeof pristine === 'boolean' && pristines.value[id] !== pristine) {
    pristines.value = { ...pristines.value, [id]: pristine }
  }
}

/**
 * Take a panel whose switch of the variant failed off the switch, and drop the
 * answer of the variant before it held from the provenance line, as the panel
 * dropped its figure.
 *
 * @param event the `sbmlsim-error` of a panel
 */
function dropFailed(event: Event): void {
  const id = event.target instanceof Element ? event.target.getAttribute('panel') : null
  if (id !== null && awaiting.value.has(id)) {
    answers.value = Object.fromEntries(
      Object.entries(answers.value).filter(([panel]) => panel !== id),
    )
  }
  settle(event)
}

/**
 * Take a panel off the panels a switch of the variant awaits.
 *
 * A panel which drew a figure of the variant it was given, or failed to, has
 * done with the switch: its figure of the variant before is gone either way.
 *
 * @param event the `sbmlsim-result` or the `sbmlsim-error` of a panel, whose
 *   target is the panel the shell placed
 */
function settle(event: Event): void {
  const id = event.target instanceof Element ? event.target.getAttribute('panel') : null
  if (id === null || !awaiting.value.has(id)) {
    return
  }
  const left = new Set(awaiting.value)
  left.delete(id)
  awaiting.value = left
}

/**
 * Switch the page, which is the attribute `page` of the element, and say so.
 *
 * @param id the id of the page
 */
function show(id: string): void {
  const page = id === INFORMATION_PAGE ? null : current.value?.id
  if (id === props.page || (id === page && !information.value)) {
    return
  }
  if (id !== INFORMATION_PAGE && id !== current.value?.id) {
    // the clicks of the page which is left mean nothing on the one which is shown
    host?.removeAttribute('selection')
    // and neither do the runs it froze: they are the curves of its panels, which the panels of
    // the page shown next do not draw
    thawRuns()
  }
  host?.setAttribute('page', id)
  const title =
    id === INFORMATION_PAGE
      ? INFORMATION_LABEL
      : (app.value?.pages.find((one) => one.id === id)?.title ?? id)
  announced.value = `Showing ${title}`
  host?.dispatchEvent(
    new CustomEvent('sbmlsim-page', {
      detail: { page: id },
      bubbles: true,
      composed: true,
    }),
  )
}

/** The panels the information view froze, which it starts again where they are still on screen. */
let frozenByInformation: (HTMLElement & { activate?: () => void })[] = []

// after the patch, so a switch of the page from the information finds the panels of the old page
// gone and starts none of them: only a panel which is still connected was frozen by the view and
// is still the one shown
watch(
  information,
  (shownNow) => {
    if (shownNow) {
      frozenByInformation = shownPanels()
      for (const one of frozenByInformation) {
        ;(one as HTMLElement & { freeze?: () => void }).freeze?.()
      }
      return
    }
    for (const one of frozenByInformation) {
      if (one.isConnected) {
        one.activate?.()
      }
    }
    frozenByInformation = []
  },
  { flush: 'post' },
)

/**
 * The panels a page shows before any click: the ones it declares as shown, in the order it lists
 * them, and every panel for a page without the figure.
 *
 * @param page the page
 * @returns their ids
 */
function defaultPanels(page: AppPage): string[] {
  return figure.value !== null
    ? page.panels.filter((id) => shownOf(page).includes(id))
    : page.panels
}

watch(
  () => current.value?.id,
  (_id, before) => {
    freezeShown()
    answers.value = {}
    scales.value = {}
    pristines.value = {}
    used.value = {}
    awaiting.value = new Set()
    logAll.value = undefined
    drawsAll.value = undefined
    resetShared()
    resetScan()
    // the clicks on the figure belong to the page they were made on, so whatever changed the
    // page (a tab, the `page` attribute of a history entry, a shared address) starts the new
    // page from the panels it declares as shown; a `selection` which was set for the new page
    // stays: an empty one is nothing shown, and one which names at least one panel of the page
    // stays whole, since the page drops an id it does not list (a renamed panel must not throw
    // a shared address away)
    const page = current.value
    const given = props.selection
    const own =
      given !== undefined &&
      page !== null &&
      (given === '' || given.split(',').some((one) => page.panels.includes(one)))
    if (!own && given !== undefined) {
      host?.removeAttribute('selection')
    }
    // a page without the figure tells it too where a selection was set, so a host which mirrors
    // the selection does not keep the value of the page left
    if (
      before !== undefined &&
      page !== null &&
      !own &&
      (figure.value !== null || given !== undefined)
    ) {
      tellSelection(defaultPanels(page))
    }
  },
  { flush: 'pre' },
)

// a panel which leaves the screen answers no more: a switch of the variant does not await it
// and the information view does not name its versions
watch(placed, (now) => {
  const on = new Set(now)
  if ([...awaiting.value].some((id) => !on.has(id))) {
    awaiting.value = new Set([...awaiting.value].filter((id) => on.has(id)))
  }
  if (Object.keys(scales.value).some((id) => !on.has(id))) {
    scales.value = Object.fromEntries(Object.entries(scales.value).filter(([id]) => on.has(id)))
  }
  if (Object.keys(pristines.value).some((id) => !on.has(id))) {
    pristines.value = Object.fromEntries(
      Object.entries(pristines.value).filter(([id]) => on.has(id)),
    )
  }
  if (Object.keys(used.value).some((id) => !on.has(id))) {
    used.value = Object.fromEntries(Object.entries(used.value).filter(([id]) => on.has(id)))
  }
  if (Object.keys(answers.value).some((id) => !on.has(id))) {
    answers.value = Object.fromEntries(Object.entries(answers.value).filter(([id]) => on.has(id)))
  }
})

watch(chosen, (variant) => {
  // the runs of the variant which is left are the values of another model, which the panels do
  // not draw over the times of this one either
  thawRuns()
  void switchTo(variant)
})

watch(
  () => [props.endpoint, props.model],
  () => {
    freezeShown()
    answers.value = {}
    void load()
  },
)

/**
 * Whether the first page of the app is laid out. Until it is, what the page slots in below the app
 * is laid out and not drawn, so it does not stand under the head of the app first and jump down
 * when the page is drawn above it; an app which cannot be read shows it with its error.
 */
const laidOut = ref(false)

watch(
  () => current.value !== null || failure.value !== null,
  (ready) => {
    if (ready && !laidOut.value) {
      // the frame after the one which lays out the page and its panels, which reserve their room
      const reveal = (): void => {
        laidOut.value = true
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => requestAnimationFrame(reveal))
      } else {
        reveal()
      }
    }
  },
  { flush: 'post' },
)

/** The columns of the grid of the panels, as it lays them out; 1 before it was measured. */
const gridColumns = ref(1)

/** Read the columns of the grid of the panels off its layout. */
function measureColumns(): void {
  const one = grid.value
  if (one === null) {
    return
  }
  const tracks = getComputedStyle(one)
    .gridTemplateColumns.split(' ')
    .filter((track) => track !== '')
  gridColumns.value = Math.max(1, tracks.length)
}

const gridResized =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver(() => {
        measureColumns()
      })

// the grid is drawn again for every page (its key), so the observer follows it
watch(
  grid,
  (one, before) => {
    if (before !== null) {
      gridResized?.unobserve(before)
    }
    if (one !== null) {
      gridResized?.observe(one)
      measureColumns()
    }
  },
  { flush: 'post' },
)

/** The columns of plots each live figure of the page is laid out in, by its id, as it says. */
const figureColumns = ref<Record<string, number>>({})

/**
 * Take the columns of plots a live figure said its declaration is laid out in.
 *
 * @param event the `sbmlsim-layout` of the live figure
 */
function collectLayout(event: Event): void {
  const detail = (event as CustomEvent<{ panel?: unknown; columns?: unknown }>).detail
  if (typeof detail.panel === 'string' && typeof detail.columns === 'number') {
    figureColumns.value = { ...figureColumns.value, [detail.panel]: detail.columns }
  }
}

/**
 * Whether a card takes a row of its own: a map panel or a live figure on a page of small panels,
 * whose column would make a stack of thumbnails of it, and on every page a live figure of several
 * columns of plots, which a column of the grid would lay out one plot below the other with half
 * of its card empty.
 *
 * @param id the id of the card
 * @returns whether it is wide
 */
function isWide(id: string): boolean {
  const kind = kindOf(heads.value.get(id))
  if (kind === 'panel') {
    return false
  }
  if (current.value?.size === 'small') {
    return true
  }
  // the head says the columns at the first paint where the service gives them, else the figure
  // once it read its declaration
  const columns = heads.value.get(id)?.columns ?? figureColumns.value[id] ?? 1
  return columns > 1
}

/**
 * The cards of the page in the order they are drawn: a wide card takes a row of its own, and
 * waits for the cards which fill the row it was declared in (`rowOrder`), so the order of the
 * elements, the focus and a screen reader follow the order on screen.
 */
const ordered = computed<string[]>(() => rowOrder(placed.value, isWide, gridColumns.value))

// the page of an app which keeps it in its address is the value of `page`, wherever it comes from:
// a reader's switch, the page around the app or the address it opened at
watch(
  () => props.page,
  (page) => {
    if (props.address) {
      keepPageInAddress(page)
    }
  },
)

onMounted(() => {
  const addressed = props.address ? pageOfAddress(window.location.search) : null
  if (addressed !== null) {
    host?.setAttribute('page', addressed)
  }
  void load()
})

onBeforeUnmount(() => {
  restoreZoom?.()
  restoreZoom = null
  flight?.abort()
  switchFlight?.abort()
  gridResized?.disconnect()
})
</script>

<template>
  <!-- one width for every page, the information view and a page which draws a figure
       included, so the head and the tabs stand still when a reader switches the page -->
  <div class="shell">
    <p v-if="failure !== null" class="error" role="alert">
      {{ failureText(failure, failedReason) }}
    </p>
    <p v-else-if="app === null" class="pending">Loading the app</p>
    <template v-else-if="current !== null">
      <header class="head">
        <component :is="titleTag" class="title">{{ app.title }}</component>
        <p v-if="app.subtitle !== ''" class="subtitle">{{ app.subtitle }}</p>
      </header>
      <div class="bar">
        <div class="tabs" :class="{ scrolls: navScroll }">
          <!-- the buttons which step a row of tabs which scrolls, for a pointer: the keyboard
               moves through the tabs themselves, which scroll into view -->
          <button
            type="button"
            class="nav-step"
            part="nav-step"
            tabindex="-1"
            aria-hidden="true"
            title="Earlier pages"
            :aria-disabled="navMore.start ? undefined : 'true'"
            @click="stepNav(false)"
          >
            <svg viewBox="0 0 16 16" focusable="false"><path d="M10 3.5L5.5 8l4.5 4.5" /></svg>
          </button>
          <nav
            ref="nav"
            class="nav"
            :class="{ 'more-start': navMore.start, 'more-end': navMore.end }"
            :style="{
              '--_nav-cut-start': `${navCut.start}px`,
              '--_nav-cut-end': `${navCut.end}px`,
              '--_nav-room': `${navRoom}px`,
            }"
            part="nav"
            aria-label="Pages"
            @scroll.passive="measureNav()"
            @focusin="onNavFocus($event)"
          >
            <button
              v-for="one in app.pages"
              :key="one.id"
              type="button"
              class="tab"
              :data-label="one.title"
              :aria-current="one.id === current.id && !information ? 'page' : undefined"
              :disabled="switching"
              @click="show(one.id)"
            >
              {{ one.title }}
            </button>
            <button
              type="button"
              class="tab information-tab"
              part="information-tab"
              :data-label="INFORMATION_LABEL"
              :aria-current="information ? 'page' : undefined"
              :disabled="switching"
              @click="show(INFORMATION_PAGE)"
            >
              {{ INFORMATION_LABEL }}
            </button>
          </nav>
          <button
            type="button"
            class="nav-step"
            part="nav-step"
            tabindex="-1"
            aria-hidden="true"
            title="Later pages"
            :aria-disabled="navMore.end ? undefined : 'true'"
            @click="stepNav(true)"
          >
            <svg viewBox="0 0 16 16" focusable="false"><path d="M6 3.5L10.5 8 6 12.5" /></svg>
          </button>
        </div>
        <div v-if="variants.length > 0" class="variant">
          <label class="variant-pick">
            <span class="variant-label">Variant</span>
            <select v-model="chosen" name="variant" class="variant-select">
              <option v-for="one in variants" :key="one.id" :value="one.id">{{ one.label }}</option>
            </select>
          </label>
          <!-- the caption of a switch, beside the switcher: it keeps the room of the
               longest caption any variant has at all times, each laid out in one cell
               and never drawn, so it moves nothing when it appears -->
          <span class="switch-caption">
            <span v-for="one in variants" :key="one.id" class="switching-copy" aria-hidden="true">
              {{ captionOf(one.label) }}
            </span>
            <span class="caption" role="status">{{ switchCaption }}</span>
          </span>
        </div>
      </div>
      <!-- a region and no main: the page which embeds the shell has its own landmark;
           `values` is written as the attribute a page writes, and left off a panel
           which shares no knob -->
      <p v-if="switchFailure !== null" class="error" role="alert">
        {{ failureText(switchFailure, switchReason) }} {{ SWITCH_MESSAGE }}
      </p>
      <section
        v-if="information"
        class="information"
        part="information"
        :aria-label="INFORMATION_LABEL"
      >
        <!-- the drawing of the model, an image of its data URL and never markup, so it runs no
             script and needs no sanitizer; the view exists only while it is shown, so the image
             of a large drawing is not even created before a reader opens it, and it is decoded
             off the paint of the view. The title of the app names it, since the declaration has
             no caption -->
        <figure
          v-if="informationFigure !== null"
          class="information-figure"
          part="information-figure"
        >
          <!-- a tap or a click on the drawing opens it at full size; the button says so, and is
               the stop of the keyboard, so the image is no second one -->
          <img
            ref="drawingImage"
            :src="informationFigure"
            :alt="app.title"
            loading="lazy"
            decoding="async"
            @click="openDrawing"
          />
          <button
            ref="drawingButton"
            type="button"
            class="drawing-open"
            part="information-figure-open"
            :aria-label="OPEN_DRAWING"
            :title="OPEN_DRAWING"
            @click="openDrawing"
          >
            <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="M9.5 2.5h4v4M13.5 2.5l-4.5 4.5M6.5 13.5h-4v-4M2.5 13.5l4.5-4.5" />
            </svg>
          </button>
          <!-- the drawing at full size, over the whole window: made while it is open only, so the
               view holds one image of a large drawing and not two -->
          <dialog
            v-if="drawingWidth !== null"
            ref="drawingDialog"
            class="drawing-overlay"
            part="information-overlay"
            :aria-label="app.title"
            @close="drawingClosed"
          >
            <div class="drawing-head">
              <span class="drawing-title">{{ app.title }}</span>
              <button
                ref="drawingClose"
                type="button"
                class="drawing-close"
                part="information-overlay-close"
                autofocus
                :aria-label="CLOSE_DRAWING"
                :title="CLOSE_DRAWING"
                @click="closeDrawing"
              >
                <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                  <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
                </svg>
              </button>
            </div>
            <div ref="drawingStage" class="drawing-stage" part="information-overlay-stage">
              <img
                :src="informationFigure"
                :alt="app.title"
                :style="drawingWidth > 0 ? { width: `max(${drawingWidth}px, 100%)` } : undefined"
              />
            </div>
          </dialog>
        </figure>
        <!-- the head of the app above the tabs names its title and subtitle, so the view goes on
             with the citation and does not repeat them -->
        <p v-if="app.citation !== ''" class="citation" part="information-citation">
          <WrappedText :text="app.citation" />
        </p>
        <!-- the facts of the declaration as labels and values: a label is a column of its own,
             so it never runs into a value, whatever the value says, e.g. a license which names
             its scope (`Models: CC BY-SA 4.0`) -->
        <dl v-if="facts" class="information-facts" part="information-facts">
          <div v-if="doiLink !== null" class="information-fact" part="information-doi">
            <dt>DOI</dt>
            <dd>
              <a :href="doiLink" target="_blank" rel="noopener" :aria-label="doiText"
                ><WrappedText :text="doiText" url
              /></a>
            </dd>
          </div>
          <div v-if="app.licenses.length > 0" class="information-fact" part="information-licenses">
            <dt>{{ app.licenses.length > 1 ? 'Licenses' : 'License' }}</dt>
            <dd v-for="(one, index) in app.licenses" :key="index">
              <WrappedText :text="one" license />
            </dd>
          </div>
          <div v-if="variants.length > 0" class="information-fact" part="information-variants">
            <dt>Variants</dt>
            <dd v-for="one in variants" :key="one.id">
              {{ one.label }}<template v-if="one.id === shownVariant"> (shown)</template>
            </dd>
          </div>
        </dl>
        <p
          v-if="simulatedShown !== ''"
          class="simulated separated"
          part="information-simulated"
          :class="{ held: simulatedHeld }"
          :aria-hidden="simulatedHeld ? 'true' : undefined"
        >
          <span class="separated-parts"
            ><template v-for="(one, index) in separatedParts(simulatedShown)" :key="index"
              ><template v-if="index > 0">{{ ' ' }}</template
              ><span class="separated-part">{{ one }}</span></template
            ></span
          >
        </p>
        <!-- what the page which hosts the element adds to this view: the notices of the
             components it is built of, which belong next to the licenses of the model and not
             into a footer of its own. Nothing of the renderer styles it, so the page writes it as
             the page writes the rest of itself -->
        <div class="information-host" part="information-host">
          <slot name="licenses"></slot>
        </div>
      </section>
      <div
        v-show="!information"
        class="stage"
        :class="{ figured: figure !== null, dashboard: dashboard, bare: !knobsCard, explorer }"
      >
        <div
          v-if="knobsCard && !cardAfter"
          class="knobs"
          role="group"
          aria-label="Simulation settings of the page"
          @keydown="keepControlKeys($event)"
        >
          <!-- the grid of the controls in the card, whose width picks its level -->
          <div class="knobs-grid control-row" :style="levelStyle">
            <!-- the examples of the page set the controls below, so they are above them,
                 in a row of their own -->
            <ScenarioControl
              v-if="scenarios.length > 0"
              :label="SCENARIO_LABEL"
              :scenarios="scenarios"
              :shown="scenarioShown"
              :disabled="switching"
              @pick="pickScenario($event)"
            />
            <KnobControl
              v-for="(one, position) of cardKnobs"
              :key="one.knob.id"
              :gutter="iconGutter(cardKnobs.map((shared) => shared.knob.icon))"
              :class="startsOf(position)"
              :axis="one.knob"
              :value="ownValue(shared, one.knob.id) ?? one.knob.default"
              :described-by="drivesId(one.knob)"
              :disabled="switching"
              :scanned="one.knob.id === activeScan?.knob"
              :title="one.knob.id === activeScan?.knob ? SCANNED_TITLE : undefined"
              :more="scenarioValues(one.knob.id)"
              :scannable="scannable.has(one.knob.id)"
              :marks="marksOf(one.knob.id)"
              ticks
              @input="moveShared(one.knob, $event)"
              @change="moveShared(one.knob, $event)"
              @scan="toggleScan(one.knob.id)"
            />
            <!-- hidden, so a screen reader hears the text once, as the description of its
                 control, and not again after the controls; aria-describedby reads it -->
            <p v-for="one of cardKnobs" :id="drivesId(one.knob)" :key="one.knob.id" hidden>
              {{ drivesOf(one) }}
            </p>
          </div>
        </div>
        <component
          :is="figureTag"
          v-if="figure !== null"
          class="figure"
          :figure.prop="figureOnPage"
          :marked.prop="marked"
          :labels.prop="labels"
          :knobs.prop="figureKnobs"
          :settings.prop="sharedValues"
          :scanned.prop="activeScan?.knob ?? ''"
          :scans.prop="[...scannable]"
          :marks.prop="activeScan === null ? [] : marksOf(activeScan.knob)"
          @sbmlsim-figure-select="pick"
          @sbmlsim-figure-knob="moveFromFigure"
          @sbmlsim-figure-scan="scanFromFigure"
        ></component>
        <!-- the card of a page whose card holds the knobs of the regions, under the drawing in
             the column of a phone and beside it where both fit, so it comes after the drawing for
             the keyboard as on the screen -->
        <div
          v-if="knobsCard && cardAfter"
          class="knobs"
          role="group"
          aria-label="Simulation settings of the page"
          @keydown="keepControlKeys($event)"
        >
          <!-- the grid of the controls in the card, whose width picks its level -->
          <div class="knobs-grid control-row" :style="levelStyle">
            <!-- the examples of the page set the controls below, so they are above them,
                 in a row of their own -->
            <ScenarioControl
              v-if="scenarios.length > 0"
              :label="SCENARIO_LABEL"
              :scenarios="scenarios"
              :shown="scenarioShown"
              :disabled="switching"
              @pick="pickScenario($event)"
            />
            <KnobControl
              v-for="(one, position) of cardKnobs"
              :key="one.knob.id"
              :gutter="iconGutter(cardKnobs.map((shared) => shared.knob.icon))"
              :class="startsOf(position)"
              :axis="one.knob"
              :value="ownValue(shared, one.knob.id) ?? one.knob.default"
              :described-by="drivesId(one.knob)"
              :disabled="switching"
              :scanned="one.knob.id === activeScan?.knob"
              :title="one.knob.id === activeScan?.knob ? SCANNED_TITLE : undefined"
              :more="scenarioValues(one.knob.id)"
              :scannable="scannable.has(one.knob.id)"
              :marks="marksOf(one.knob.id)"
              ticks
              @input="moveShared(one.knob, $event)"
              @change="moveShared(one.knob, $event)"
              @scan="toggleScan(one.knob.id)"
            />
            <!-- hidden, so a screen reader hears the text once, as the description of its
                 control, and not again after the controls; aria-describedby reads it -->
            <p v-for="one of cardKnobs" :id="drivesId(one.knob)" :key="one.knob.id" hidden>
              {{ drivesOf(one) }}
            </p>
          </div>
        </div>
        <div
          v-if="settingsShown"
          ref="settingsCard"
          class="settings"
          :class="{ 'compare-line': compareLine }"
          part="settings"
          role="group"
          aria-label="Settings of every plot"
        >
          <!-- the examples of a dashboard whose knobs the drawing opens, a line of their own -->
          <div
            v-if="examplesInSettings"
            class="settings-examples"
            @keydown="keepControlKeys($event)"
          >
            <ScenarioControl
              :label="SCENARIO_LABEL"
              :scenarios="scenarios"
              :shown="scenarioShown"
              :disabled="switching"
              @pick="pickScenario($event)"
            />
          </div>
          <label v-if="!figuresOnly" class="setting" part="settings-log">
            <input
              type="checkbox"
              name="logarithmic"
              :checked="logState === 'all'"
              :indeterminate.prop="logState === 'mixed'"
              @change="onLogAll($event)"
            />
            <span>logarithmic y</span>
          </label>
          <label
            v-if="!figuresOnly"
            v-show="drawsKnown || drawsHeld"
            class="setting draws-setting"
            part="settings-draws"
            :class="{
              unread: drawsShown === '' && !drawsHeld,
              idle: drawsIdle,
              absent: drawsHeld && !drawsIdle && !drawsKnown,
            }"
          >
            <span>draws</span>
            <input
              ref="drawsField"
              type="number"
              name="draws"
              min="0"
              :max="drawsMax"
              step="1"
              inputmode="numeric"
              class="draws"
              part="settings-draws-input"
              :title="activeScan !== null ? SCAN_NOTE : DRAWS_TITLE"
              :value="drawsShown"
              :disabled="switching || drawsIdle || activeScan !== null"
              @change="onDrawsAll($event)"
            />
          </label>
          <span class="setting-reset" part="settings-reset">
            <ResetButton :disabled="switching" :idle="pageIdle" @reset="resetPage()" />
          </span>
          <div
            v-if="!figuresOnly || figure !== null"
            ref="compareGroup"
            class="compare"
            part="settings-compare"
          >
            <button
              v-if="figure !== null"
              type="button"
              class="action"
              part="settings-clear"
              :disabled="switching"
              :aria-disabled="picked ? undefined : 'true'"
              :title="CLEAR_TITLE"
              @click="picked && clearSelection()"
            >
              Clear selection
            </button>
            <button
              v-if="!figuresOnly"
              type="button"
              class="action"
              part="settings-freeze"
              :disabled="switching"
              :aria-disabled="canFreeze ? undefined : 'true'"
              :title="activeScan !== null ? SCAN_NOTE : FREEZE_TITLE"
              @click="canFreeze && freezeRun()"
            >
              {{ FREEZE_LABEL }}
            </button>
            <span v-if="frozenRuns.length > 0" class="frozen" part="settings-frozen">
              <span v-for="run in frozenRuns" :key="run.id" class="chip" :title="run.state">
                <svg class="chip-dash" viewBox="0 0 20 2" aria-hidden="true">
                  <line
                    x1="0"
                    y1="1"
                    x2="20"
                    y2="1"
                    :stroke-dasharray="frozenDash(run.rank)"
                    stroke="currentColor"
                    stroke-width="1.8"
                  />
                </svg>
                <span class="chip-text">{{ run.state === '' ? run.label : run.state }}</span>
                <button
                  type="button"
                  class="chip-drop"
                  :aria-label="`Drop ${run.label}`"
                  :title="`Drop ${run.label}`"
                  @click="dropRun(run.id)"
                >
                  &#10005;
                </button>
              </span>
              <button type="button" class="chip-all" :title="THAW_TITLE" @click="thawRuns()">
                Drop all
              </button>
            </span>
          </div>
          <!-- the scan of the page, a line of its own above the line of the run -->
          <ScanControl
            v-if="pageScans.length > 0"
            :scans="pageScans"
            :active="activeScan?.knob ?? ''"
            :on="scanOn"
            :shown="activeScan?.shown ?? null"
            :maps="liveShownSelect"
            :disabled="switching"
            @toggle="toggleScanValue($event)"
            @show="showScanValue($event)"
          />
          <!-- a page which shows no panel, a figure before a click on it, runs nothing: the line
               of its run says instead what the controls of the card wait for, so they are not
               disabled without a word, and the card keeps its height when the first panel
               replaces the hint with its run -->
          <p
            v-show="placed.length > 0"
            class="run separated"
            part="settings-run"
            :class="{ held: simulatedHeld }"
          >
            <span class="separated-parts"
              ><template v-for="(one, index) in separatedParts(runLine)" :key="index"
                ><template v-if="index > 0">{{ ' ' }}</template
                ><span class="separated-part">{{ one }}</span></template
              ></span
            >
          </p>
          <p v-if="figure !== null && placed.length === 0" class="run" part="settings-hint">
            {{ PICK_HINT }}
          </p>
        </div>
        <section
          ref="grid"
          :key="current.id"
          class="grid"
          :class="{
            switching: switching,
            failed: switchFailure !== null,
            small: current.size === 'small',
          }"
          :aria-busy="switchCaption !== '' ? 'true' : 'false'"
          :aria-label="current.title"
          @sbmlsim-result="collect"
          @sbmlsim-scale="collectScale"
          @sbmlsim-resettable="collectPristine"
          @sbmlsim-error="dropFailed"
          @sbmlsim-scan-show="showFromMap"
          @sbmlsim-layout="collectLayout"
        >
          <div
            v-for="one in ordered"
            :key="one"
            class="cell"
            :class="{ wide: isWide(one), 'live-figure': kindOf(heads.get(one)) === 'figure' }"
          >
            <component
              :is="tagOf(one)"
              auto
              :endpoint="props.endpoint"
              :model="props.model"
              :panel="one"
              :theme="props.theme"
              :timeout="props.timeout"
              :draws="drawsOfPanels"
              :log.attr="logOfPanels"
              :heading-level="panelLevel"
              :size="current.size === 'small' ? 'small' : 'regular'"
              :compact.prop="compactCards"
              :variant="variantOfPanels"
              :values.attr="valuesOf(one)"
              :scan.attr="scanOf(one)"
              :head.attr="headOf(one)"
              :inert="switching"
              :aria-hidden.attr="switching ? 'true' : undefined"
            ></component>
            <div class="reserve" aria-hidden="true">
              <div
                v-if="
                  (heads.get(one)?.title ?? '') !== '' || (heads.get(one)?.subtitle ?? '') !== ''
                "
                class="reserve-head"
              >
                <div v-if="(heads.get(one)?.title ?? '') !== ''" class="reserve-title">
                  {{ heads.get(one)?.title }}
                </div>
                <div v-if="(heads.get(one)?.subtitle ?? '') !== ''" class="reserve-subtitle">
                  {{ heads.get(one)?.subtitle }}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
      <p class="live" aria-live="polite">{{ announced }}</p>
      <footer v-show="!information && provenanced" class="footer" part="footer">
        <p v-if="app.citation !== ''" class="citation"><WrappedText :text="app.citation" /></p>
        <p class="facts">
          <template v-if="doiLink !== null">
            <span
              >DOI
              <a :href="doiLink" target="_blank" rel="noopener" :aria-label="doiText"
                ><WrappedText :text="doiText" url /></a
            ></span>
          </template>
          <span v-if="app.licenses.length > 0"
            ><template v-for="(one, index) in app.licenses" :key="index"
              ><template v-if="index > 0">{{ ', ' }}</template
              ><WrappedText :text="one" license /></template
          ></span>
        </p>
      </footer>
    </template>
    <!-- the foot of the app, on every page, the information view and a failure included, in the
         column of the app and not in the width of the window: what the page which hosts the
         element adds below the app, a note on how it is built or a reference, which the slot
         draws as items of the column, so an empty slot adds no gap; and the footer of the lab
         after it, which every app built with sbmlsim-web ends in -->
    <div class="page-foot" :class="{ veiled: !laidOut }">
      <slot name="footer"></slot>
      <footer class="lab" part="lab-footer">
        <p class="lab-disclaimer">{{ DISCLAIMER }}</p>
        <p class="lab-line">
          <span class="lab-part"
            ><slot name="footer-app"></slot>built with
            <a :href="DOCS_URL" target="_blank" rel="noopener">sbmlsim-web</a>{{ ' '
            }}<a :href="RELEASE_URL" target="_blank" rel="noopener">{{ VERSION }}</a
            >, <a :href="SBMLSIM_URL" target="_blank" rel="noopener">sbmlsim</a
            ><slot name="footer-libraries"></slot> ·
            <span class="nowrap"
              ><slot name="footer-repository"
                ><a :href="REPOSITORY_URL" target="_blank" rel="noopener">GitHub</a></slot
              >
              (<slot name="footer-license">MIT</slot>)</span
            ></span
          >{{ ' '
          }}<span class="lab-part"
            >&copy; <slot name="footer-copyright">2026 Matthias König</slot> ·
            <a :href="LAB_URL" target="_blank" rel="noopener">livermetabolism.com</a></span
          >
        </p>
      </footer>
    </div>
  </div>
</template>

<style src="./theme.css"></style>
<style src="./separated.css"></style>

<style>
/*
 * The host carries its box and its surface, and every text colour and every
 * piece of typography is declared on `.shell`, so a rule of the page which
 * matches the element cannot hand its own colour to what is inside by
 * inheritance. The panels inherit the `--sbmlsim-*` tokens through the shadow
 * boundary, which is how `theme` and a token of the page reach them.
 */
:host {
  display: block;
  /* the surface of the shell, read through the private token, which is dark
   * under a dark scheme and under `theme="dark"`, so the text on it, which is
   * the colour of the same table, is readable on any page */
  background: var(--_bg);
}

.shell {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 16px;
  box-sizing: border-box;
  /* px, as every length of the layout of a component, never the root font of
   * the host: a documentation theme sets `html { font-size: 125% }` */
  max-width: 1216px;
  margin: 0 auto;
  padding: 16px;
  /* the grid below reads the width of the shell and not of the window, so an
   * app in a column of a page is as narrow as its column */
  container-type: inline-size;
  color: var(--_fg);
  font-family: var(--_font);
  font-size: 14px;
  font-style: normal;
  font-weight: 400;
  line-height: 1.5;
  text-align: left;
  text-transform: none;
  letter-spacing: normal;
}

.head {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.title {
  margin: 0;
  color: var(--_fg);
  font-size: 24px;
  font-weight: 600;
  line-height: 1.25;
}

.subtitle {
  margin: 0;
  color: var(--_fg-soft);
  font-size: 14px;
}

.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 8px 16px;
  border-bottom: 1px solid var(--_line);
}

/* the line under the tabs, on which the current tab is marked: the bar draws it under all of
 * its line, and the tabs draw it under their own, which is the same line where the variant
 * stands beside them and the line the current tab stands on where the variant wraps under them
 * on a narrow app. It is no border of the row of the tabs, whose edges fade out. */
.tabs {
  display: flex;
  flex: 1 1 auto;
  min-width: 0;
  max-width: 100%;
  margin-bottom: -1px;
  box-shadow: inset 0 -1px var(--_line);
}

/* one line of tabs, which scrolls sideways where it is wider than the bar (`nav` in the
 * script): it has no scroll bar, which would draw under the line of the current tab, and the
 * buttons beside it say that it goes on */
.nav {
  display: flex;
  flex: 0 1 auto;
  gap: 0 4px;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
}

@media (prefers-reduced-motion: no-preference) {
  .nav {
    scroll-behavior: smooth;
  }
}

/* a row which scrolls comes to rest only where a tab begins at its start, and draws only the tabs
 * wholly in view (`navCut` in the script): what lies beyond the
 * first and the last of them is hidden, a mask of no colour, so a title is shown whole or not at
 * all and never as cut text, whether a button, a finger or the wheel scrolled it */
.tabs.scrolls .nav {
  scroll-snap-type: x mandatory;
  mask-image: linear-gradient(
    to right,
    transparent var(--_nav-cut-start),
    black var(--_nav-cut-start),
    black calc(100% - var(--_nav-cut-end)),
    transparent calc(100% - var(--_nav-cut-end))
  );
}

.tabs.scrolls .tab {
  scroll-snap-align: start;
}

/* the room after the last tab, so the last view of the row begins with a whole tab as well */
.tabs.scrolls .nav::after {
  flex: none;
  width: var(--_nav-room);
  content: '';
}

/* the buttons which step a row of tabs which scrolls (`navScroll` in the script), one at either
 * end of the row and none where it fits, as tall as the tabs and standing on their line */
.nav-step {
  display: none;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 28px;
  margin: 0;
  padding: 0;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--_fg);
  cursor: pointer;
}

.tabs.scrolls .nav-step {
  display: flex;
}

.nav-step svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.nav-step:hover:not([aria-disabled='true']) {
  color: var(--_accent);
}

/* an end with no tab beyond it: the button stays, so the row does not move, and does nothing */
.nav-step[aria-disabled='true'] {
  color: var(--_fg-soft);
  cursor: default;
  opacity: 0.35;
}

.tab {
  flex: 0 0 auto;
  margin: 0;
  padding: 8px 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--_fg-soft);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
}

/* the bold of the current page and the regular weight of the others are
 * reserved by every tab, so the tabs do not move when the page changes: the
 * width of a tab is the wider of its title in either weight, whichever it is
 * drawn in, and a font which draws a short title a fraction of a pixel wider in
 * its regular weight than in bold moves the tabs after it by that fraction
 * otherwise */
.tab::before,
.tab::after {
  display: block;
  height: 0;
  /* half a pixel wider than the label, which a browser may lay out a fraction of a pixel wider
     as the text of the tab than as the content of its reserve */
  padding-inline-end: 0.5px;
  overflow: hidden;
  visibility: hidden;
  content: attr(data-label);
}

.tab::before {
  font-weight: 400;
}

.tab::after {
  font-weight: 600;
}

.tab:hover {
  color: var(--_fg);
}

.tab[aria-current='page'] {
  border-bottom-color: var(--_accent);
  color: var(--_fg);
  font-weight: 600;
}

.variant {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  max-width: 100%;
  padding-bottom: 6px;
  color: var(--_fg-soft);
  font-size: var(--_font-size);
}

.variant-pick {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* the caption of a switch and a copy of it for every variant, in one cell: the
 * copies are laid out and never drawn, so the cell is as wide as the longest
 * caption from the first frame and the caption appears without moving anything */
.switch-caption {
  display: inline-grid;
  max-width: 100%;
  font-size: var(--_font-size-small);
}

.switch-caption > * {
  grid-area: 1 / 1;
}

.switching-copy {
  visibility: hidden;
}

.variant-select {
  padding: 4px 8px;
  border: 1px solid var(--_line);
  border-radius: calc(var(--_radius) / 2);
  background: var(--_bg-card);
  color: var(--_fg);
  font: inherit;
}

/* the controls of the knobs the panels of the page share, on a card as the
 * panels are, a row of controls (`control.css`) as the controls of a panel
 * are, so the Reset sits on the line of the selects. The padding under the
 * last line is the card's less the gap of a line, which that line carries. The
 * card is the container whose width picks the level of its grid */
.knobs {
  container: knobs / inline-size;
  padding: 12px 16px calc(12px - var(--_line-gap));
  border: 1px solid var(--_line);
  border-radius: var(--_radius);
  background: var(--_bg-card);
  box-shadow: var(--_shadow);
}

/*
 * Balanced rows of knobs at their natural width (`columns.ts`): the card holds
 * `fit` columns of 200px, which hold the label of an example, and the gap of
 * 16px between them, and its knobs take `ceil(n / ceil(n / fit))` of them, so
 * the rows are as even as the width allows. Each level of the card below is a
 * range of its inner width, from `fit * 200 + (fit - 1) * 16` px on, and reads
 * the columns of that level (`--_columns-<fit>`, which the shell computes from
 * its knobs) and starts a line at the knobs of that level (`.start-<fit>`). A
 * column is as wide as the card gives it up to 320px and no wider, so the card
 * is not filled beyond that; a control fills a phone. A Reset which has a
 * column of its own (`--_reset-<fit>`, `auto` or nothing) has one as wide as it
 * is, and it never takes width from a control.
 */
.knobs-grid.control-row {
  /* the columns keep their width and do not absorb what the card has beyond
   * them, the column of the Reset neither */
  justify-content: start;
  grid-template-columns: repeat(var(--_columns-1, 1), minmax(0, 320px)) var(--_reset-1,);
}

@container knobs (416px <= width < 632px) {
  .knobs-grid.control-row {
    grid-template-columns: repeat(var(--_columns-2), minmax(0, 320px)) var(--_reset-2,);
  }

  .knobs-grid > .start-2 {
    grid-column-start: 1;
  }
}

@container knobs (632px <= width < 848px) {
  .knobs-grid.control-row {
    grid-template-columns: repeat(var(--_columns-3), minmax(0, 320px)) var(--_reset-3,);
  }

  .knobs-grid > .start-3 {
    grid-column-start: 1;
  }
}

@container knobs (848px <= width < 1064px) {
  .knobs-grid.control-row {
    grid-template-columns: repeat(var(--_columns-4), minmax(0, 320px)) var(--_reset-4,);
  }

  .knobs-grid > .start-4 {
    grid-column-start: 1;
  }
}

@container knobs (1064px <= width < 1280px) {
  .knobs-grid.control-row {
    grid-template-columns: repeat(var(--_columns-5), minmax(0, 320px)) var(--_reset-5,);
  }

  .knobs-grid > .start-5 {
    grid-column-start: 1;
  }
}

@container knobs (1280px <= width < 1496px) {
  .knobs-grid.control-row {
    grid-template-columns: repeat(var(--_columns-6), minmax(0, 320px)) var(--_reset-6,);
  }

  .knobs-grid > .start-6 {
    grid-column-start: 1;
  }
}

@container knobs (1496px <= width < 1712px) {
  .knobs-grid.control-row {
    grid-template-columns: repeat(var(--_columns-7), minmax(0, 320px)) var(--_reset-7,);
  }

  .knobs-grid > .start-7 {
    grid-column-start: 1;
  }
}

@container knobs (width >= 1712px) {
  .knobs-grid.control-row {
    grid-template-columns: repeat(var(--_columns-8), minmax(0, 320px)) var(--_reset-8,);
  }

  .knobs-grid > .start-8 {
    grid-column-start: 1;
  }
}

/* the select of the scenarios takes a line of its own, above the knobs it
 * sets, in the first column, so it is as wide as the first of them under it */
.knobs-grid > .scenario {
  grid-column: 1;
}

.knobs-grid > .scenario + * {
  grid-column-start: 1;
}

/*
 * The rows a card spans are reserved before its panel has read anything, so a
 * card does not grow under the reader when the declaration and the first run
 * arrive. The head row holds the copy of the head of each panel of the row
 * (`.reserve`), which the browser lays out as the panel will. The body row
 * needs nothing: a panel reserves the height of its figure from its width
 * before it has an answer. The foot row holds one line of the provenance in
 * the line height of the panel (1.45), as a minimum of the track, since a
 * subgrid card ignores a `min-height` of its own: the track holds the line, the
 * padding and the border of the card, less half of the difference between the
 * gap of the grid and the gap of the panel (16px and 8px), which the subgrid
 * takes as a margin.
 */
.grid {
  --_card-pad: 16px;
  --_track-edge: calc(var(--_card-pad) + 1px - 4px);

  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 480px), 1fr));
  grid-auto-rows: auto auto minmax(calc(var(--_font-size-small) * 1.45 + var(--_track-edge)), auto);
  gap: 16px;
  /* a card which is no subgrid of its row, a live figure, is as high as what it draws */
  align-items: start;
}

/*
 * A card is three rows of the grid, the head, the body and the foot of its
 * panel, and the card, the panel element and the panel inside its shadow root
 * (`::part(panel)`) are subgrids of them: the heads of the panels of a row of
 * the grid share one row, so the plots of a row line up whatever the lines of
 * the titles above them and whatever sits below them. The gaps inside a card
 * are the panel's own, the gap between two rows of cards the grid's.
 */
.cell {
  display: grid;
  grid-row: span 3;
  grid-template-rows: subgrid;
  row-gap: 0;
  min-width: 0;
  padding: var(--_card-pad);
  border: 1px solid var(--_line);
  border-radius: var(--_radius);
  background: var(--_bg-card);
  box-shadow: var(--_shadow);
}

.cell > * {
  display: grid;
  grid-row: 1 / -1;
  grid-column: 1;
  grid-template-rows: subgrid;
  row-gap: 0;
}

/*
 * The copy of the head of the panel of a card, laid out on the rows of the card
 * as the panel is (a subgrid of the gap of the panel) and in the type of the
 * head of the panel (`SbmlsimPanel.ce.vue`, `.head`, `.title`, `.subtitle`),
 * and never drawn: it holds the head row at the height the head of the panel
 * takes before the panel has drawn it, and the panel is drawn over it.
 */
.cell > .reserve {
  visibility: hidden;
  pointer-events: none;
  row-gap: 8px;
}

.reserve-head {
  display: flex;
  grid-row: 1;
  flex-direction: column;
  gap: 2px;
  font-family: var(--_font);
  font-size: var(--_font-size);
  font-style: normal;
  font-weight: 400;
  line-height: 1.45;
  text-transform: none;
  letter-spacing: normal;
}

.reserve-title {
  font-size: 15px;
  font-weight: 600;
}

.reserve-subtitle {
  font-size: var(--_font-size);
}

.cell > ::part(panel) {
  display: grid;
  grid-row: 1 / -1;
  grid-template-rows: subgrid;
  row-gap: 8px;
  /* the card is the surface of a panel of the app, which paints its own */
  background: transparent;
}

/*
 * A switch of the variant: while the app of the variant is read, the panels
 * keep the figures of the variant before, dimmed, inert and hidden from a
 * screen reader, with the caption beside the switcher which names the variant
 * they are being switched to, so none of them is taken for a figure of it and
 * the reader
 * keeps the reference a switch is made to compare against; each panel then
 * holds its figure dimmed itself until it draws one of the new variant. An app
 * of a variant which cannot be read leaves no figure of the variant before:
 * the panels keep their room and are not drawn. Nothing of the page moves in
 * either.
 */
.grid.switching > .cell > *::part(figure),
.grid.switching > .cell > *::part(foot) {
  opacity: 0.35;
}

.grid.failed > .cell > :not(.reserve) {
  visibility: hidden;
}

/* read by a screen reader and drawn nowhere: the live region of a page switch */
.live {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.footer {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 12px;
  border-top: 1px solid var(--_line);
  color: var(--_fg-soft);
  font-size: var(--_font-size);
}

/* a citation carries a url, one word longer than a phone is wide at a large
   font, which would scroll the page sideways: it breaks after a slash or a dot of
   the url (`.url`), and a word only where it is longer than the line */
.footer p {
  margin: 0;
  overflow-wrap: break-word;
}

/* a url, a citation's or a DOI, and the name of a license are each one token of their line
   (`WrappedText`): an atom of the line, which moves to the next line whole where it does not fit
   and never breaks where a shorter line would hold it, `https://doi.org/10.5281/zenodo.` and
   `15427418`, or `CC BY-` and `SA 4.0`. Only a token longer than a whole line breaks inside, as
   far as the line is wide (`max-width`): a url after a slash or a dot and inside a segment only
   where the segment alone is longer than the line, never inside a number of a DOI (#62), the
   name of a license between its words, each kept whole. The token takes the underline of a link
   it is the text of, which an atom of a line does not inherit */
.url,
.license {
  display: inline-block;
  max-width: 100%;
  overflow-wrap: break-word;
  text-decoration: inherit;
}

.license .word {
  white-space: nowrap;
}

.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 0 16px;
}

/* the versions which simulated, a note under the facts of the information in the soft text of
   the notices below it and of the footer of the page: the body font and not a monospace, which
   drew it smaller than every line around it */
.simulated {
  color: var(--_fg-soft);
  font-size: var(--_font-size);
}

/* the provenance of the figures of the variant before a switch, dimmed as they are */
.simulated.held {
  opacity: 0.35;
}

.footer a {
  color: var(--_accent);
}

.error {
  margin: 0;
  color: var(--_error);
}

.pending {
  margin: 0;
  color: var(--_fg-soft);
}

:focus-visible {
  outline: 2px solid var(--_accent);
  outline-offset: 2px;
}

/* a page of small panels, many readouts side by side: as many columns as fit a card of 216px,
   five in the width of the shell of a page */
.grid.small {
  --_card-pad: 12px;

  /* five compact cards in the reading width of the shell: a card of 216px draws a plot of 192px,
     wider than the least figure of a small panel (`FIGURES` of the panel, 136px) */
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 216px), 1fr));
  /* the cards are compact, a head and a plot: the card of the settings says the line of the
     run of every panel, so the foot row keeps no room for one, and it holds an error or the
     line of a run which did not integrate alone */
  grid-auto-rows: auto;
  /* the cards of a row are subgrids of its rows and as high as the highest of them, so their
     plots line up; a card which is no subgrid, a wide one, is as high as what it draws */
  align-items: start;
}

/*
 * A compact card has no line of its run below its plot, so its foot row is empty, and a gap of
 * the grid between its rows would be a strip of blank above and below every plot. The rows of a
 * card are therefore laid out without a gap: its figure keeps 8px from its head and its foot, a
 * line of an error or of a run which did not integrate alone, 8px from its figure, by their
 * margins. The cards of two rows of the grid are 16px apart by the margin of each card under it,
 * which a subgrid adds to its last row; the grid gives back the margin of its last row of cards.
 */
.grid.small {
  row-gap: 0;
  margin-bottom: -16px;
}

.grid.small > .cell {
  margin-bottom: 16px;
}

.grid.small > .cell > ::part(panel),
.grid.small > .cell > .reserve {
  row-gap: 0;
}

.grid.small > .cell > ::part(figure) {
  margin-top: 8px;
}

.grid.small > .cell > ::part(foot) {
  margin-top: 8px;
}

/* on a phone, from a shell of 316px (the content of a phone of 360px is 328px), the small cards
   go two in a row, closer and with less padding: a card of 154 to 207px draws a figure of 136 to
   189px, whose tick labels, axis labels, legend and readout keep their sizes (the least figure
   of a small panel is 136px, `FIGURES` of the panel), where one card per row made a dashboard of
   a dozen readouts six screens high. A wide card, a map panel or a live figure, keeps the whole
   row */
@container (316px <= width < 448px) {
  .grid.small {
    --_card-pad: 8px;

    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: 8px;
    margin-bottom: -8px;
  }

  .grid.small > .cell {
    margin-bottom: 8px;
  }
}

/* a map panel or a live figure on a page of small panels takes the whole row: in the column of
   a small card its maps would be a stack of thumbnails far higher than every card beside it. The
   script puts it after the small cards which fill the row it was declared in (`ordered`), so the
   grid has no hole and its order is the order of the elements */
.grid > .cell.wide {
  grid-column: 1 / -1;
}

/*
 * A live figure is a figure of a paper, drawn by the renderer of sbmlsim-core in the height its
 * plots take, and has no plot of a panel to line up: its card is no subgrid of the rows of the
 * grid but a column of its own, as high as its figure, so it is never stretched to a higher card
 * beside it, and a card beside it is stretched by it no more than to the height of the row. Its
 * head is given by the app at once (`head`), so it keeps no copy of it.
 */
.grid > .cell.live-figure {
  display: flex;
  flex-direction: column;
  align-self: start;
}

.grid > .cell.live-figure > * {
  display: block;
}

.grid > .cell.live-figure > ::part(panel) {
  display: flex;
  flex-direction: column;
}

.grid > .cell.live-figure > .reserve {
  display: none;
}

/* the foot of a live figure keeps the room of the line of its run before its first answer, as
   the foot row of a subgrid card does, so no card grows when its answer arrives */
.grid > .cell.live-figure > ::part(foot) {
  min-height: calc(var(--_font-size-small) * 1.45);
}

/*
 * The stage of a page: the card of the knobs, the figure of the model on a page which draws it,
 * the card of the settings and the grid of the panels, one column of cards 16px apart.
 *
 * The figure of a model is above the grid, centred and at most 900px wide. A model drawing is
 * dense and wide: its labels are unreadable in a thumbnail and a reader cannot aim at an organ
 * he cannot read, so the figure takes the side column only where the column is at least 560px
 * wide, and the column grows with the shell from there (`max`, half of its width). The shell
 * has the reading width on this page as on every other one, so the head and the tabs do not
 * move when a reader switches to it. The grid beside it keeps a card of 480px at every width
 * the column is given. Whatever the width, the drawing is read at a readable size by enlarging
 * it (`<sbmlsim-figure>`); on a phone the figure is a preview which a tap enlarges.
 * No viewport unit: the app is embedded in a frame whose height is set from its content.
 */
.stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

/* the settings every plot of the page shares, a card of one line which wraps; the run line
   keeps its height empty, so the grid below does not move when the first answer arrives */
.settings {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  align-items: center;
  padding: 8px 16px;
  border: 1px solid var(--_line);
  border-radius: var(--_radius);
  background: var(--_bg-card);
  box-shadow: var(--_shadow);
  font-size: var(--_font-size-small);
}

/* the examples of a dashboard in the card of the settings: a line of their own, the select as
   wide as in the card of the knobs */
.settings-examples {
  flex: 1 0 100%;
}

.settings-examples > .scenario {
  max-width: 320px;
}

/* the line of the controls is as tall as the tallest of them whether or not the draws field is
   drawn, so hiding it moves nothing */
.settings > :not(.run) {
  box-sizing: border-box;
  min-height: 24px;
}

.setting.unread {
  visibility: hidden;
}

/* the draws of a page with a figure keep their room where its panels report none (`drawsHeld`
   in the script), at every width, so a pick moves nothing in the card */
.setting.absent {
  visibility: hidden;
}

/* the draws of a page with a figure before a pick: idle as the Clear selection and the Freeze
   beside them, which the hint of the card explains */
.setting.idle {
  opacity: 0.6;
}

/* the draws control is counted where the card measures whether its comparison controls fit its
   line (`fitSettings` in the script), drawn or not: it overrides the `display` of `v-show` */
.settings.measure .draws-setting {
  display: inline-flex !important;
}

/* a button of the settings card which is no reset, drawn as the reset is */
.action {
  padding: 3px 10px;
  border: 1px solid var(--_line);
  border-radius: 6px;
  background: var(--_bg-card);
  color: var(--_fg);
  font-family: inherit;
  font-size: var(--_font-size-small);
  cursor: pointer;
}

.action:hover:not(:disabled, [aria-disabled='true']) {
  border-color: var(--_accent);
  color: var(--_accent);
}

/* a button with nothing to do is drawn as one which does nothing and keeps its focus, as the
   reset of the card does */
.action:disabled,
.action[aria-disabled='true'] {
  color: var(--_fg-soft);
  cursor: default;
  opacity: 0.6;
}

/* the runs which are kept, each the dash its curves are drawn with and the state of the knobs it
   was frozen at, which is cut where it is longer than the room of the card: the whole state is
   the title of the chip */
/* the comparison controls of the page: on the line of the other settings where they fit there,
   else on a line of their own (`compareLine` in the script), which the frozen runs fill */
.compare {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.settings.compare-line .compare {
  flex-basis: 100%;
}

.frozen {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  min-width: 0;
}

.chip {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  max-width: 320px;
  padding: 2px 4px 2px 8px;
  border: 1px solid var(--_line);
  border-radius: 999px;
  background: var(--_bg-card);
  color: var(--_fg-soft);
  font-size: var(--_font-size-small);
}

.chip-dash {
  flex: none;
  width: 20px;
  height: 2px;
  color: var(--_fg-soft);
}

.chip-text {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.chip-drop,
.chip-all {
  padding: 0 4px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: var(--_fg-soft);
  font-family: inherit;
  font-size: var(--_font-size-small);
  line-height: 1.2;
  cursor: pointer;
}

.chip-all {
  padding: 2px 8px;
  border: 1px solid var(--_line);
}

.chip-drop:hover,
.chip-all:hover {
  color: var(--_accent);
}

.setting {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  color: var(--_fg-soft);
}

/* the Reset is centred on the line of the switch and the draws, where as an inline box it would
   sit on the baseline of the line, a pixel and a half above their middle */
.setting-reset {
  display: inline-flex;
  align-items: center;
}

.settings .draws {
  box-sizing: border-box;
  /* four digits, a number input's spin buttons, the padding and the border: the value is never clipped */
  width: calc(4ch + 28px);
  /* the line of the settings is a flex row, which must not squeeze the field below its width */
  flex: none;
  padding: 2px 6px;
  border: 1px solid var(--_line);
  border-radius: 6px;
  background: var(--_bg-card);
  color: var(--_fg);
  font: inherit;
}

.run {
  /* a line of its own at every width, so the answer of the first run adds no line to the card */
  flex: 1 0 100%;
  min-height: 1.5em;
  margin: 0;
  color: var(--_fg-soft);
  font-variant-numeric: tabular-nums;
}

.information a {
  color: var(--_accent);
}

/* the foot of the app, what the page slots in below it and the footer of the lab, laid out in
   the column as its content is */
.page-foot {
  display: contents;
}

.page-foot.veiled {
  visibility: hidden;
}

/* what the page slots in below the app: the soft text of the provenance footer, as items of the
   column; a rule of the page which sets the same wins, as on any slotted content */
::slotted([slot='footer']) {
  margin: 0;
  color: var(--_fg-soft);
  font-size: var(--_font-size);
}

/* the footer of the lab, the last item of the column: the disclaimer over one line of what the
   app is built with and whose lab develops it, its two parts at the two ends of the line and
   wrapped under each other where the column is too narrow for both, in the soft text of the
   provenance footer, its links underlined in the colour of the rule until a pointer is on them */
.lab {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 12px;
  border-top: 1px solid var(--_line);
  color: var(--_fg-soft);
  font-size: var(--_font-size);
}

.lab p {
  margin: 0;
}

.lab-line {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 2px 24px;
}

.lab a {
  color: inherit;
  text-decoration: underline;
  text-decoration-color: var(--_line);
  text-underline-offset: 2px;
}

.lab a:hover {
  color: var(--_accent);
  text-decoration-color: currentColor;
}

/* a link the page slots into the line is drawn as the links of the line whatever the page sets
   for its links, the accent of a documentation theme among them: a declaration of the page wins
   over one of `::slotted`, unless that one is important */
::slotted(a[slot^='footer-']) {
  color: inherit !important;
  text-decoration: underline !important;
  text-decoration-color: var(--_line) !important;
  text-underline-offset: 2px !important;
}

::slotted(a[slot^='footer-']:hover) {
  color: var(--_accent) !important;
  text-decoration-color: currentColor !important;
}

/* the page names the app before the libraries, one element of the slot after the other, and
   adds libraries after the ones of every app: the separators are the line's, so a page writes
   only its names and links. A separator is a box of its own, so the underline of a link it
   follows or leads does not run under it. A link the page slots is drawn as the links of the
   line; a link inside an element it slots is out of reach of the element and styled by the page,
   so a page slots its links themselves */
::slotted([slot='footer-app'])::after {
  content: ' · ';
  display: inline-block;
  white-space: pre;
}

::slotted([slot='footer-libraries'])::before {
  content: ', ';
  display: inline-block;
  white-space: pre;
}

.nowrap {
  white-space: nowrap;
}

/* the block the page fills: it keeps the spacing of the view and leaves everything else to the
   page, whose own styles reach what it slots in */
.information-host {
  color: var(--_fg-soft);
  font-size: var(--_font-size);
}

.information-host:not(:has(*)) {
  display: none;
}

.run.held {
  opacity: 0.5;
}

.information {
  padding: 16px;
  border: 1px solid var(--_line);
  border-radius: var(--_radius);
  background: var(--_bg-card);
  box-shadow: var(--_shadow);
}

.information > * {
  margin: 0 0 8px;
}

/* the drawing of the model as wide as the view, on a phone and on a desktop, at its aspect: a
   drawing higher than most of the window is shown whole within that height, and centred. It lies
   on the plate of a drawing (`--sbmlsim-drawing-bg`, white in a dark scheme), whose rim lies in
   the padding of the view and takes no width from the drawing */
.information > .information-figure {
  margin: 0 0 16px;
}

.information-figure > img {
  display: block;
  box-sizing: border-box;
  width: 100%;
  height: auto;
  max-height: 80vh;
  object-fit: contain;
  border-radius: 2px;
  background: var(--_drawing-bg);
  box-shadow: 0 0 0 6px var(--_drawing-bg);
  cursor: zoom-in;
}

/* the drawing in the view opens at full size: on a tap or a click, and by its button in its
   corner */
.information-figure {
  position: relative;
}

.drawing-open,
.drawing-close {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--_line);
  border-radius: var(--_radius);
  background: var(--_bg-card);
  color: var(--_fg-soft);
  cursor: pointer;
}

/* on the corner of the plate, over its rim and the padding of the view: a drawing keeps its
   margin empty more often than not, and a title in its corner is not hidden by the button */
.drawing-open {
  position: absolute;
  inset-block-start: -12px;
  inset-inline-end: -12px;
  box-shadow: var(--_shadow);
}

.drawing-open:hover,
.drawing-open:focus-visible,
.drawing-close:hover,
.drawing-close:focus-visible {
  border-color: var(--_accent);
  color: var(--_fg);
}

.drawing-open svg,
.drawing-close svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentcolor;
  stroke-width: 1.4;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* the drawing at full size: a dialog over the whole window, its head with the title and the close
   button above the drawing and not over it, and a stage which pans in both directions and is
   zoomed with two fingers */
.drawing-overlay {
  box-sizing: border-box;
  width: 100vw;
  max-width: none;
  height: 100dvh;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: var(--_bg-card);
  color: var(--_fg);
  overflow: hidden;
}

.drawing-overlay[open] {
  display: flex;
  flex-direction: column;
}

.drawing-head {
  display: flex;
  flex: none;
  gap: 8px;
  align-items: center;
  padding: 8px 12px;
  border-bottom: 1px solid var(--_line);
}

.drawing-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--_fg-soft);
  font-size: var(--_font-size-small);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.drawing-stage {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
  padding: 18px;
  overflow: auto;
  overscroll-behavior: contain;
  touch-action: pan-x pan-y pinch-zoom;
}

/* at the width the drawing states, or the width of the stage where that is wider, at its aspect;
   centred in a stage higher than it by its auto margins, which never push it out of reach */
.drawing-stage img {
  display: block;
  flex: none;
  box-sizing: border-box;
  width: 100%;
  max-width: none;
  height: auto;
  margin: auto;
  border-radius: 2px;
  background: var(--_drawing-bg);
  box-shadow: 0 0 0 6px var(--_drawing-bg);
}

/* a citation carries a url, which breaks after a slash or a dot on a phone as it does in the
   footer */
.information .citation {
  overflow-wrap: break-word;
}

/* a label in a column of its own and its values beside it, one a line; the column is as wide
   as the longest label, so the values of every fact start at one edge */
.information-facts {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 2px 16px;
}

.information-fact {
  display: contents;
}

.information-fact dt {
  grid-column: 1;
  color: var(--_fg-soft);
}

.information-fact dd {
  grid-column: 2;
  margin: 0;
  overflow-wrap: break-word;
}

.figure {
  display: block;
  box-sizing: border-box;
  width: 100%;
  max-width: 900px;
  min-width: 0;
  margin: 0 auto;
}

/* from a column of 560px, where the grid beside it keeps the room of one card of 480px:
   560 + 16 + 480 in the content of a shell of 16px padding. Half of the shell above it, which
   is the floor of 560px until the shell is 1120px wide and leaves the grid 480px at every
   width above it, up to the reading width of the shell. The card of the knobs spans both
   columns above them; a page without one starts the figure and the settings at the top */
@container (min-width: 1088px) {
  .stage.figured {
    grid-template-areas:
      'knobs knobs'
      'figure settings'
      'figure grid';
    grid-template-rows: auto auto 1fr;
    grid-template-columns: max(560px, 50%) minmax(0, 1fr);
  }

  .stage.figured.bare {
    grid-template-areas:
      'figure settings'
      'figure grid';
    grid-template-rows: auto 1fr;
  }

  .stage.figured > .knobs {
    grid-area: knobs;
  }

  .stage.figured > .figure {
    position: sticky;
    top: 16px;
    grid-area: figure;
    max-width: none;
    margin: 0;
  }

  .stage.figured > .settings {
    grid-area: settings;
    align-self: start;
  }

  .stage.figured > .grid {
    grid-area: grid;
  }

  /* an explorer: the card of every knob of the page beside the drawing, above the settings and
     the panels, so the drawing and the controls which set it are read side by side */
  .stage.figured.explorer {
    grid-template-areas:
      'figure knobs'
      'figure settings'
      'figure grid';
  }
}

/*
 * A dashboard, a page of small panels which draws the figure of its model, is one view of every
 * readout under the settings: the drawing and the cards of the knobs and of the settings share a
 * band above the panels, the drawing in the first half of the shell and the cards in the second,
 * and the panels take the whole width of the shell below it, five columns of small cards in the
 * reading width. The band is as high as the higher of its halves; the cards stay at its top, the
 * card of the settings alone is centred on the drawing, and they fit what they hold, never stretched to the height of a drawing which is higher than they are,
 * which drew a card of the settings half empty below its controls. The drawing is not sticky
 * here: the panels are read below it in about two screens, and a sticky band would cover a third
 * of them. The band takes a drawing of 400px and cards of 400px beside
 * it, 816 + 32 px of the shell; below that the page is the column of every page with a figure.
 */
@container (min-width: 848px) {
  .stage.figured.dashboard {
    grid-template-areas:
      'figure knobs'
      'figure settings'
      'grid grid';
    grid-template-rows: auto 1fr auto;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  }

  .stage.figured.dashboard.bare {
    grid-template-areas:
      'figure settings'
      'grid grid';
    grid-template-rows: auto auto;
  }

  .stage.figured.dashboard > .knobs {
    grid-area: knobs;
    align-self: start;
  }

  .stage.figured.dashboard > .figure {
    position: static;
    grid-area: figure;
    max-width: none;
    margin: 0;
  }

  .stage.figured.dashboard > .settings {
    grid-area: settings;
    align-self: start;
  }

  /* the card of the settings alone beside a drawing, whose regions open the knobs, is centred on
     it: a card at the top of a drawing almost twice its height left the half of the band below it
     blank, and a card centred on the drawing reads as its legend */
  .stage.figured.dashboard.bare > .settings {
    align-self: center;
  }

  .stage.figured.dashboard > .grid {
    grid-area: grid;
  }
}

/* a figure keeps the room on a phone, where the card is nearly the screen */
@container (max-width: 480px) {
  /* the tabs are closer on a phone, so the titles of an app of a few pages fit on one line */
  .nav {
    gap: 0;
  }

  .tab {
    padding-inline: 8px;
  }

  .grid {
    --_card-pad: 12px;
  }

  /* on a phone the unread draws field takes no room: its invisible placeholder would leave
     the Reset in the middle of a row, and the small reflow when the field appears is the
     lesser evil; wide layouts keep the placeholder so the card never changes height */
  .setting.unread {
    display: none;
  }
}
</style>

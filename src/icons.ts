/**
 * The icons of the knobs: one drawing per name of `KNOB_ICONS`, which a knob
 * names in its declaration (`PanelAxis.icon`) and the control of the knob
 * draws left of its label (`KnobControl.ce.vue`).
 *
 * The drawings are one family: a grid of 24 by 24, strokes of 2 in
 * `currentColor` with round caps and joins and no fill, the style of Lucide.
 * Eight of them are icons of Lucide (ISC; `clock` derives from Feather, MIT),
 * eight are drawn for this library in the same style (the drop of `blood-flow`
 * after the `droplet` of Lucide). The source and the license of each are in
 * `THIRD_PARTY_NOTICES.md`.
 *
 * The drawings are data and not markup: the control draws each shape as an
 * element of its own, so no text of a payload is ever inserted as markup, and
 * a name this library does not know draws nothing (`iconOf`).
 */

import { KNOB_ICONS } from './contract'
import type { KnobIcon } from './contract'

/** One shape of a drawing: a path, or a circle. */
export type IconShape =
  { tag: 'path'; d: string } | { tag: 'circle'; cx: number; cy: number; r: number }

/** A path of a drawing. */
function path(d: string): IconShape {
  return { tag: 'path', d }
}

/** A circle of a drawing. */
function circle(cx: number, cy: number, r: number): IconShape {
  return { tag: 'circle', cx, cy, r }
}

/** The drawing of every icon, by its name. */
export const ICONS: Readonly<Record<KnobIcon, readonly IconShape[]>> = {
  // drawn for sbmlsim-web: the liver from the front, its right lobe the larger
  liver: [
    path(
      'M5.5 4.5C10 4 15 4 19.8 4.6a1.5 1.5 0 0 1 1.1 2.3C18.2 11 14.4 13.7 10.8 15.3c-1.9.9-3 2.4-3.7 3.9a1.6 1.6 0 0 1-2.9.2C2.6 16 2.5 11.6 3 7.4a3.2 3.2 0 0 1 2.5-2.9Z',
    ),
    path('M12.5 4.3c0 2.6-.9 4.8-2.7 6.6'),
  ],
  // drawn for sbmlsim-web: a kidney and its ureter
  kidney: [
    path(
      'M12 3c-5 0-8 4-8 9s3 9 8 9c2.5 0 3.5-1.5 3.5-3 0-2-2.5-3.5-2.5-6s2.5-4 2.5-6c0-1.5-1-3-3.5-3Z',
    ),
    path('M13.5 12c3 0 5 2 5 5v4'),
  ],
  // Lucide `heart`
  heart: [
    path(
      'M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5',
    ),
  ],
  // drawn for sbmlsim-web: a drop of blood which flows on, the drop after Lucide `droplet`
  'blood-flow': [
    path(
      'M9 21a5.5 5.5 0 0 0 5.5-5.5c0-1.6-.8-3-2.3-4.3S9.4 8 9 6c-.4 2-1.7 3.9-3.2 5.2S3.5 13.9 3.5 15.5A5.5 5.5 0 0 0 9 21',
    ),
    path('M15 6h6'),
    path('m18 3 3 3-3 3'),
  ],
  // drawn for sbmlsim-web: a scalpel, its blade up and to the right
  scalpel: [
    path('m3 21 8-8'),
    path('M11 13 19 5c1.3-1.3 3.3-.3 2.6 1.4C20.3 9.6 17.3 12.6 14 14Z'),
  ],
  // Lucide `weight`
  'body-weight': [
    circle(12, 5, 3),
    path(
      'M6.5 8a2 2 0 0 0-1.905 1.46L2.1 18.5A2 2 0 0 0 4 21h16a2 2 0 0 0 1.925-2.54L19.4 9.5A2 2 0 0 0 17.48 8Z',
    ),
  ],
  // Lucide `cake`, with one candle for the three, which are too fine at the size of a label
  age: [
    path('M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8'),
    path('M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1'),
    path('M2 21h20'),
    path('M12 7v4'),
    path('M12 3h.01'),
  ],
  // Lucide `venus-and-mars`
  sex: [
    path('M10 20h4'),
    path('M12 16v6'),
    path('M17 2h4v4'),
    path('m21 2-5.46 5.46'),
    circle(12, 11, 5),
  ],
  // Lucide `pill`
  pill: [
    path('m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7'),
    path('m8.5 8.5 7 7'),
  ],
  // Lucide `clock`, which derives from Feather
  clock: [circle(12, 12, 10), path('M12 6v6l4 2')],
  // Lucide `utensils`
  food: [
    path('M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2'),
    path('M7 2v20'),
    path('M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7'),
  ],
  // drawn for sbmlsim-web: two capsules side by side
  'drug-interaction': [
    path('M13.1 8.15 8.15 13.1a3 3 0 0 1-4.25-4.25L8.85 3.9a3 3 0 0 1 4.25 4.25Z'),
    path('m10.62 10.62-4.24-4.24'),
    path('M20.1 15.15 15.15 20.1a3 3 0 0 1-4.25-4.25l4.95-4.95a3 3 0 0 1 4.25 4.25Z'),
    path('m17.62 17.62-4.24-4.24'),
  ],
  // drawn for sbmlsim-web: the double helix of DNA
  gene: [
    path('M7 2c0 5 10 5 10 10s-10 5-10 10'),
    path('M17 2c0 5-10 5-10 10s10 5 10 10'),
    path('M9.5 12h5'),
    path('M8.2 4.5h7.6'),
    path('M8.2 19.5h7.6'),
  ],
  // Lucide `thermometer`
  temperature: [path('M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0')],
  // drawn for sbmlsim-web: a centrifugal pump, its inlet at the hub and its outlet on top
  pump: [circle(11, 13, 7), path('M11 6h10v4'), path('M2 13h2'), circle(11, 13, 1.5)],
  // drawn for sbmlsim-web: O2
  oxygen: [circle(8.5, 10.5, 6.5), path('M16 16.2a2.5 2.5 0 1 1 4.3 1.8L16 21h5')],
}

/**
 * Get whether the labels of a group of knobs keep the room of an icon: where any knob of the group
 * names an icon this library draws, every label of the group starts after the room of one, so the
 * texts of the labels line up whether or not their knob has an icon; none where no knob has one.
 *
 * @param icons the names of the icons of the knobs of the group, `null` or absent for none
 * @returns whether the labels keep the room of an icon
 */
export function iconGutter(icons: readonly (string | null | undefined)[]): boolean {
  return icons.some((one) => iconOf(one ?? null) !== null)
}

/**
 * Get the drawing of the icon a knob names.
 *
 * @param name the `icon` of the declaration of a knob, `null` or absent for none
 * @returns the shapes of its drawing, `null` for a knob without an icon and for
 *   a name this library does not know, which draws nothing rather than a guess
 */
export function iconOf(name: string | null | undefined): readonly IconShape[] | null {
  if (typeof name !== 'string' || !(KNOB_ICONS as readonly string[]).includes(name)) {
    return null
  }
  return ICONS[name as KnobIcon]
}

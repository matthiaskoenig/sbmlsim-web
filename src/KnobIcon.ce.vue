<script setup lang="ts">
/*
 * The icon of a knob, drawn left of its label (`KnobControl.ce.vue`): the
 * drawing of the name the declaration of the knob gives (`icons.ts`), in the
 * colour of the label and a little taller than it, centred on its capitals, so
 * it sits on the first line of the label wherever the label wraps. It is an
 * image named by its name with spaces for its hyphens, e.g. `blood flow`, which
 * takes no focus; its drawing is no image of its own. The name is its `title`,
 * which a pointer shows as its tooltip and a screen reader reads as its name,
 * once: an `aria-label` beside it would read the same words again as its
 * description. It draws nothing for a
 * knob without an icon and for a name this library does not know, and keeps no
 * room then, but in a group of knobs some of which have an icon (`gutter`),
 * where it keeps the room of one, so the texts of the labels of the group line
 * up.
 *
 * It is a component of the element which draws it and no custom element of its
 * own, as the control of a knob is.
 */

import { computed } from 'vue'
import type { PropType } from 'vue'

import { iconOf } from './icons'
import type { IconShape } from './icons'

const props = defineProps({
  /** The name of the icon, `null` or absent for none. */
  name: { type: String as PropType<string | null>, default: null },
  /**
   * Whether a knob without an icon keeps the room of one, the gutter of a group of knobs some of
   * which have an icon (`iconGutter`), so the texts of their labels line up.
   */
  gutter: { type: Boolean, default: false },
})

/** The drawing of the icon, `null` for none. */
const shapes = computed<readonly IconShape[] | null>(() => iconOf(props.name))

/** The name of the icon as it is read, its hyphens spaces. */
const spoken = computed<string>(() => (props.name ?? '').replaceAll('-', ' '))
</script>

<template>
  <span v-if="shapes !== null" class="knob-icon" role="img" :title="spoken"
    ><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <template v-for="(shape, index) of shapes" :key="index">
        <path v-if="shape.tag === 'path'" :d="shape.d" />
        <circle v-else :cx="shape.cx" :cy="shape.cy" :r="shape.r" />
      </template></svg
  ></span>
  <span v-else-if="props.gutter" class="knob-icon knob-icon-gap" aria-hidden="true"></span>
</template>

<style>
/*
 * The icon is as high as the small text of the label and three pixels more, and centred on the
 * capitals of the label (`cap`), its offset a whole pixel where the browser rounds lengths, so its
 * strokes do not move by a fraction of a pixel with the font.
 */
.knob-icon {
  display: inline-block;
  width: calc(var(--_font-size-small) + 3px);
  height: calc(var(--_font-size-small) + 3px);
  margin-inline-end: 4px;
  vertical-align: calc((1cap - var(--_font-size-small) - 3px) / 2);
  vertical-align: round(calc((1cap - var(--_font-size-small) - 3px) / 2), 1px);
}

.knob-icon svg {
  display: block;
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>

<script setup lang="ts">
/**
 * A text whose urls break only after a slash or a dot (`textPieces` of
 * `breaks.ts`): its plain pieces are text, and every url is a `span.url` of
 * its segments with a `<wbr>` between two of them, so a line breaks there and
 * never inside a number of a DOI (#62). The shell styles `.url`.
 */

import { computed } from 'vue'

import { textPieces, urlSegments } from './breaks'
import type { TextPiece } from './breaks'

const props = defineProps<{
  /** The text, e.g. a citation. */
  text: string
  /** Whether the whole text is a url or a path such as a DOI, without its scheme. */
  url?: boolean
}>()

/** The pieces of the text, the whole text one url where it is one. */
const pieces = computed<TextPiece[]>(() =>
  props.url ? [{ text: props.text, segments: urlSegments(props.text) }] : textPieces(props.text),
)
</script>

<template>
  <template v-for="(piece, index) in pieces" :key="index"
    ><span v-if="piece.segments !== null" class="url"
      ><template v-for="(segment, at) in piece.segments" :key="at"
        ><wbr v-if="at > 0" />{{ segment }}</template
      ></span
    ><template v-else>{{ piece.text }}</template></template
  >
</template>

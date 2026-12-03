<script setup lang="ts">
/**
 * A text whose identifiers never break where a shorter line would hold them
 * (`breaks.ts`): its plain pieces are text, which wraps between its words,
 * every url is a `span.url` and the name of a license (`license`) a
 * `span.license`, each one token of its line, which the line moves to the next
 * line whole where it does not fit (#62). A url keeps the full stop after it in
 * its token, so a line never starts with it. Only a token longer than a whole
 * line breaks inside: a url after a slash or a dot, with a `<wbr>` between two
 * of its segments, and never inside a number of a DOI, the name of a license
 * between its words, which it keeps whole (`CC BY-SA 4.0` never as `CC BY-` and
 * `SA 4.0`). The shell styles `.url`, `.license` and `.word`.
 */

import { computed } from 'vue'

import { licensePieces, tailedPieces, textPieces, urlSegments } from './breaks'
import type { LicensePieces, TextPiece } from './breaks'

const props = defineProps<{
  /** The text, e.g. a citation. */
  text: string
  /** Whether the whole text is a url or a path such as a DOI, without its scheme. */
  url?: boolean
  /** Whether the text is a license, e.g. `Models: CC BY-SA 4.0`, whose name is a token. */
  license?: boolean
}>()

/** The pieces of the text, the whole text one url where it is one. */
const pieces = computed<TextPiece[]>(() =>
  props.url
    ? [{ text: props.text, segments: urlSegments(props.text) }]
    : tailedPieces(textPieces(props.text)),
)

/** The scope and the name of a license. */
const licensed = computed<LicensePieces>(() => licensePieces(props.text))
</script>

<template>
  <template v-if="props.license"
    >{{ licensed.scope
    }}<span class="license"
      ><template v-for="(word, at) in licensed.words" :key="at"
        ><template v-if="at > 0">{{ ' ' }}</template
        ><span class="word">{{ word }}</span></template
      ></span
    ></template
  >
  <template v-else
    ><template v-for="(piece, index) in pieces" :key="index"
      ><span v-if="piece.segments !== null" class="url"
        ><template v-for="(segment, at) in piece.segments" :key="at"
          ><wbr v-if="at > 0" />{{ segment }}</template
        ><span v-if="(piece.tail ?? '') !== ''" class="url-tail">{{ piece.tail }}</span></span
      ><template v-else>{{ piece.text }}</template></template
    ></template
  >
</template>

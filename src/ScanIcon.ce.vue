<script setup lang="ts">
/*
 * The icon of the scan of a knob: three curves which leave one point and part, a curve per
 * value, in the geometry of the icons of the knobs (`icons.ts`, a grid of 24 with strokes of 2
 * and round ends). The scan button of a knob (`KnobControl.ce.vue`) draws it, and so does the
 * hint of the legend of the scan (`ScanControl.ce.vue`), which names the button by it. It is no
 * image of its own: the element which draws it names what it does.
 */
</script>

<template>
  <svg class="scan-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M3 4v16h18" />
    <path d="M6 16c4 0 7-9 14-10" />
    <path d="M6 16c4 0 8-4 14-4" />
    <path d="M6 16c5 0 9 1 14 1" />
  </svg>
</template>

<style>
.scan-icon {
  display: inline-block;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>

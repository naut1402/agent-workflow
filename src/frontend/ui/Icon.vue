<script setup lang="ts">
/**
 * Shared action/status icon set — extends the `RailIcon.vue` pattern (name-prop +
 * switch/case inline SVG) beyond the sidebar rail. Each icon keeps the viewBox and
 * fill-or-stroke treatment of whichever original hand-drawn SVG it replaces, so no
 * path was redrawn when an icon moved here.
 */
type IconName =
  | 'chatBubble'
  | 'close'
  | 'bell'
  | 'archiveBox'
  | 'trash'
  | 'plus'
  | 'pencil'
  | 'copy'
  | 'link'
  | 'save'
  | 'star'
  | 'layout'
  | 'play'
  | 'stop'
  | 'chevronLeft'
  | 'chevronRight'
  | 'arrowUp'
  | 'paperclip'
  | 'info'
  | 'download'
  | 'upload'
  | 'eye'
  | 'spinner'
  | 'send'
  | 'swap'
  | 'refresh'

const props = withDefaults(defineProps<{ name: IconName; size?: number }>(), { size: 16 })

const VIEW_BOX: Record<IconName, string> = {
  chatBubble: '0 0 24 24',
  close: '0 0 16 16',
  bell: '0 0 16 16',
  archiveBox: '0 0 16 16',
  trash: '0 0 16 16',
  plus: '0 0 16 16',
  pencil: '0 0 16 16',
  copy: '0 0 16 16',
  link: '0 0 16 16',
  save: '0 0 16 16',
  star: '0 0 16 16',
  layout: '0 0 16 16',
  play: '0 0 16 16',
  stop: '0 0 16 16',
  chevronLeft: '0 0 16 16',
  chevronRight: '0 0 16 16',
  arrowUp: '0 0 16 16',
  paperclip: '0 0 16 16',
  // 24-grid, unlike the 16-grid icons around it — path kept verbatim from the
  // original hand-drawn SVG.
  info: '0 0 24 24',
  download: '0 0 16 16',
  upload: '0 0 16 16',
  eye: '0 0 16 16',
  // Same 24-grid as `info`: it replaces `info` in place, in the same button.
  spinner: '0 0 24 24',
  send: '0 0 16 16',
  swap: '0 0 16 16',
  refresh: '0 0 16 16',
}

const viewBox = VIEW_BOX[props.name]
</script>

<template>
  <svg :width="size" :height="size" :viewBox="viewBox" aria-hidden="true">
    <template v-if="name === 'chatBubble'">
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M20.5 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 20.5 12z"
      />
      <path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M8.5 10.5h7M8.5 13.5h4.5" />
    </template>
    <template v-else-if="name === 'close'">
      <path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M4 4l8 8M12 4l-8 8" />
    </template>
    <template v-else-if="name === 'bell'">
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="1.25"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M8 2.5c-2 0-3.2 1.5-3.2 3.6v1.8L3.5 10.6h9l-1.3-2.7V6.1C11.2 4 10 2.5 8 2.5z"
      />
      <path fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" d="M6.7 12.2a1.3 1.3 0 0 0 2.6 0" />
    </template>
    <template v-else-if="name === 'archiveBox'">
      <rect x="2" y="2" width="12" height="3" rx="1" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" />
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="1.25"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M3 5v7.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V5"
      />
      <path fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" d="M6.5 8.5h3" />
    </template>
    <template v-else-if="name === 'trash'">
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" d="M3.5 5h9M6 5V3.5h4V5M5 5l.5 8h5L11 5" />
    </template>
    <template v-else-if="name === 'plus'">
      <path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M8 3v10M3 8h10" />
    </template>
    <template v-else-if="name === 'pencil'">
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M9.5 3.5l3 3L5 14H2v-3L9.5 3.5zM8 5l3 3"
      />
    </template>
    <template v-else-if="name === 'copy'">
      <rect x="5.5" y="5.5" width="7" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.4" />
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" d="M3.5 10.5V3.5h7" />
    </template>
    <template v-else-if="name === 'link'">
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M6.5 9.5l3-3M7 4.5l1.3-1.3a2.6 2.6 0 0 1 3.7 3.7L10.7 8.2M9 11.5l-1.3 1.3a2.6 2.6 0 0 1-3.7-3.7L5.3 7.8"
      />
    </template>
    <template v-else-if="name === 'save'">
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M2.5 3.5a1 1 0 0 1 1-1h7L13.5 5.5v7a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9zM5 2.5v3.5h5V2.5M5 13.5V9.5h6v4"
      />
    </template>
    <template v-else-if="name === 'star'">
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="1.3"
        stroke-linejoin="round"
        d="M8 2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.2 4.4 13.1l.7-4L2.2 6.3l4-.6L8 2z"
      />
    </template>
    <template v-else-if="name === 'layout'">
      <rect x="2" y="4.5" width="4.5" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.3" />
      <rect x="9.5" y="4.5" width="4.5" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.3" />
      <path fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" d="M6.5 8h3" />
    </template>
    <template v-else-if="name === 'play'">
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" d="M5 3.2l7 4.8-7 4.8V3.2z" />
    </template>
    <template v-else-if="name === 'stop'">
      <rect x="4" y="4" width="8" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="1.4" />
    </template>
    <template v-else-if="name === 'chevronLeft'">
      <path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M10 3.5L5.5 8l4.5 4.5" />
    </template>
    <template v-else-if="name === 'chevronRight'">
      <path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M6 3.5L10.5 8 6 12.5" />
    </template>
    <template v-else-if="name === 'arrowUp'">
      <path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" d="M8 13V3.5M3.8 7.7L8 3.5l4.2 4.2" />
    </template>
    <template v-else-if="name === 'paperclip'">
      <path
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M11.5 7.5l-4.2 4.2a2.4 2.4 0 0 1-3.4-3.4l5-5a1.7 1.7 0 0 1 2.4 2.4l-5 5a.9.9 0 0 1-1.3-1.3l4.2-4.2"
      />
    </template>
    <!-- fill/stroke sit on each child, not the shared <svg>, unlike the icons above. -->
    <template v-else-if="name === 'info'">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" />
      <path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 11v5.5" />
      <path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 7.6v.6" />
    </template>
    <template v-else-if="name === 'download'">
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M8 2v7M5 6.5L8 9.5 11 6.5" />
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M3 11.5V13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1.5" />
    </template>
    <template v-else-if="name === 'upload'">
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M8 9.5v-7M5 5.5L8 2.5 11 5.5" />
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M3 11.5V13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1.5" />
    </template>
    <template v-else-if="name === 'eye'">
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" d="M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4-6.5-4-6.5-4z" />
      <circle cx="8" cy="8" r="1.8" fill="none" stroke="currentColor" stroke-width="1.4" />
    </template>
    <!-- Track + one arc, same 24-grid as `info` — the caller applies the spin
         animation (this component adds no effect classes of its own). -->
    <template v-else-if="name === 'spinner'">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2" opacity="0.25" />
      <path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M21 12a9 9 0 0 0-9-9" />
    </template>
    <template v-else-if="name === 'send'">
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M14 2L2 7.5l4.7 1.8L8.5 14 14 2zM6.7 9.3L14 2" />
    </template>
    <template v-else-if="name === 'swap'">
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M3 5.5h8M8.5 3L11 5.5L8.5 8" />
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M13 10.5H5M7.5 8L5 10.5L7.5 13" />
    </template>
    <template v-else-if="name === 'refresh'">
      <path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3" />
    </template>
  </svg>
</template>

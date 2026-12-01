<template>
  <button
    ref="launcher"
    class="agent-launcher"
    type="button"
    aria-haspopup="dialog"
    aria-controls="rime-agent-panel"
    :aria-expanded="open"
    :aria-label="open ? '关闭文档助手' : '打开文档助手'"
    :title="open ? '关闭文档助手' : '打开文档助手'"
    @click="open ? emit('close') : emit('open')"
  >
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      <path d="M20 12.5V16a3 3 0 0 1-3 3H9l-5 3V7a3 3 0 0 1 3-3h7" />
      <path d="m18 2 .9 2.6L21.5 5.5l-2.6.9L18 9l-.9-2.6-2.6-.9 2.6-.9Z" />
      <path d="M8 10h4m-4 4h8" />
    </svg>
    <span>问 AI</span>
  </button>

  <Teleport v-if="mounted && open" to="body">
    <div v-if="modal" class="agent-backdrop" aria-hidden="true" @click="dismissBackdrop"></div>
    <section
      id="rime-agent-panel"
      ref="panel"
      class="agent-panel"
      :class="{ 'is-wide': expanded, 'is-dragging': dragging }"
      :style="{ '--drawer-width': width + 'px' }"
      role="dialog"
      :aria-modal="modal && !captchaActive"
      aria-labelledby="rime-agent-title"
      tabindex="-1"
    >
      <header class="agent-bar">
        <h2 id="rime-agent-title">
          <img :src="withBase('/favicon.svg')" width="30" height="30" alt="" />
          <span>Oh My Rime 文档助手</span>
        </h2>
        <div class="agent-actions">
          <slot name="actions" />
          <button v-if="!mobile" type="button" :aria-pressed="expanded"
            :title="expanded ? '切换为右侧抽屉' : '宽屏展开'" :aria-label="expanded ? '切换为右侧抽屉' : '宽屏展开'"
            @click="expanded = !expanded">
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path v-if="expanded" d="M21 3l-7 7m0-6v6h6M3 21l7-7m0 6v-6H4" />
              <path v-else d="M14 10l7-7m-6 0h6v6M10 14l-7 7m6 0H3v-6" />
            </svg>
          </button>
          <button type="button" title="关闭 (Esc)" aria-label="关闭文档助手" @click="emit('close')">
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="1.8" stroke-linecap="round">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      </header>
      <slot />
      <div
        v-if="!modal"
        class="agent-resize"
        role="separator"
        tabindex="0"
        aria-label="调整对话宽度"
        aria-orientation="vertical"
        :aria-valuemin="minWidth"
        :aria-valuemax="maxWidth"
        :aria-valuenow="width"
        title="拖动或使用左右方向键调整宽度，双击恢复默认宽度"
        @pointerdown="startResize"
        @pointermove="moveResize"
        @lostpointercapture="finishResize"
        @dblclick="setWidth(defaultWidth)"
        @keydown.left.prevent="setWidth(width + 24)"
        @keydown.right.prevent="setWidth(width - 24)"
        @keydown.home.prevent="setWidth(minWidth)"
        @keydown.end.prevent="setWidth(maxWidth)"
      ></div>
    </section>
  </Teleport>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, withBase } from 'vitepress'

const props = defineProps({ open: Boolean, captchaActive: Boolean, returnFocusTo: Object })
const emit = defineEmits(['open', 'close'])
const route = useRoute()
const launcher = ref(null)
const panel = ref(null)
const mounted = ref(false)
const expanded = ref(false)
const viewportWidth = ref(1024)
const mobile = computed(() => viewportWidth.value <= 767)
const modal = computed(() => mobile.value || expanded.value)

const defaultWidth = 540
const minWidth = 360
const maxWidth = computed(() => Math.max(minWidth, Math.min(860, viewportWidth.value - 24)))
const preferredWidth = ref(defaultWidth)
const width = computed(() => Math.min(maxWidth.value, Math.max(minWidth, preferredWidth.value)))
const widthKey = 'oh-my-rime-agent-drawer-width'
const dragging = ref(false)
let drag

function setWidth(value) {
  preferredWidth.value = Math.round(Math.min(maxWidth.value, Math.max(minWidth, value)))
  try {
    localStorage.setItem(widthKey, String(preferredWidth.value))
  } catch { /* 存储不可用时仍可在本页调整宽度。 */ }
}

function startResize(event) {
  if (!event.isPrimary || event.button !== 0) return
  event.currentTarget.setPointerCapture(event.pointerId)
  drag = { id: event.pointerId, x: event.clientX, width: width.value }
  dragging.value = true
  event.preventDefault()
}

function moveResize(event) {
  if (drag?.id === event.pointerId) preferredWidth.value = drag.width + drag.x - event.clientX
}

function finishResize() {
  if (!drag) return
  drag = undefined
  dragging.value = false
  setWidth(width.value)
}

function syncViewport() {
  viewportWidth.value = window.innerWidth
  if (mobile.value) {
    finishResize()
    expanded.value = false
  }
}

function dismissBackdrop() {
  if (props.captchaActive) return
  if (mobile.value) emit('close')
  else expanded.value = false
}

// 等文档实际切换后再让出阅读空间，页内锚点和新标签页沿用浏览器行为。
watch(() => route.path, () => {
  if (props.open && modal.value && !route.data.isNotFound) dismissBackdrop()
})

function handleKeydown(event) {
  if (!props.open || props.captchaActive || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape') {
    emit('close')
    return
  }
  if (event.key !== 'Tab' || !modal.value || !panel.value) return
  const controls = Array.from(panel.value.querySelectorAll('button:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]'))
    .filter(el => el.getClientRects().length)
  const active = document.activeElement
  const first = controls[0]
  const last = controls.at(-1)
  if (!controls.includes(active) || (event.shiftKey ? active === first : active === last)) {
    event.preventDefault()
    const next = event.shiftKey ? last : first
    next?.focus()
  }
}

watch([() => props.open && modal.value, () => props.captchaActive], ([active, captchaActive], _, onCleanup) => {
  if (!active) return
  const app = document.getElementById('app')
  const wasInert = app?.inert
  const rootStyle = document.documentElement.style
  const previousOverflow = rootStyle.overflow
  if (app && !captchaActive) app.inert = true
  rootStyle.overflow = 'hidden'
  onCleanup(() => {
    if (app) app.inert = wasInert
    rootStyle.overflow = previousOverflow
  })
})

watch(() => props.open, open => {
  if (open) {
    const target = mobile.value ? panel.value : panel.value?.querySelector('textarea')
    target?.focus({ preventScroll: true })
  } else {
    finishResize()
    expanded.value = false
    const opener = props.returnFocusTo
    const target = opener?.isConnected && opener !== document.body ? opener : launcher.value
    target?.focus({ preventScroll: true })
  }
}, { flush: 'post' })

onMounted(() => {
  mounted.value = true
  syncViewport()
  try {
    const savedWidth = Number(localStorage.getItem(widthKey))
    if (Number.isFinite(savedWidth) && savedWidth >= minWidth) preferredWidth.value = savedWidth
  } catch { /* 存储不可用时使用默认宽度。 */ }
  window.addEventListener('resize', syncViewport)
  window.addEventListener('keydown', handleKeydown)
})

onUnmounted(() => {
  window.removeEventListener('resize', syncViewport)
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<style scoped>
.agent-launcher {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 32px;
  margin-left: 8px;
  padding: 0 10px;
  border: 1px solid color-mix(in srgb, var(--vp-c-brand-1) 32%, var(--vp-c-divider));
  border-radius: 8px;
  background: var(--vp-c-bg);
  color: var(--vp-c-brand-1);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}
.agent-launcher:hover, .agent-launcher[aria-expanded="true"] { background: var(--vp-c-brand-soft); }
.agent-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgb(14 24 30 / 38%);
}
.agent-panel {
  --ai-surface: var(--vp-c-bg);
  --ai-surface-chrome: var(--vp-c-bg-soft);
  --ai-surface-think: var(--vp-c-bg);
  --ai-surface-think-head: var(--vp-c-bg-alt);
  --ai-border: var(--vp-c-divider);
  --ai-border-subtle: var(--vp-c-divider);
  --ai-user-bg: linear-gradient(135deg, #008080, #0d6f75);
  --ai-user-border: rgb(0 128 128 / 22%);
  --ai-user-text: #fff;
  --ai-user-muted: rgb(255 255 255 / 78%);
  --ai-accent-solid: #008080;
  --ai-accent-solid-hover: #006b6b;
  --ai-accent-solid-text: #fff;
  --ai-success: #09835c;
  --ai-warning: #a14e05;
  position: fixed;
  inset: 12px 12px 12px auto;
  z-index: 101;
  width: var(--drawer-width);
  max-width: calc(100% - 24px);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--ai-border);
  border-radius: 18px;
  outline: none;
  background: var(--ai-surface);
  color: var(--vp-c-text-1);
  box-shadow: 0 18px 60px rgb(13 42 45 / 18%), 0 2px 10px rgb(13 42 45 / 8%);
}
.dark .agent-panel {
  --ai-user-bg: linear-gradient(135deg, #136d70, #0f5961);
  --ai-user-border: rgb(102 204 204 / 32%);
  --ai-accent-solid: #177c7e;
  --ai-accent-solid-hover: #1d9295;
  --ai-success: #34d399;
  --ai-warning: #fbbf24;
  box-shadow: 0 18px 60px rgb(0 0 0 / 45%);
}
.agent-panel.is-wide {
  inset: 0;
  margin: auto;
  width: min(920px, calc(100% - 48px));
  height: min(86dvh, 860px);
}
.agent-bar, .agent-bar h2, .agent-actions { display: flex; align-items: center; }
.agent-bar {
  justify-content: space-between;
  flex-shrink: 0;
  gap: 8px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--ai-border);
}
.agent-bar h2 {
  gap: 9px;
  margin: 0;
  font-size: 15px;
  line-height: 1.3;
  font-weight: 650;
}
.agent-actions { gap: 4px; }
.agent-actions :deep(button) {
  display: inline-grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  color: var(--vp-c-text-2);
}
.agent-actions :deep(button:hover:not(:disabled)) { background: var(--vp-c-default-soft); color: var(--vp-c-text-1); }
.agent-actions :deep(button:disabled) { opacity: .4; cursor: not-allowed; }
.agent-panel.is-dragging { user-select: none; }
.agent-resize {
  position: absolute;
  inset: 0 auto 0 0;
  width: 10px;
  display: grid;
  place-items: center;
  cursor: col-resize;
  touch-action: none;
}
.agent-resize::after {
  content: '';
  width: 3px;
  height: 40px;
  border-radius: 2px;
  background: var(--ai-border);
}
.agent-resize:is(:hover, :focus-visible)::after, .is-dragging .agent-resize::after { background: var(--vp-c-brand-1); }
.agent-launcher:focus-visible, .agent-actions :deep(button:focus-visible) { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
@media (max-width: 767px) {
  .agent-launcher { padding: 0; width: 32px; }
  .agent-launcher span { display: none; }
  .agent-panel, .agent-panel.is-wide {
    inset: auto 0 0;
    width: 100%;
    max-width: 100%;
    height: min(92dvh, calc(100dvh - env(safe-area-inset-top, 0px)));
    padding-bottom: env(safe-area-inset-bottom, 0px);
    border-radius: 18px 18px 0 0;
  }
}
</style>

<script setup>
import { computed } from 'vue'

const props = defineProps({ message: { type: Object, required: true } })

const expanded = computed(() => props.message.traceExpanded ??
  (props.message.traceStatus === 'running' && !props.message.text))

function toggleExpanded() {
  // Keep the reader's choice across stream events and closing/reopening the panel.
  props.message.traceExpanded = !expanded.value
}

const summary = computed(() => {
  const { steps, traceStatus, text } = props.message
  if (traceStatus === 'interrupted') return '处理已中断'
  if (traceStatus === 'running') {
    if (text) return '正在生成回答…'
    const active = steps.findLast(step => step.status === 'active')
    return active ? `正在${active.title}…` : '正在整理回答…'
  }
  const sources = new Set(steps.flatMap(step => (step.sources || []).map(source => source.href || source.path || source.title)))
  if (sources.size) return `已参考 ${sources.size} 篇文档`
  return '处理过程'
})

const states = {
  active: '进行中',
  done: '已完成',
  interrupted: '已中断',
  empty: '无结果',
  error: '失败'
}
</script>

<template>
  <div class="trace" :class="message.traceStatus">
    <button type="button" class="trace-toggle" :aria-expanded="expanded" @click="toggleExpanded">
      <span class="indicator" aria-hidden="true"></span>
      <span class="summary">{{ summary }}</span>
      <span class="step-count">{{ message.steps.length }} 步</span>
      <svg class="chevron" :class="{ expanded }" width="14" height="14" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <path d="m8 10 4 4 4-4" />
      </svg>
    </button>
    <ol v-if="expanded" class="steps" aria-label="处理步骤">
      <li v-for="(step, index) in message.steps" :key="index" class="step" :class="step.status">
        <div class="step-head">
          <strong>{{ step.title }}</strong>
          <span class="state">{{ states[step.status] }}</span>
        </div>
        <div v-if="step.detail" class="detail">{{ step.detail }}</div>
        <ul v-if="step.queries?.length" class="queries" aria-label="检索词">
          <li v-for="query in step.queries" :key="query">{{ query }}</li>
        </ul>
        <ul v-if="step.sources?.length" class="sources" aria-label="参考文档">
          <li v-for="source in step.sources" :key="source.href || source.path || source.title">
            <a v-if="source.href" :href="source.href" :target="source.external ? '_blank' : undefined"
              :rel="source.external ? 'noopener noreferrer' : undefined">
              {{ source.title }}
            </a>
            <span v-else>{{ source.title }}</span>
          </li>
        </ul>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.trace {
  width: 100%;
  overflow: hidden;
  border: 1px solid var(--ai-border);
  border-radius: 10px;
  background: var(--ai-surface-think);
  font-size: 12px;
  line-height: 1.5;
}

.trace-toggle, .step-head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.trace-toggle {
  width: 100%;
  padding: 9px 12px;
  background: var(--ai-surface-think-head);
  color: var(--vp-c-text-2);
  text-align: left;
  cursor: pointer;
}

.trace-toggle:focus-visible, .sources a:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: -2px;
}

.summary {
  flex: 1;
  color: var(--vp-c-text-1);
  font-weight: 550;
}

.indicator, .step::before {
  width: 7px;
  height: 7px;
  flex: none;
  border-radius: 50%;
  background: var(--ai-success);
}

.running .indicator, .step.active::before { background: var(--vp-c-brand-1); }
.interrupted .indicator, .step:is(.interrupted, .error, .empty)::before { background: var(--ai-warning); }
.chevron.expanded { transform: rotate(180deg); }
.step-count, .state { color: var(--vp-c-text-2); font-size: 11px; white-space: nowrap; }

.steps {
  margin: 0;
  padding: 12px;
  max-height: 16rem;
  overflow: auto;
  list-style: none;
  border-top: 1px solid var(--ai-border-subtle);
  scrollbar-width: thin;
}

.step {
  position: relative;
  padding: 0 0 12px 18px;
  overflow-wrap: anywhere;
}

.step:last-child { padding-bottom: 0; }
.step:not(:last-child)::after {
  content: '';
  position: absolute;
  top: 14px;
  bottom: -3px;
  left: 3px;
  border-left: 1px solid var(--ai-border);
}

.step::before {
  content: '';
  position: absolute;
  left: 0;
  top: 5px;
}

.step-head strong { color: var(--vp-c-text-1); }
.detail, .queries, .sources { color: var(--vp-c-text-2); }
.queries { margin: 4px 0 0; padding-left: 1.4em; list-style: disc; }
.sources {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin: 5px 0 0;
  padding: 0;
  list-style: none;
}

.sources a { color: var(--vp-c-brand-1); text-decoration: underline; }
</style>

<script setup>
import { computed, ref } from 'vue'

const props = defineProps({ lang: { type: String, default: 'zh' } })
const selected = ref(0)
const translations = {
  zh: {
    label: '向文档助手提问',
    send: '直接提问',
    edit: '先编辑问题',
    open: '打开文档助手',
    prompts: [
      'Windows 上如何部署薄荷拼音？',
      '如何启用小鹤双拼？',
      '更新薄荷拼音时如何保留自定义配置？'
    ]
  },
  en: {
    label: 'Ask the documentation assistant',
    send: 'Send question',
    edit: 'Edit first',
    open: 'Open assistant',
    prompts: [
      'How do I deploy Oh My Rime on Windows?',
      'How do I enable Xiaohe double pinyin?',
      'How can I keep my settings when updating Oh My Rime?'
    ]
  }
}
const copy = computed(() => translations[props.lang] || translations.zh)

function ask(event, prompt, autoSend = false) {
  const trigger = event.submitter || event.currentTarget
  trigger.dispatchEvent(new CustomEvent('oh-my-rime:ask', { bubbles: true, detail: { prompt, autoSend } }))
}
</script>

<template>
  <form class="guide-questions" @submit.prevent="ask($event, copy.prompts[selected], true)">
    <label>
      <span>{{ copy.label }}</span>
      <select v-model="selected">
        <option v-for="(prompt, index) in copy.prompts" :key="prompt" :value="index">{{ prompt }}</option>
      </select>
    </label>
    <div class="question-actions">
      <button type="submit" class="primary">{{ copy.send }}</button>
      <button type="button" @click="ask($event, copy.prompts[selected])">{{ copy.edit }}</button>
      <button type="button" class="open" @click="ask($event)">{{ copy.open }}</button>
    </div>
  </form>
</template>

<style scoped>
.guide-questions {
  margin: 20px 0;
  padding: 14px 16px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 10px;
  background: var(--vp-c-bg-soft);
  font-size: 14px;
}
.guide-questions label { display: grid; gap: 8px; font-weight: 600; }
.guide-questions select {
  width: 100%;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  background: var(--vp-c-bg);
  font: inherit;
  font-weight: 400;
  color: var(--vp-c-text-1);
  appearance: auto;
}
.question-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.question-actions button {
  padding: 4px 10px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 6px;
  background: var(--vp-c-bg);
  font: inherit;
  line-height: 1.6;
  cursor: pointer;
}
.question-actions .primary {
  border-color: transparent;
  background: var(--vp-button-brand-bg);
  color: var(--vp-button-brand-text);
}
.question-actions .open {
  margin-inline-start: auto;
  background: transparent;
  border-color: transparent;
  color: var(--vp-c-brand-1);
}
.question-actions button:hover { border-color: var(--vp-c-brand-1); }
.guide-questions :is(select, button):focus-visible { outline: 2px solid var(--vp-c-brand-1); outline-offset: 2px; }
</style>

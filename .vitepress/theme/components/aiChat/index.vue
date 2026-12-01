<template>
  <ChatPanel
    :open="isOpen"
    :captcha-active="captchaState.isVerifying"
    :return-focus-to="openedFrom"
    @open="openChat"
    @close="closeChat"
  >
    <template #actions>
      <button
        type="button"
        title="新建对话"
        aria-label="新建对话"
        :disabled="captchaState.isVerifying || (!messages.length && !inputMessage)"
        @click="resetChat"
      >
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6" />
          <path d="m16 4 4 4m-9 5-1 4 4-1 7-7a2.8 2.8 0 0 0-4-4z" />
        </svg>
      </button>
    </template>

    <div class="chat-body">
      <div ref="messagesContainer" class="ai-chat-messages" @scroll.passive="handleScroll">
        <div v-if="!messages.length" class="chat-welcome">
          <h3>有什么 Rime 配置问题？</h3>
          <div class="welcome-description" v-html="convertToHtml(welcomeMessage)"></div>
          <div class="quick-prompts-list" aria-label="常见问题">
            <button
              v-for="prompt in quickPrompts"
              :key="prompt"
              type="button"
              class="quick-prompt-chip"
              :disabled="isBusy || Boolean(inputMessage.trim())"
              @click="sendMessage(prompt)"
            >
              <span>{{ prompt }}</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>

        <article v-for="(message, index) in messages" :key="index" :class="['message', message.type]">
          <div class="message-content">
            <div v-if="message.type === 'user'" class="message-text">{{ message.text }}</div>
            <template v-else>
              <AgentTrace v-if="message.steps?.length" :message="message" />
              <div v-else-if="!message.text && isLoading && index === messages.length - 1"
                class="agent-connecting" role="status">
                <span class="agent-spinner" aria-hidden="true"></span>
                正在连接 Oh My Rime Agent…
              </div>
              <div v-if="message.html" class="message-text" v-html="message.html"></div>
              <div v-if="message.stopped" class="reply-status" role="status">已停止生成</div>
              <div v-if="message.error" class="chat-error" role="status">
                {{ message.error }}
                <button type="button" class="retry-button" :disabled="isBusy" @click="retryMessage(index)">
                  重新回答
                </button>
              </div>
            </template>

            <div v-if="message.type === 'user' || !(isLoading && index === messages.length - 1)" class="message-footer">
              <span class="message-time">{{ formatTime(message.timestamp) }}</span>
              <span v-if="message.usage?.total_tokens != null" class="message-usage">
                {{ message.usage.total_tokens.toLocaleString() }} tokens
              </span>
              <button v-if="message.type === 'ai' && message.text" type="button" class="copy-button"
                :class="{ copied: copiedIndex === index }" @click="copyMessage(message.text, index)"
                :aria-label="copiedIndex === index ? '已复制回答' : '复制回答'">
                <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                  <path v-if="copiedIndex === index" d="m4 12 5 5L20 6" />
                  <template v-else>
                    <rect x="8" y="8" width="12" height="13" rx="2" />
                    <path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2" />
                  </template>
                </svg>
                {{ copiedIndex === index ? '已复制' : '复制' }}
              </button>
            </div>
          </div>
        </article>
      </div>

      <button v-if="showScrollBottom" type="button" class="scroll-bottom" @click="scrollToBottom"
        aria-label="滚动到最新消息" title="回到最新消息">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 4v15m-6-6 6 6 6-6" />
        </svg>
      </button>
    </div>

    <form class="ai-chat-input" @submit.prevent="sendMessage()">
      <qCloudCaptcha :app-id="captchaAppId" :enabled="enableCaptcha" :show="captchaState.isVerifying"
        :animation="true" global-mode @success="handleCaptchaSuccess" @cancel="handleCaptchaCancel"
        @error="handleCaptchaError" />
      <div v-if="isMessageTooLong" class="chat-error" role="status">
        问题不能超过 {{ MAX_AGENT_MESSAGE_CHARS }} 字符，请缩短后发送。
      </div>
      <div v-else-if="captchaError" class="chat-error" role="status">{{ captchaError }}</div>

      <div class="input-container">
        <textarea ref="textareaRef" v-model="inputMessage" rows="1" aria-label="输入问题"
          :disabled="captchaState.isVerifying" :placeholder="captchaState.isVerifying ? '请先完成验证码验证…' : '输入你的 Rime 配置问题…'"
          @input="resizeTextarea" @keydown="handleKeydown($event, sendMessage)"></textarea>
        <div class="composer-toolbar">
          <span class="composer-hint">Enter 发送 · Shift + Enter 换行</span>
          <button v-if="isLoading" type="button" class="stop-button" @click="stopGeneration" title="停止生成" aria-label="停止生成">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <rect x="5" y="5" width="14" height="14" rx="2" />
            </svg>
          </button>
          <button v-else id="rag-send" type="submit" class="send-button" title="发送问题" aria-label="发送问题"
            :disabled="!inputMessage.trim() || isMessageTooLong || captchaState.isVerifying">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 19V5m-7 7 7-7 7 7" />
            </svg>
          </button>
        </div>
      </div>
    </form>
  </ChatPanel>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import qCloudCaptcha from '../captcha/qCloudCaptcha.vue'
import AgentTrace from './AgentTrace.vue'
import ChatPanel from './ChatPanel.vue'
import { AgentChatError, useAgentChat } from './composables/useAgentChat'
import { useCaptcha } from './composables/useCaptcha'
import { MAX_AGENT_MESSAGE_CHARS, useChat } from './composables/useChat'
import { useMarkdown } from './composables/useMarkdown'

const quickPrompts = [
  '如何在 macOS 上部署薄荷？',
  '如何修改候选词数量和横排显示？',
  '怎么切换小鹤双拼或开启模糊音？',
  '修改自定义配置后不生效怎么排查？'
]

const props = defineProps({
  apiUrl: { type: String, default: '/api/v1/agent/chat/stream' },
  maxHistoryTurns: { type: Number, default: 3 },
  welcomeMessage: { type: String, default: '我可以帮你查阅薄荷文档、定位配置文件，或排查自定义设置未生效的原因。' },
  captchaAppId: { type: String, default: '1234567890' },
  enableCaptcha: { type: Boolean, default: false }
})

const { convertToHtml } = useMarkdown()
const {
  isOpen, inputMessage, messages, isLoading, messagesContainer, textareaRef,
  getAgentContext, scrollToBottom, smartScrollToBottom, showScrollBottom, handleScroll,
  resetMessages, addUserMessage, addAiMessagePlaceholder, addCompletedTurn, trimHistory,
  handleKeydown, formatTime
} = useChat()
const { sendAgentMessage, resetConversation } = useAgentChat(convertToHtml, smartScrollToBottom)
const { captchaState, clearCaptchaFields, onCaptchaSuccess, triggerCaptcha, resetCaptchaVerifying } = useCaptcha()

const isMessageTooLong = computed(() => inputMessage.value.trim().length > MAX_AGENT_MESSAGE_CHARS)
const isBusy = computed(() => isLoading.value || captchaState.value.isVerifying)
const copiedIndex = ref(-1)
const captchaError = ref('')
const openedFrom = shallowRef(null)
let copyTimer
let pendingRequest
let activeRequest

async function copyMessage(text, index) {
  if (!navigator.clipboard) return
  try {
    await navigator.clipboard.writeText(text)
    copiedIndex.value = index
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => { copiedIndex.value = -1 }, 1800)
  } catch {
    copiedIndex.value = -1
  }
}

function resizeTextarea() {
  const textarea = textareaRef.value
  if (!textarea) return
  textarea.style.height = 'auto'
  textarea.style.height = Math.min(textarea.scrollHeight, 120) + 'px'
}

function openChat(trigger) {
  if (isOpen.value) return
  openedFrom.value = trigger instanceof HTMLElement ? trigger : document.activeElement
  isOpen.value = true
  nextTick(() => {
    scrollToBottom()
    resizeTextarea()
  })
}

function askFromDocument(event) {
  openChat(event.target)
  const { prompt, autoSend } = event.detail || {}
  if (typeof prompt !== 'string' || !prompt.trim() || captchaState.value.isVerifying) return
  const question = prompt.trim()
  if (autoSend === true && !isLoading.value && question.length <= MAX_AGENT_MESSAGE_CHARS) {
    sendMessage(question)
    return
  }

  const draft = inputMessage.value.trimEnd()
  if (draft !== question && !draft.endsWith('\n\n' + question)) {
    inputMessage.value = draft ? draft + '\n\n' + question : question
  }
  nextTick(() => {
    resizeTextarea()
    textareaRef.value?.focus({ preventScroll: true })
  })
}

function closeChat() {
  handleCaptchaCancel()
  isOpen.value = false
}

function resetChat() {
  if (captchaState.value.isVerifying) return
  activeRequest?.abort()
  activeRequest = undefined
  isLoading.value = false
  clearCaptchaFields()
  captchaError.value = ''
  copiedIndex.value = -1
  resetConversation()
  resetMessages()
  nextTick(() => {
    resizeTextarea()
    textareaRef.value?.focus()
  })
}

function handleCaptchaSuccess(data) {
  if (!captchaState.value.isVerifying) return
  resetCaptchaVerifying()
  onCaptchaSuccess(data, proceedWithMessage)
}

function handleCaptchaCancel() {
  if (!captchaState.value.isVerifying) return
  if (!inputMessage.value && pendingRequest?.retryIndex == null) {
    inputMessage.value = pendingRequest?.message || ''
  }
  pendingRequest = undefined
  resetCaptchaVerifying()
  clearCaptchaFields()
  nextTick(resizeTextarea)
}

function handleCaptchaError() {
  if (!captchaState.value.isVerifying) return
  handleCaptchaCancel()
  captchaError.value = '验证码未能完成，请重试。'
}

function sendMessage(prompt, retryIndex) {
  const message = (prompt ?? inputMessage.value).trim()
  if (!message || message.length > MAX_AGENT_MESSAGE_CHARS || isBusy.value) return
  captchaError.value = ''
  pendingRequest = { message, retryIndex, clearMatchingDraft: prompt === undefined || retryIndex !== undefined }
  triggerCaptcha(props.enableCaptcha, proceedWithMessage)
}

function retryMessage(index) {
  sendMessage(messages.value[index - 1].text, index)
}

function stopGeneration() {
  activeRequest?.abort()
}

async function proceedWithMessage() {
  if (!pendingRequest) return
  const { message, retryIndex, clearMatchingDraft } = pendingRequest
  pendingRequest = undefined

  // Retry the last failed turn in place. An older question starts a new turn.
  const replaceLast = retryIndex === messages.value.length - 1
  if (!replaceLast) addUserMessage(message)
  const aiMessageIndex = addAiMessagePlaceholder(replaceLast ? retryIndex : undefined)
  if (clearMatchingDraft && inputMessage.value.trim() === message) inputMessage.value = ''
  copiedIndex.value = -1
  isLoading.value = true
  const request = new AbortController()
  activeRequest = request
  nextTick(() => {
    scrollToBottom()
    resizeTextarea()
  })

  try {
    await sendAgentMessage({
      apiUrl: props.apiUrl,
      message,
      context: getAgentContext(props.maxHistoryTurns, window.location.href),
      aiMessageIndex,
      messages,
      onComplete: answer => {
        if (activeRequest === request && !request.signal.aborted) {
          addCompletedTurn(message, answer)
          trimHistory(props.maxHistoryTurns)
        }
      },
      signal: request.signal,
      captchaData: props.enableCaptcha ? captchaState.value : null
    })
  } catch (error) {
    if (activeRequest !== request) return
    const reply = messages.value[aiMessageIndex]
    if (request.signal.aborted) {
      reply.stopped = true
    } else {
      const connectionError = reply.text ? '回复中断，已保留收到的内容。' : '连接 AI 服务失败，请稍后重试。'
      reply.error = error instanceof AgentChatError ? error.message : connectionError
      if (['captcha_required', 'captcha_unavailable'].includes(error?.code) && !inputMessage.value) {
        inputMessage.value = message
        nextTick(resizeTextarea)
      }
    }
  } finally {
    if (activeRequest === request) {
      activeRequest = undefined
      isLoading.value = false
      clearCaptchaFields()
      smartScrollToBottom()
    }
  }
}

onMounted(() => window.addEventListener('oh-my-rime:ask', askFromDocument))
onUnmounted(() => {
  window.removeEventListener('oh-my-rime:ask', askFromDocument)
  activeRequest?.abort()
  activeRequest = undefined
  clearTimeout(copyTimer)
})
</script>

<style scoped src="./aiChat.styles.css"></style>

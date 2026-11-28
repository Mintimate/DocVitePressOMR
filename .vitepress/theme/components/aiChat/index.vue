<template>
  <div class="ai-chat-container" ref="chatContainerRef">
    <!-- AI按钮 -->
    <button
      type="button"
      class="ai-chat-button"
      @click="lazyToggleChat"
      :class="{ active: isOpen }"
      title="AI Assistant"
      aria-label="打开 AI 助手"
    >
      <svg t="1754120888533" class="icon" viewBox="0 0 1024 1024" version="1.1" xmlns="http://www.w3.org/2000/svg"
        p-id="4656" width="20" height="20">
        <path d="M0 0h1024v1024H0z" fill="#D4D4D4" fill-opacity="0" p-id="4657"></path>
        <path d="M387.657143 394.971429l-65.828572 160.914285h124.342858l-58.514286-160.914285z" fill="currentColor"
          p-id="4658"></path>
        <path
          d="M658.285714 0H365.714286C160.914286 0 0 160.914286 0 365.714286v292.571428c0 204.8 160.914286 365.714286 365.714286 365.714286h292.571428c204.8 0 365.714286-160.914286 365.714286-365.714286V365.714286c0-204.8-160.914286-365.714286-365.714286-365.714286zM497.371429 694.857143l-29.257143-87.771429H307.2l-36.571429 87.771429h-58.514285l138.971428-365.714286h65.828572l138.971428 365.714286h-58.514285z m153.6 0h-58.514286v-365.714286h51.2v365.714286z m124.342857 0h-51.2v-365.714286h51.2v365.714286z"
          fill="currentColor" p-id="4659"></path>
      </svg>
    </button>

    <!-- 聊天窗口 -->
    <div v-if="isOpen" class="ai-chat-window" ref="chatWindowRef" :style="windowStyle">
      <!-- 调整大小手柄 -->
      <div class="resize-handle" @mousedown.prevent="startResize" title="拖拽调整窗口大小"></div>

      <div class="ai-chat-header">
        <h2 class="ai-header-title">
          <span class="ai-header-badge" aria-hidden="true">
            <svg t="1754120888533" class="icon" viewBox="0 0 1024 1024" version="1.1" xmlns="http://www.w3.org/2000/svg"
              p-id="4656" width="16" height="16">
              <path d="M0 0h1024v1024H0z" fill="#D4D4D4" fill-opacity="0" p-id="4657"></path>
              <path d="M387.657143 394.971429l-65.828572 160.914285h124.342858l-58.514286-160.914285z"
                fill="currentColor" p-id="4658"></path>
              <path
                d="M658.285714 0H365.714286C160.914286 0 0 160.914286 0 365.714286v292.571428c0 204.8 160.914286 365.714286 365.714286 365.714286h292.571428c204.8 0 365.714286-160.914286 365.714286-365.714286V365.714286c0-204.8-160.914286-365.714286-365.714286-365.714286zM497.371429 694.857143l-29.257143-87.771429H307.2l-36.571429 87.771429h-58.514285l138.971428-365.714286h65.828572l138.971428 365.714286h-58.514285z m153.6 0h-58.514286v-365.714286h51.2v365.714286z m124.342857 0h-51.2v-365.714286h51.2v365.714286z"
                fill="currentColor" p-id="4659"></path>
            </svg>
          </span>
          <span>Oh My Rime</span>
          <span class="ai-header-tag">Agent</span>
        </h2>

        <div class="ai-header-actions">
          <button
            v-if="messages.length > 1"
            type="button"
            class="header-action-button"
            :disabled="isLoading"
            @click="handleResetChat"
            title="新建对话"
            aria-label="新建对话"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
              <path d="M3 3v5h5" />
            </svg>
          </button>
          <button
            type="button"
            class="close-button"
            @click="handleCloseChat"
            title="关闭"
            aria-label="关闭窗口"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>
      </div>

      <div class="ai-chat-messages" ref="messagesContainer">
        <div
          v-for="(message, index) in messages"
          :key="index"
          :class="['message', message.type, { 'has-trace': Boolean(message.thinkContent) }]"
        >
          <div class="message-content">
            <!-- 思考内容区域 -->
            <div
              v-if="message.thinkContent"
              :class="['think-section', `is-${message.thinkStatus || 'done'}`, { 'is-expanded': message.thinkExpanded }]"
            >
              <button
                type="button"
                class="think-header"
                @click="toggleThink(index)"
                :aria-expanded="Boolean(message.thinkExpanded)"
              >
                <span class="think-state-icon" aria-hidden="true">
                  <span v-if="message.thinkStatus === 'running'" class="think-spinner"></span>
                  <svg v-else-if="message.thinkStatus === 'interrupted'" width="14" height="14" viewBox="0 0 24 24"
                    fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 8v4" />
                    <path d="M12 16h.01" />
                  </svg>
                  <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                    stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="9" />
                    <path d="m8.5 12.5 2.3 2.3 4.7-5.1" />
                  </svg>
                </span>
                <span class="think-label">{{ message.thinkSummary || 'AI 思考过程' }}</span>
                <span v-if="message.thinkStepCount" class="think-count">{{ message.thinkStepCount }} 步</span>
                <span class="think-status">{{ message.thinkExpanded ? '收起' : '展开' }}</span>
                <svg class="think-icon" :class="{ expanded: message.thinkExpanded }" width="12" height="12"
                  viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z" />
                </svg>
              </button>
              <div v-if="message.thinkExpanded" class="think-content" v-html="message.thinkHtml"></div>
            </div>

            <!-- 回答内容区域 -->
            <div
              v-if="message.type === 'user' || message.html || message.error || (isLoading && index === messages.length - 1 && !message.thinkContent)"
              class="answer-section"
            >
              <div v-if="message.type === 'user'" class="message-text">{{ message.text }}</div>
              <div v-else-if="message.html" class="message-text" v-html="message.html"></div>
              <div
                v-else-if="isLoading && index === messages.length - 1 && !message.thinkContent && !message.error"
                class="agent-connecting"
              >
                <span class="agent-spinner" aria-hidden="true"></span>
                <span>正在连接 Oh My Rime Agent…</span>
              </div>
              <div v-if="message.error" class="chat-error" role="status">{{ message.error }}</div>
            </div>

            <div
              v-if="message.type === 'user' || message.html || message.thinkContent || message.error"
              class="message-footer"
            >
              <span class="message-time">{{ formatTime(message.timestamp) }}</span>
              <button
                v-if="message.type === 'ai' && !message.isWelcome && message.text && !(isLoading && index === messages.length - 1)"
                type="button"
                class="copy-button"
                :class="{ copied: copiedIndex === index }"
                @click="copyMessage(message.text, index)"
                :aria-label="copiedIndex === index ? '已复制回答' : '复制回答'"
              >
                <svg v-if="copiedIndex === index" width="12" height="12" viewBox="0 0 24 24" fill="none"
                  stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                <svg v-else width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
                <span>{{ copiedIndex === index ? '已复制' : '复制' }}</span>
              </button>
            </div>
          </div>
        </div>

        <!-- 快捷提问 -->
        <div v-if="messages.length === 1 && !isLoading" class="quick-prompts">
          <div class="quick-prompts-title">常见问题</div>
          <div class="quick-prompts-list">
            <button
              v-for="prompt in quickPrompts"
              :key="prompt"
              type="button"
              class="quick-prompt-chip"
              :disabled="captchaState.isVerifying || Boolean(inputMessage.trim())"
              @click="fillQuickPrompt(prompt)"
            >
              {{ prompt }}
            </button>
          </div>
        </div>
      </div>

      <div class="ai-chat-input">
        <!-- 国际版腾讯云验证码 -->
        <qCloudCaptcha
          :app-id="captchaAppId"
          :enabled="enableCaptcha"
          :show="captchaState.isVerifying"
          :animation="true"
          global-mode
          @success="handleCaptchaSuccess"
          @cancel="handleCaptchaCancel"
          @error="handleCaptchaError"
        />
        <div v-if="isMessageTooLong" class="chat-error" role="status">
          问题不能超过 {{ MAX_AGENT_MESSAGE_CHARS }} 字符，请缩短后发送。
        </div>
        <div v-else-if="captchaError" class="chat-error" role="status">{{ captchaError }}</div>

        <div class="input-container" :class="{ 'is-disabled': captchaState.isVerifying }">
          <textarea
            v-model="inputMessage"
            @keydown="onKeydown"
            @input="autoResizeTextarea"
            :placeholder="captchaState.isVerifying ? '请先完成验证码验证...' : '请输入您关于薄荷配置上的问题...'"
            rows="1"
            ref="textareaRef"
            :disabled="captchaState.isVerifying"
          ></textarea>
          <button
            v-if="isLoading"
            type="button"
            class="stop-button"
            @click="stopGeneration"
            title="停止生成"
            aria-label="停止生成"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
              <rect x="6" y="6" width="12" height="12" rx="2.5" />
            </svg>
          </button>
          <button
            v-else
            id="rag-send"
            type="button"
            @click="sendMessage"
            :disabled="!inputMessage.trim() || isMessageTooLong || captchaState.isVerifying"
            class="send-button"
            title="发送 (Enter)"
            aria-label="发送消息"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue'
import qCloudCaptcha from '../captcha/qCloudCaptcha.vue'
import { useCaptcha } from './composables/useCaptcha'
import { AgentChatError, useAgentChat } from './composables/useAgentChat'
import { MAX_AGENT_MESSAGE_CHARS, useChat } from './composables/useChat'
import { useMarkdown } from './composables/useMarkdown'

/**
  AI聊天组件
  作者: Mintimate
  创建时间: 2025-08-02
  更新时间: 2026-11-27
  描述: 基于 Oh My Rime Agent 的文档 AI 助手组件，支持流式响应、思考轨迹与验证码校验
*/

const quickPrompts = [
  '如何在 macOS 上部署薄荷？',
  '如何修改候选词数量和横排显示？',
  '怎么切换小鹤双拼或开启模糊音？',
  '修改自定义配置后不生效怎么排查？'
]

// Props
const props = defineProps({
  apiUrl: {
    type: String,
    default: '/api/v1/agent/chat/stream'
  },
  maxHistoryTurns: {
    type: Number,
    default: 3
  },
  welcomeMessage: {
    type: String,
    default: '您好！我是 Oh My Rime Agent，可以帮你查询文档、判断配置文件，并生成安全的 Rime 配置建议。'
  },
  captchaAppId: {
    type: String,
    default: '1234567890',
    required: true
  },
  enableCaptcha: {
    type: Boolean,
    default: false
  }
})

// ==================== 初始化 Composables ====================

const { convertToHtml } = useMarkdown()

const {
  captchaState,
  clearCaptchaFields,
  onCaptchaSuccess,
  triggerCaptcha,
  resetCaptchaVerifying
} = useCaptcha()
const captchaError = ref('')

const {
  isOpen,
  inputMessage,
  messages,
  isLoading,
  messagesContainer,
  textareaRef,
  pendingMessage,
  getAgentContext,
  scrollToBottom,
  smartScrollToBottom,
  toggleThink,
  addWelcomeMessage,
  resetMessages,
  addUserMessage,
  addAiMessagePlaceholder,
  addCompletedTurn,
  trimHistory,
  toggleChat,
  closeChat,
  cleanup,
  handleKeydown,
  formatTime
} = useChat(convertToHtml)

const {
  sendAgentMessage,
  resetConversation
} = useAgentChat(convertToHtml, smartScrollToBottom)
let activeRequest

const isMessageTooLong = computed(() => inputMessage.value.trim().length > MAX_AGENT_MESSAGE_CHARS)

// ==================== 复制回答 ====================
const copiedIndex = ref(-1)
let copyTimer = null

const copyMessage = async (text, index) => {
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return
  try {
    await navigator.clipboard.writeText(text)
    copiedIndex.value = index
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copiedIndex.value = -1
    }, 1800)
  } catch {
    copiedIndex.value = -1
  }
}

// ==================== 输入框自动高度 ====================
const autoResizeTextarea = () => {
  const el = textareaRef.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 120)}px`
}

const resetTextareaHeight = () => {
  if (textareaRef.value) {
    textareaRef.value.style.height = ''
  }
}

// ==================== 窗口拖拽调整大小 ====================
const chatContainerRef = ref(null)
const chatWindowRef = ref(null)
const windowWidth = ref(null)
const windowHeight = ref(null)

const windowStyle = computed(() => {
  const style = {}
  if (windowWidth.value) style['--chat-width'] = `${windowWidth.value}px`
  if (windowHeight.value) style['--chat-height'] = `${windowHeight.value}px`
  return style
})

let isResizing = false
let startX = 0
let startY = 0
let startWidth = 0
let startHeight = 0

const startResize = (e) => {
  isResizing = true
  startX = e.clientX
  startY = e.clientY

  if (chatWindowRef.value) {
    const rect = chatWindowRef.value.getBoundingClientRect()
    startWidth = rect.width
    startHeight = rect.height
  } else {
    startWidth = windowWidth.value || 620
    startHeight = windowHeight.value || 600
  }

  document.addEventListener('mousemove', handleResize)
  document.addEventListener('mouseup', stopResize)
  document.body.style.userSelect = 'none'
}

const handleResize = (e) => {
  if (!isResizing) return

  // 向左拖拽宽度增加，向下拖拽高度增加
  const deltaX = startX - e.clientX
  const deltaY = e.clientY - startY

  // 限制最小尺寸
  const newWidth = Math.max(360, startWidth + deltaX)
  const newHeight = Math.max(420, startHeight + deltaY)

  // 限制最大尺寸（不超过屏幕）
  const maxWidth = typeof window !== 'undefined' ? window.innerWidth - 40 : 1920
  const maxHeight = typeof window !== 'undefined' ? window.innerHeight - 100 : 1080

  windowWidth.value = Math.min(newWidth, maxWidth)
  windowHeight.value = Math.min(newHeight, maxHeight)
}

const stopResize = () => {
  isResizing = false
  document.removeEventListener('mousemove', handleResize)
  document.removeEventListener('mouseup', stopResize)
  document.body.style.userSelect = ''
}

// ==================== 事件处理桥接 ====================

// 验证码事件桥接
const handleCaptchaSuccess = (data) => {
  if (!captchaState.value.isVerifying) return
  resetCaptchaVerifying()
  onCaptchaSuccess(data, proceedWithMessage)
}
const handleCaptchaCancel = () => {
  if (!captchaState.value.isVerifying) return
  inputMessage.value = pendingMessage.value
  pendingMessage.value = ''
  resetCaptchaVerifying()
  clearCaptchaFields()
  nextTick(autoResizeTextarea)
}
const handleCaptchaError = () => {
  if (!captchaState.value.isVerifying) return
  handleCaptchaCancel()
  captchaError.value = '验证码未能完成，请重试。'
}

// 关闭聊天窗口（含验证码清理）
const handleCloseChat = () => {
  handleCaptchaCancel()
  closeChat()
}

const lazyToggleChat = () => {
  if (isOpen.value) {
    handleCloseChat()
  } else {
    toggleChat()
  }
}

const handleResetChat = () => {
  if (isLoading.value) return
  handleCaptchaCancel()
  captchaError.value = ''
  copiedIndex.value = -1
  resetConversation()
  resetMessages(props.welcomeMessage)
  nextTick(() => {
    scrollToBottom()
    textareaRef.value?.focus()
  })
}

const stopGeneration = () => {
  activeRequest?.abort()
}

const fillQuickPrompt = (prompt) => {
  if (isLoading.value || captchaState.value.isVerifying || inputMessage.value.trim()) return
  captchaError.value = ''
  inputMessage.value = prompt
  nextTick(() => {
    autoResizeTextarea()
    textareaRef.value?.focus()
  })
}

// 键盘事件桥接
const onKeydown = (event) => {
  handleKeydown(event, sendMessage)
}

// 点击窗口外部关闭聊天窗口（使用 pointerdown + composedPath，避免点击后被 v-if 卸载的按钮误判为外部点击）
const handleClickOutside = (event) => {
  if (captchaState.value.isVerifying || !isOpen.value) {
    return
  }
  const container = chatContainerRef.value
  if (!container) return
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  if (path.includes(container) || (event.target instanceof Node && container.contains(event.target))) {
    return
  }
  handleCloseChat()
}

// ==================== 核心发送逻辑 ====================

const sendMessage = async () => {
  const message = inputMessage.value.trim()
  if (!message || isMessageTooLong.value || isLoading.value || captchaState.value.isVerifying) return

  captchaError.value = ''
  pendingMessage.value = message
  inputMessage.value = ''
  resetTextareaHeight()

  if (props.enableCaptcha) {
    triggerCaptcha(props.enableCaptcha, proceedWithMessage)
  } else {
    proceedWithMessage()
  }
}

// 实际发送消息的函数（Agent 模式）
const proceedWithMessage = async () => {
  if (!pendingMessage.value.trim()) return

  const userMessage = pendingMessage.value.trim()
  pendingMessage.value = ''

  // 添加用户消息
  addUserMessage(userMessage)

  isLoading.value = true
  const request = new AbortController()
  activeRequest = request

  // 添加 AI 消息占位符
  const aiMessageIndex = addAiMessagePlaceholder()

  // 用户主动发送消息，强制滚动到底部
  nextTick(() => { scrollToBottom() })

  try {
    // 构建验证码数据（仅在启用验证码时传递）
    const captchaData = props.enableCaptcha ? {
      ticket: captchaState.value.ticket,
      randstr: captchaState.value.randstr,
      lot_number: captchaState.value.lot_number,
      captcha_output: captchaState.value.captcha_output,
      pass_token: captchaState.value.pass_token,
      gen_time: captchaState.value.gen_time,
      recaptcha_token: captchaState.value.recaptcha_token,
      recaptcha_action: captchaState.value.recaptcha_action,
      cf_token: captchaState.value.cf_token
    } : null

    await sendAgentMessage({
      apiUrl: props.apiUrl,
      message: userMessage,
      context: getAgentContext(props.maxHistoryTurns, window.location.href),
      aiMessageIndex,
      messages,
      onComplete: answer => addCompletedTurn(userMessage, answer),
      signal: request.signal,
      captchaData
    })

    // 裁剪历史记录
    trimHistory(props.maxHistoryTurns)

  } catch (error) {
    const reply = messages.value[aiMessageIndex]
    if (request.signal.aborted) {
      reply.error = '已停止生成。'
    } else if (reply.text) {
      reply.error = '回复未完成，请重试。'
    } else {
      reply.error = error instanceof AgentChatError
        ? error.message
        : '连接 AI 服务失败，请稍后重试。'
    }
    if (['captcha_required', 'captcha_unavailable'].includes(error?.code) && !inputMessage.value) {
      inputMessage.value = userMessage
      nextTick(autoResizeTextarea)
    }
  } finally {
    activeRequest = undefined
    isLoading.value = false
    resetCaptchaVerifying()
    // 每次交互结束后清除验证码字段，确保下次提问时重新触发验证码验证
    clearCaptchaFields()
    nextTick(() => {
      scrollToBottom()
    })
  }
}

// ==================== 生命周期 ====================

onMounted(() => {
  document.addEventListener('pointerdown', handleClickOutside)
  addWelcomeMessage(props.welcomeMessage)
})

onUnmounted(() => {
  activeRequest?.abort()
  if (copyTimer) clearTimeout(copyTimer)
  document.removeEventListener('pointerdown', handleClickOutside)
  document.removeEventListener('mousemove', handleResize)
  document.removeEventListener('mouseup', stopResize)
  cleanup()
})
</script>

<style scoped src="./aiChat.styles.css"></style>

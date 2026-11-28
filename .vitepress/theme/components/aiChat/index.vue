<template>
  <div class="ai-chat-container" ref="chatContainerRef">
    <!-- AI按钮 -->
    <button class="ai-chat-button" @click="lazyToggleChat" :class="{ 'active': isOpen }" title="AI Assistant">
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
      <div class="resize-handle" @mousedown.prevent="startResize"></div>

        <div class="ai-chat-header">
          <h2 class="ai-header-title">
            <svg t="1754120888533" class="icon" viewBox="0 0 1024 1024" version="1.1" xmlns="http://www.w3.org/2000/svg"
              p-id="4656" width="20" height="20">
              <path d="M0 0h1024v1024H0z" fill="#D4D4D4" fill-opacity="0" p-id="4657"></path>
              <path d="M387.657143 394.971429l-65.828572 160.914285h124.342858l-58.514286-160.914285z"
                fill="currentColor" p-id="4658"></path>
              <path
                d="M658.285714 0H365.714286C160.914286 0 0 160.914286 0 365.714286v292.571428c0 204.8 160.914286 365.714286 365.714286 365.714286h292.571428c204.8 0 365.714286-160.914286 365.714286-365.714286V365.714286c0-204.8-160.914286-365.714286-365.714286-365.714286zM497.371429 694.857143l-29.257143-87.771429H307.2l-36.571429 87.771429h-58.514285l138.971428-365.714286h65.828572l138.971428 365.714286h-58.514285z m153.6 0h-58.514286v-365.714286h51.2v365.714286z m124.342857 0h-51.2v-365.714286h51.2v365.714286z"
                fill="currentColor" p-id="4659"></path>
            </svg>
            <span>Assistant</span>
          </h2>
          <button class="close-button" @click="handleCloseChat">×</button>
        </div>

        <div class="ai-chat-messages" ref="messagesContainer">
          <div v-for="(message, index) in messages" :key="index" :class="['message', message.type]">
            <div class="message-content">
              <!-- 思考内容区域 -->
              <div v-if="message.thinkContent" class="think-section">
                <div class="think-header" @click="toggleThink(index)">
                  <svg class="think-icon" :class="{ 'expanded': message.thinkExpanded }" width="12" height="12"
                    viewBox="0 0 24 24" fill="currentColor">
                    <path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z" />
                  </svg>
                  <span class="think-label">AI思考过程</span>
                  <span class="think-status">{{ message.thinkExpanded ? '收起' : '展开' }}</span>
                </div>
                <div v-if="message.thinkExpanded" class="think-content" v-html="message.thinkHtml"></div>
              </div>

              <!-- 回答内容区域 -->
              <div class="answer-section">
                <div v-if="message.type === 'user'" class="message-text" style="white-space: pre-wrap">{{ message.text }}</div>
                <div v-else-if="message.html" class="message-text" v-html="message.html"></div>
                <div
                  v-else-if="isLoading && index === messages.length - 1 && !message.thinkContent"
                  class="typing-indicator"
                  role="status"
                  aria-label="正在连接 Oh My Rime Agent"
                >
                  <span></span>
                  <span></span>
                  <span></span>
                </div>
                <div v-if="message.error" class="message-text" role="status">{{ message.error }}</div>
              </div>

              <div class="message-time">{{ formatTime(message.timestamp) }}</div>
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
          <div v-if="isMessageTooLong" class="message-text" role="status">
            问题不能超过 {{ MAX_AGENT_MESSAGE_CHARS }} 字符，请缩短后发送。
          </div>
          <div v-else-if="captchaError" class="message-text" role="status">{{ captchaError }}</div>

          <div class="input-container">
            <textarea 
              v-model="inputMessage" 
              @keydown="onKeydown" 
              :placeholder="captchaState.isVerifying ? '请先完成验证码验证...' : '请输入您关于薄荷配置上的问题...'" 
              rows="1"
              ref="textareaRef"
              :disabled="captchaState.isVerifying">
            </textarea>
            <button v-if="isLoading" type="button" @click="stopGeneration" class="send-button" aria-label="停止生成">
              停止
            </button>
            <button
              v-else
              id="rag-send"
              type="button"
              @click="sendMessage"
              :disabled="!inputMessage.trim() || isMessageTooLong || captchaState.isVerifying"
              class="send-button"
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

const { sendAgentMessage } = useAgentChat(convertToHtml, smartScrollToBottom)
let activeRequest

const isMessageTooLong = computed(() => inputMessage.value.trim().length > MAX_AGENT_MESSAGE_CHARS)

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
  const newWidth = Math.max(320, startWidth + deltaX)
  const newHeight = Math.max(400, startHeight + deltaY)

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

const stopGeneration = () => {
  activeRequest?.abort()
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
  document.removeEventListener('pointerdown', handleClickOutside)
  document.removeEventListener('mousemove', handleResize)
  document.removeEventListener('mouseup', stopResize)
  cleanup()
})
</script>

<style scoped src="./aiChat.styles.css"></style>

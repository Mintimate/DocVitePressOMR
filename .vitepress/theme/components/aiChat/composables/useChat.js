import { nextTick, ref } from 'vue'

// Match the Agent's UTF-16 length limits for the message and context fields.
export const MAX_AGENT_MESSAGE_CHARS = 16_000
const MAX_AGENT_CONTEXT_CHARS = 16_000

/**
 * 聊天核心逻辑 composable
 * 封装消息管理、历史记录、滚动控制等基础聊天功能
 */
export function useChat() {
  const isOpen = ref(false)
  const inputMessage = ref('')
  const messages = ref([])
  const isLoading = ref(false)
  const messagesContainer = ref(null)
  const textareaRef = ref(null)

  // 存储对话历史记录，用于上下文联系
  const chatHistory = ref([])

  const showScrollBottom = ref(false)

  /**
   * 在 Agent 的字符预算内保留最近的完整问答
   * @param {number} maxHistoryTurns - 最大历史轮数
   * @param {string} [pageUrl] - 当前文档地址
   */
  const getAgentContext = (maxHistoryTurns, pageUrl) => {
    const introduction = 'User is asking from the Oh My Rime documentation website.'
    const context = (pageUrl ? `${introduction}\nCurrent page: ${pageUrl}` : introduction)
      .slice(0, MAX_AGENT_CONTEXT_CHARS)
    const historyHeader = '\n\nRecent local chat history:\n'
    let remainingChars = MAX_AGENT_CONTEXT_CHARS - context.length - historyHeader.length
    const turns = []
    const history = chatHistory.value
    const maxTurns = Math.floor(maxHistoryTurns)

    for (let index = history.length - 2; index >= 0 && turns.length < maxTurns; index -= 2) {
      const question = history[index]
      const answer = history[index + 1]
      const turn = `${question.role}: ${question.content}\n${answer.role}: ${answer.content}`
      const turnSize = turn.length + (turns.length ? 1 : 0)
      if (turnSize > remainingChars) break
      turns.push(turn)
      remainingChars -= turnSize
    }

    return turns.length ? context + historyHeader + turns.reverse().join('\n') : context
  }

  const handleScroll = () => {
    const container = messagesContainer.value
    if (container) {
      showScrollBottom.value = container.scrollHeight - container.scrollTop - container.clientHeight > 64
    }
  }

  const scrollToBottom = () => {
    const container = messagesContainer.value
    if (container) container.scrollTop = Math.max(0, container.scrollHeight - container.clientHeight)
    showScrollBottom.value = false
  }

  const smartScrollToBottom = () => {
    nextTick(() => {
      if (!showScrollBottom.value) scrollToBottom()
    })
  }

  const resetMessages = () => {
    messages.value = []
    chatHistory.value = []
    inputMessage.value = ''
    showScrollBottom.value = false
  }

  /**
   * 添加用户消息
   * @param {string} userMessage - 用户消息文本
   */
  const addUserMessage = (userMessage) => {
    messages.value.push({
      type: 'user',
      text: userMessage,
      timestamp: new Date()
    })
  }

  /**
   * 添加 AI 消息占位符
   * @returns {number} 新增消息的索引
   */
  const addAiMessagePlaceholder = (index = messages.value.length) => {
    messages.value[index] = {
      type: 'ai',
      text: '',
      html: '',
      timestamp: new Date()
    }
    return index
  }

  /**
   * 将已完成的一轮对话添加到历史记录
   */
  const addCompletedTurn = (question, answer) => {
    chatHistory.value.push({ role: 'user', content: question }, { role: 'assistant', content: answer })
  }

  /**
   * 裁剪历史记录
   * @param {number} maxHistoryTurns - 最大历史轮数
   */
  const trimHistory = (maxHistoryTurns) => {
    const maxEntries = Math.max(0, Math.floor(maxHistoryTurns) || 0) * 2
    if (chatHistory.value.length > maxEntries * 2) {
      chatHistory.value = chatHistory.value.slice(chatHistory.value.length - maxEntries)
    }
  }

  /**
   * 处理键盘事件（Enter 发送）
   * @param {KeyboardEvent} event
   * @param {Function} onSend - 发送回调
   */
  const handleKeydown = (event, onSend) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      if (event.isComposing || event.keyCode === 229) {
        return
      }
      event.preventDefault()
      onSend()
    }
  }

  /**
   * 格式化时间
   * @param {Date} timestamp
   * @returns {string} 格式化后的时间字符串
   */
  const formatTime = (timestamp) => {
    return timestamp.toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  return {
    isOpen,
    inputMessage,
    messages,
    isLoading,
    messagesContainer,
    textareaRef,
    chatHistory,
    showScrollBottom,
    getAgentContext,
    scrollToBottom,
    smartScrollToBottom,
    handleScroll,
    resetMessages,
    addUserMessage,
    addAiMessagePlaceholder,
    addCompletedTurn,
    trimHistory,
    handleKeydown,
    formatTime
  }
}

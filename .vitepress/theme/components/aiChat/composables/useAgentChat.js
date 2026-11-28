import { nextTick } from 'vue'

export class AgentChatError extends Error {
  constructor(message, code) {
    super(message)
    this.code = code
  }
}

export function useAgentChat(convertToHtml, smartScrollToBottom) {
  let conversationId = createConversationId()

  const resetConversation = () => {
    conversationId = createConversationId()
  }

  const sendAgentMessage = async ({
    apiUrl,
    message,
    context,
    aiMessageIndex,
    messages,
    onComplete,
    signal,
    captchaData = null
  }) => {
    if (!apiUrl) {
      throw new AgentChatError('AI 服务暂时不可用，请稍后重试。')
    }

    const response = await fetch(apiUrl, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...buildCaptchaHeaders(captchaData)
      },
      body: JSON.stringify({
        message,
        context,
        conversation_id: conversationId
      })
    })

    if (!response.ok) {
      throw await readAgentHttpError(response)
    }

    const mediaType = response.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase()
    if (mediaType !== 'text/event-stream' || !response.body) {
      void response.body?.cancel().catch(() => {})
      throw new AgentChatError('AI 服务返回了无法读取的响应，请稍后重试。')
    }

    const returnedConversationId = response.headers.get('X-Agent-Conversation-Id')
    if (returnedConversationId) {
      conversationId = returnedConversationId
    }

    let accumulatedContent = ''
    let traceAutoCollapsed = false
    const traceItems = []

    const handleEventData = (data) => {
      let event
      try {
        event = JSON.parse(data)
      } catch {
        throw new AgentChatError('AI 服务返回了无法读取的事件，请稍后重试。')
      }
      if (typeof event?.type !== 'string') {
        throw new AgentChatError('AI 服务返回了无法读取的事件，请稍后重试。')
      }

      switch (event.type) {
        case 'thinking':
          appendTrace(traceItems, {
            type: 'thinking',
            title: '分析',
            detail: event.content || ''
          })
          updateMessageTrace(messages, aiMessageIndex, traceItems)
          break

        case 'tool_call':
          appendTrace(traceItems, {
            type: 'tool',
            status: 'active',
            name: event.name,
            title: formatToolName(event.name),
            detail: '正在调用工具'
          })
          updateMessageTrace(messages, aiMessageIndex, traceItems)
          break

        case 'tool_result':
          completeToolTrace(traceItems, event.name, event.content)
          updateMessageTrace(messages, aiMessageIndex, traceItems)
          break

        case 'ai_response':
          ensureAnswerTrace(traceItems)
          updateMessageTrace(messages, aiMessageIndex, traceItems, { preserveExpanded: true })
          accumulatedContent += event.content || ''
          updateMessageContent(messages, aiMessageIndex, accumulatedContent)
          if (!traceAutoCollapsed && messages.value[aiMessageIndex].thinkContent) {
            messages.value[aiMessageIndex].thinkExpanded = false
            traceAutoCollapsed = true
          }
          break

        case 'error_message':
          throw new AgentChatError('AI 服务暂时无法生成回答，请稍后重试。')

        default:
          break
      }
    }

    try {
      await readAgentEvents(response.body, handleEventData)
      if (!accumulatedContent.trim()) {
        throw new AgentChatError('AI 服务没有生成回答，请稍后重试。')
      }
    } catch (error) {
      if (traceItems.length) {
        finishActiveTraceItems(traceItems, 'interrupted')
        updateMessageTrace(messages, aiMessageIndex, traceItems, { preserveExpanded: true, forceStatus: 'interrupted' })
      }
      throw error
    }

    completeAnswerTrace(traceItems)
    finishActiveTraceItems(traceItems, 'done')
    updateMessageTrace(messages, aiMessageIndex, traceItems, { preserveExpanded: true, forceStatus: 'done' })
    onComplete(accumulatedContent)
  }

  const updateMessageContent = (messages, index, content) => {
    messages.value[index].text = content
    messages.value[index].html = convertToHtml(content)
    nextTick(() => {
      smartScrollToBottom(true)
    })
  }

  const updateMessageTrace = (messages, index, items, options = {}) => {
    const message = messages.value[index]
    const wasExpanded = message.thinkExpanded
    const meta = summarizeTrace(items, options.forceStatus)
    message.thinkContent = items.map(item => `${item.title}: ${item.detail || ''}`).join('\n')
    message.thinkHtml = renderAgentTrace(items)
    message.thinkStatus = meta.status
    message.thinkSummary = meta.summary
    message.thinkStepCount = items.length
    message.thinkExpanded = options.preserveExpanded ? wasExpanded !== false : true
    nextTick(() => {
      smartScrollToBottom(true)
    })
  }

  return {
    sendAgentMessage,
    resetConversation
  }
}

async function readAgentEvents(stream, onEvent) {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let dataLines = []
  let afterCR = false
  try {
    while (true) {
      const { done, value } = await reader.read()
      const chunk = done ? decoder.decode() : decoder.decode(value, { stream: true })
      if (chunk) {
        // A CR ends the line immediately. A following LF belongs to the same break.
        buffer += afterCR && chunk.startsWith('\n') ? chunk.slice(1) : chunk
        afterCR = chunk.endsWith('\r')
      }
      const lines = buffer.split(/\r\n|\r|\n/)
      buffer = lines.pop()

      for (const line of lines) {
        if (line === '') {
          const data = dataLines.join('\n')
          dataLines = []
          if (data === '[DONE]') return
          if (data) onEvent(data)
        } else if (line === 'data') {
          dataLines.push('')
        } else if (line.startsWith('data:')) {
          const value = line.slice(5)
          dataLines.push(value.startsWith(' ') ? value.slice(1) : value)
        }
      }
      if (done) throw new AgentChatError('AI 回复连接已中断，请重试。')
    }
  } finally {
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

async function readAgentHttpError(response) {
  const code = [400, 503].includes(response.status)
    ? (await response.json().catch(() => null))?.code
    : undefined
  void response.body?.cancel().catch(() => {})

  if (code === 'captcha_required') {
    return new AgentChatError('验证码未通过，请重新验证后发送。', code)
  }
  if (code === 'captcha_unavailable') {
    return new AgentChatError('验证码服务暂时不可用，请稍后重试。', code)
  }
  if (response.status === 413) {
    return new AgentChatError('请求内容过长，请缩短问题后重试。')
  }
  if (response.status === 429) {
    return new AgentChatError('AI 服务繁忙，请稍后重试。')
  }
  return new AgentChatError('AI 服务暂时不可用，请稍后重试。')
}

function buildCaptchaHeaders(captchaData) {
  const headers = {}
  if (!captchaData) return headers

  if (captchaData.ticket) headers['X-Captcha-Ticket'] = captchaData.ticket
  if (captchaData.randstr) headers['X-Captcha-Randstr'] = captchaData.randstr
  if (captchaData.lot_number) headers['X-Geetest-Lot-Number'] = captchaData.lot_number
  if (captchaData.captcha_output) headers['X-Geetest-Captcha-Output'] = captchaData.captcha_output
  if (captchaData.pass_token) headers['X-Geetest-Pass-Token'] = captchaData.pass_token
  if (captchaData.gen_time) headers['X-Geetest-Gen-Time'] = captchaData.gen_time
  if (captchaData.recaptcha_token) headers['X-Recaptcha-Token'] = captchaData.recaptcha_token
  if (captchaData.recaptcha_action) headers['X-Recaptcha-Action'] = captchaData.recaptcha_action
  if (captchaData.cf_token) headers['X-Cf-Turnstile-Token'] = captchaData.cf_token

  return headers
}

function appendTrace(items, item) {
  const detail = truncateText(item.detail, item.type === 'thinking' ? 280 : 180)
  const previous = items[items.length - 1]

  if (item.type === 'thinking' && previous?.type === 'thinking' && previous.detail === detail) {
    return
  }

  items.push({
    ...item,
    detail
  })
}

function completeToolTrace(items, name, content) {
  const detail = content ? truncateText(content, 180) : '工具已返回结果'
  const index = findLastIndex(items, item => item.type === 'tool' && item.name === name && item.status === 'active')

  if (index >= 0) {
    items[index] = {
      ...items[index],
      status: 'done',
      detail
    }
    return
  }

  appendTrace(items, {
    type: 'tool',
    status: 'done',
    name,
    title: formatToolName(name),
    detail
  })
}

function ensureAnswerTrace(items) {
  if (items.some(item => item.type === 'answer')) {
    return
  }

  items.push({
    type: 'answer',
    status: 'active',
    title: '生成回答',
    detail: '正在流式输出最终答案'
  })
}

function completeAnswerTrace(items) {
  ensureAnswerTrace(items)
  const index = findLastIndex(items, item => item.type === 'answer')
  if (index >= 0) {
    items[index] = {
      ...items[index],
      status: 'done',
      detail: '最终答案已生成'
    }
  }
}

function finishActiveTraceItems(items, status) {
  for (const item of items) {
    if (item.status === 'active') {
      item.status = status
      if (status === 'interrupted') item.detail = '已中断'
    }
  }
}

function summarizeTrace(items, forceStatus) {
  if (forceStatus === 'interrupted') {
    return { status: 'interrupted', summary: '思考已中断' }
  }
  if (forceStatus === 'done') {
    return { status: 'done', summary: '思考完成' }
  }

  const active = items[findLastIndex(items, item => item.status === 'active')]
  if (active) {
    if (active.type === 'tool') {
      return { status: 'running', summary: `正在${active.title}…` }
    }
    if (active.type === 'answer') {
      return { status: 'running', summary: '正在整理回答…' }
    }
    return { status: 'running', summary: '正在分析问题…' }
  }

  if (items.some(item => item.status === 'interrupted')) {
    return { status: 'interrupted', summary: '思考已中断' }
  }

  if (items.some(item => item.type === 'answer' && item.status === 'done')) {
    return { status: 'done', summary: '思考完成' }
  }

  return { status: 'running', summary: '正在分析问题…' }
}

function renderAgentTrace(items) {
  return `
    <div class="agent-trace">
      ${items.map(renderTraceItem).join('')}
    </div>
  `
}

function renderTraceItem(item) {
  const state = item.status || 'done'
  const kind = ['tool', 'answer'].includes(item.type) ? item.type : 'thinking'
  const detail = item.detail ? `<div class="agent-trace-detail">${formatTraceDetail(item.detail)}</div>` : ''

  return `
    <div class="agent-trace-item ${kind} ${state}">
      <div class="agent-trace-dot" aria-hidden="true">${traceIcon(kind, state)}</div>
      <div class="agent-trace-body">
        <div class="agent-trace-title">${escapeHtml(item.title || 'Agent')}</div>
        ${detail}
      </div>
    </div>
  `
}

function traceIcon(kind, state) {
  if (state === 'active') return '<span class="agent-trace-spinner"></span>'
  if (state === 'interrupted') return '!'
  if (state === 'done') return '✓'
  return '•'
}

function formatTraceDetail(value) {
  return escapeHtml(value)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>')
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function findLastIndex(items, predicate) {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (predicate(items[index])) return index
  }
  return -1
}

function createConversationId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `agent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function formatToolName(name) {
  const labels = {
    judge_off_topic: '确认问题范围',
    plan_knowledge_queries: '规划文档检索',
    oh_my_rime_knowledge_base: '检索官方知识库',
    compose_prompt_context: '整理回答依据',
    diagnose_rime_directory: '诊断配置文件',
    search_docs: '查找配置文档',
    resolve_client: '确认输入法客户端',
    target_file: '定位配置文件',
    make_patch: '生成配置补丁',
    check_yaml: '检查 YAML 语法',
    recipe: '查找配置方案'
  }
  if (!name) return 'Agent 工具'
  if (labels[name]) return labels[name]
  if (name.startsWith('handoff:')) return '转交专家代理'
  return name.replace(/_/g, ' ')
}

function truncateText(value, maxLength) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text
}

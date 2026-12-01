import { resolveWebLink } from './useMarkdown.js'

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

    const reply = messages.value[aiMessageIndex]
    const requestedId = conversationId
    const response = await fetch(apiUrl, {
      method: 'POST',
      signal,
      headers: {
        Accept: 'text/event-stream',
        'Content-Type': 'application/json; charset=utf-8',
        ...buildCaptchaHeaders(captchaData)
      },
      body: JSON.stringify({
        message,
        context,
        conversation_id: requestedId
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
    if (returnedConversationId && conversationId === requestedId) {
      conversationId = returnedConversationId
    }

    reply.steps = []
    reply.traceStatus = 'running'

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

      const steps = reply.steps
      const previous = steps.at(-1)
      switch (event.type) {
        case 'thinking': {
          const detail = truncateText(event.content, 280)
          if (previous?.type === 'thinking' && previous.detail === detail) return
          finishThinking(previous)
          steps.push({ type: 'thinking', title: '分析问题', detail, status: 'active' })
          break
        }
        case 'tool_call':
        case 'tool_result':
          finishThinking(previous)
          applyToolEvent(steps, event)
          break
        case 'ai_response':
          if (typeof event.content !== 'string' || !event.content) return
          finishThinking(previous)
          if (!reply.text) steps.push({ type: 'answer', title: '生成回答', status: 'active' })
          reply.text += event.content
          reply.html = convertToHtml(reply.text)
          break
        case 'usage': {
          const usage = readUsage(event)
          if (usage) reply.usage = usage
          break
        }
        case 'error_message':
          throw new AgentChatError('AI 服务暂时无法生成回答，请稍后重试。')
        default:
          return
      }
      smartScrollToBottom()
    }

    try {
      await readAgentEvents(response.body, handleEventData)
      if (!reply.text.trim()) {
        throw new AgentChatError('AI 服务没有生成回答，请稍后重试。')
      }
      reply.traceStatus = 'done'
      onComplete(reply.text)
    } catch (error) {
      reply.traceStatus = 'interrupted'
      throw error
    } finally {
      for (const step of reply.steps) {
        if (step.status === 'active') step.status = reply.traceStatus
      }
      smartScrollToBottom()
    }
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

function finishThinking(step) {
  if (step?.type === 'thinking' && step.status === 'active') step.status = 'done'
}

function applyToolEvent(steps, event) {
  const name = typeof event.name === 'string' ? event.name : ''
  const callId = typeof event.call_id === 'string' ? event.call_id : ''
  const isResult = event.type === 'tool_result'
  // Some deployed Agents identify tools by name only.
  const matching = isResult && steps.findLast(step => step.type === 'tool' &&
    step.status === 'active' && (callId ? step.callId === callId : step.name === name))
  const step = matching || { type: 'tool', name, callId, title: formatToolName(name) }

  step.detail = truncateText(event.content, 180)
  step.status = isResult ? (['empty', 'error'].includes(event.status) ? event.status : 'done') : 'active'

  const queries = [event.query, ...(Array.isArray(event.queries) ? event.queries : [])]
    .filter(query => typeof query === 'string' && query.trim())
    .map(query => query.trim())
  if (queries.length) step.queries = [...new Set(queries)]
  if (Array.isArray(event.sources)) step.sources = normalizeSources(event.sources)
  if (!matching) steps.push(step)
}

function normalizeSources(items) {
  const seen = new Set()
  const sources = []
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const path = typeof item.path === 'string' ? item.path.trim() : ''
    const link = resolveWebLink(item.url)
    const href = link?.href || ''
    const title = (typeof item.title === 'string' && item.title.trim()) || path || href
    const key = href || path || title
    if (!key || seen.has(key)) continue
    seen.add(key)
    sources.push({ title, href, path, external: Boolean(link?.external) })
  }
  return sources
}

function readUsage(event) {
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined
  const input = count(event.input_tokens ?? event.inputTokens)
  const output = count(event.output_tokens ?? event.outputTokens)
  const total = count(event.total_tokens ?? event.totalTokens)
    ?? (input !== undefined && output !== undefined ? input + output : undefined)
  if (input === undefined && output === undefined && total === undefined) return
  return { input_tokens: input, output_tokens: output, total_tokens: total }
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
  if (Object.hasOwn(labels, name)) return labels[name]
  if (name.startsWith('handoff:')) return '转交专家代理'
  return name.replace(/_/g, ' ')
}

function truncateText(value, maxLength) {
  const text = String(value || '').replace(/\s+/g, ' ').trim()
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text
}

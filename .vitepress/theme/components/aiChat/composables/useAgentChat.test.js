import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ref } from 'vue'
import { formatToolName, useAgentChat } from './useAgentChat.js'
import { useChat } from './useChat.js'
import { useMarkdown } from './useMarkdown.js'

const encoder = new TextEncoder()
const contentType = 'text/event-stream; charset=utf-8'

function createChat(t, response) {
  t.mock.method(globalThis, 'fetch', async () => response)
  const { convertToHtml } = useMarkdown()
  const { sendAgentMessage } = useAgentChat(convertToHtml, () => {})
  const messages = ref([{ text: '', html: '' }])
  const completed = []
  return {
    reply: messages.value[0],
    completed,
    send: () => sendAgentMessage({
      apiUrl: '/api/v1/agent/chat/stream',
      message: '如何安装 Rime？',
      aiMessageIndex: 0,
      messages,
      onComplete: answer => completed.push(answer)
    })
  }
}

test('accepts split UTF-8 and SSE line endings, and stops reading after the terminal frame', async (t) => {
  let cancelled = false
  const wire = ': heartbeat\r\n\r\ndata: {"type":"ai_response",\r\ndata: "content":"你好"}\n\ndata: [DONE]\r\r'
  const body = new ReadableStream({
    start(controller) {
      for (const byte of encoder.encode(wire)) {
        controller.enqueue(Uint8Array.of(byte))
      }
    },
    cancel() {
      cancelled = true
    }
  })
  const chat = createChat(t, new Response(body, { headers: { 'Content-Type': contentType } }))

  await chat.send()
  assert.deepEqual(chat.completed, ['你好'])
  assert.equal(chat.reply.text, '你好')
  assert.equal(cancelled, true)
  assert.equal(body.locked, false)
})

test('retains the streamed answer and rejects EOF without a complete terminal frame', async (t) => {
  const wire = 'data: {"type":"ai_response","content":"回答片段"}\n\ndata: [DONE]\n'
  const chat = createChat(t, new Response(wire, { headers: { 'Content-Type': contentType } }))

  await assert.rejects(chat.send(), /中断/)
  assert.equal(chat.reply.text, '回答片段')
  assert.match(chat.reply.thinkHtml, /interrupted/)
  assert.deepEqual(chat.completed, [])
})

test('retains partial text and releases the reader when the response body fails', async (t) => {
  let firstRead = true
  const body = new ReadableStream({
    pull(controller) {
      if (firstRead) {
        firstRead = false
        controller.enqueue(encoder.encode('data: {"type":"ai_response","content":"回答片段"}\n\n'))
      } else {
        controller.error(new TypeError('connection closed'))
      }
    }
  }, { highWaterMark: 0 })
  const chat = createChat(t, new Response(body, { headers: { 'Content-Type': contentType } }))

  await assert.rejects(chat.send(), /connection closed/)
  assert.equal(chat.reply.text, '回答片段')
  assert.deepEqual(chat.completed, [])
  assert.equal(body.locked, false)
})

test('treats an error event as terminal and does not surface provider diagnostics', async (t) => {
  const wire = 'data: {"type":"ai_response","content":"回答片段"}\n\n' +
    'data: {"type":"error_message","content":"internal provider diagnostics"}\n\ndata: [DONE]\n\n'
  const chat = createChat(t, new Response(wire, { headers: { 'Content-Type': contentType } }))

  await assert.rejects(chat.send(), { message: 'AI 服务暂时无法生成回答，请稍后重试。' })
  assert.equal(chat.reply.text, '回答片段')
  assert.deepEqual(chat.completed, [])
})

test('rejects an HTTP 200 HTML page instead of recording a fallback answer', async (t) => {
  const chat = createChat(t, new Response('<html>Unavailable</html>', {
    headers: { 'Content-Type': 'text/html' }
  }))

  await assert.rejects(chat.send(), /无法读取的响应/)
  assert.deepEqual(chat.completed, [])
})

test('identifies a server CAPTCHA rejection without showing its diagnostic message', async (t) => {
  const chat = createChat(t, Response.json({ code: 'captcha_required', message: 'provider detail' }, { status: 400 }))

  await assert.rejects(chat.send(), {
    code: 'captcha_required',
    message: '验证码未通过，请重新验证后发送。'
  })
  assert.deepEqual(chat.completed, [])
})

test('gives actionable feedback for oversized and rate-limited requests', async (t) => {
  const cases = [
    [413, '请求内容过长，请缩短问题后重试。'],
    [429, 'AI 服务繁忙，请稍后重试。']
  ]
  for (const [status, message] of cases) {
    await t.test(String(status), async (t) => {
      const chat = createChat(t, Response.json({ message: 'internal provider diagnostics' }, { status }))

      await assert.rejects(chat.send(), { message })
      assert.deepEqual(chat.completed, [])
    })
  }
})

test('rejects a completed stream without an answer', async (t) => {
  const wire = 'data: {"type":"ping"}\n\ndata: [DONE]\n\n'
  const chat = createChat(t, new Response(wire, { headers: { 'Content-Type': contentType } }))

  await assert.rejects(chat.send(), /没有生成回答/)
  assert.deepEqual(chat.completed, [])
})

test('renders Markdown while treating raw HTML and user input as text', () => {
  const { convertToHtml } = useMarkdown()
  const markup = '<span>text</span>'
  assert.match(convertToHtml(`**回答** ${markup}`), /<strong>回答<\/strong> &lt;span&gt;text&lt;\/span&gt;/)

  const chat = useChat(convertToHtml)
  chat.addUserMessage(markup)
  assert.equal(chat.messages.value[0].text, markup)
  assert.equal(chat.messages.value[0].html, undefined)
  assert.deepEqual(chat.chatHistory.value, [])

  chat.addCompletedTurn(markup, '回复')
  assert.deepEqual(chat.chatHistory.value, [
    { role: 'user', content: markup },
    { role: 'assistant', content: '回复' }
  ])
})

test('formats internal agent tool names and summarizes trace status for the UI', async (t) => {
  assert.equal(formatToolName('judge_off_topic'), '确认问题范围')
  assert.equal(formatToolName('plan_knowledge_queries'), '规划文档检索')
  assert.equal(formatToolName('oh_my_rime_knowledge_base'), '检索官方知识库')
  assert.equal(formatToolName('compose_prompt_context'), '整理回答依据')

  const wire = [
    'data: {"type":"thinking","content":"正在进行需求自审"}',
    'data: {"type":"tool_call","name":"judge_off_topic"}',
    'data: {"type":"tool_result","name":"judge_off_topic","content":"自审通过"}',
    'data: {"type":"tool_call","name":"plan_knowledge_queries"}',
    'data: {"type":"tool_result","name":"plan_knowledge_queries","content":"已生成 3 条检索查询"}',
    'data: {"type":"ai_response","content":"部署步骤如下"}',
    'data: [DONE]'
  ].join('\n\n') + '\n\n'

  const chat = createChat(t, new Response(wire, { headers: { 'Content-Type': contentType } }))
  await chat.send()

  assert.equal(chat.reply.thinkStatus, 'done')
  assert.equal(chat.reply.thinkSummary, '思考完成')
  assert.equal(chat.reply.thinkStepCount, 4)
  assert.match(chat.reply.thinkHtml, /确认问题范围/)
  assert.match(chat.reply.thinkHtml, /规划文档检索/)
  assert.doesNotMatch(chat.reply.thinkHtml, /judge_off_topic|plan_knowledge_queries/)
})

test('keeps the most recent complete turns within the Agent context limit', () => {
  const chat = useChat(String)
  const longAnswer = '🍵'.repeat(2700)
  for (const question of ['第一轮', '第二轮', '第三轮']) {
    chat.addCompletedTurn(question, longAnswer)
  }

  const context = chat.getAgentContext(3, 'https://docs.example/guide')
  assert.ok(context.length <= 16_000)
  assert.doesNotMatch(context, /第一轮/)
  assert.ok(context.endsWith(`user: 第二轮\nassistant: ${longAnswer}\nuser: 第三轮\nassistant: ${longAnswer}`))
  assert.match(context, /Current page: https:\/\/docs\.example\/guide/)
  assert.doesNotMatch(chat.getAgentContext(0), /Recent local chat history/)
})

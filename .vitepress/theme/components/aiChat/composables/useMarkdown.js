import MarkdownIt from 'markdown-it'

const docsOrigin = 'https://www.mintimate.cc'

export function resolveWebLink(raw, currentOrigin = globalThis.location?.origin || docsOrigin) {
  if (typeof raw !== 'string') return
  const value = raw.trim()
  if (!value || /[\u0000-\u001f\u007f\\]/.test(value) || value.startsWith('//')) return
  if (!value.startsWith('/') && !/^https?:\/\//i.test(value)) return
  try {
    const url = new URL(value, currentOrigin)
    if (url.username || url.password || url.pathname.startsWith('//')) return
    const local = url.origin === currentOrigin
    const leaf = url.pathname.split('/').at(-1)
    const isDocument = /^\/(?:zh|en)(?:\/|$)/.test(url.pathname) &&
      (!leaf.includes('.') || /\.(?:md|html)$/i.test(leaf))
    if ((local || url.origin === docsOrigin) && isDocument) {
      const path = url.pathname.replace(/\/index\.md$/i, '/').replace(/\.md$/i, '.html')
      return { href: path + url.search + url.hash, external: false }
    }
    return { href: local ? url.pathname + url.search + url.hash : url.href, external: !local }
  } catch {
    return
  }
}

/**
 * Markdown 渲染 composable
 * 封装 markdown-it 的初始化和文本转 HTML 逻辑
 */
export function useMarkdown() {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: true,
    breaks: true
  })

  md.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
    const token = tokens[index]
    const href = token.attrGet('href') || ''
    const link = resolveWebLink(href)
    if (link) token.attrSet('href', link.href)
    if (link?.external || href.startsWith('//')) {
      token.attrSet('target', '_blank')
      token.attrSet('rel', 'noopener noreferrer')
    }
    return renderer.renderToken(tokens, index, options)
  }

  /**
   * 将 Markdown 文本转换为 HTML
   * @param {string} text - Markdown 文本
   * @returns {string} HTML 字符串
   */
  const convertToHtml = (text) => {
    return md.render(text)
  }

  return {
    convertToHtml
  }
}

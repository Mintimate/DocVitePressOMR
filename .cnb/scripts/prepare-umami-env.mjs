import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolveCaptchaBuildEnv } from '../../.vitepress/config/captcha.mjs'
import { resolveUmamiConfig } from '../../.vitepress/config/umami.mjs'

// 只把下列公开配置交给 VitePress，运行凭据留在服务器。
for (const key of ['UMAMI_BASE_URL', 'UMAMI_WEBSITE_ID', 'UMAMI_SHARE_ID']) {
  if (!process.env[key]?.trim()) {
    throw new Error(`Missing ${key}: check the CNB oh-my-rime-doc-build.yml import`)
  }
}

const config = resolveUmamiConfig(process.env)
const publicEnv = {
  UMAMI_BASE_URL: config.baseUrl,
  UMAMI_WEBSITE_ID: config.websiteId,
  UMAMI_SHARE_ID: config.shareId,
  UMAMI_STATS_DAYS: config.days,
  UMAMI_CACHE_TTL_MS: config.cacheTtl,
  UMAMI_EXCLUDE_HASH: config.excludeHash,
  ...resolveCaptchaBuildEnv({
    CAPTCHA_ENABLED: process.env.CAPTCHA_ENABLED,
    CAPTCHA_APP_ID: process.env.CAPTCHA_APP_ID,
  }),
}

if (publicEnv.CAPTCHA_ENABLED !== 'true' || !/^\d+$/.test(publicEnv.CAPTCHA_APP_ID || '')) {
  throw new Error('Site releases require Tencent CAPTCHA and a public CAPTCHA_APP_ID')
}

const contents = Object.entries(publicEnv).map(([key, value]) => {
  // 双引号保护 # 等字符，转义 $ 防止 dotenv-expand 将其当作变量引用。
  return `${key}=${JSON.stringify(String(value)).replace(/\$/g, '\\$')}`
}).join('\n') + '\n'

writeFileSync('.env.production.local', contents, { mode: 0o600 })
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd()
const files = git('ls-files', '-z', '--', 'index.md', 'zh/*.md', 'en/*.md').split('\0').filter(Boolean)
const pageTimes = Object.fromEntries(files.map(file => [
  file, Number(git('log', '-1', '--format=%at', '--', file)) * 1000
]))
writeFileSync('.vitepress/page-times.json', JSON.stringify(pageTimes))
console.log('[Build] Prepared site configuration in .env.production.local')

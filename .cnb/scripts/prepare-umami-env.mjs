import { writeFileSync } from 'node:fs'
import { resolveCaptchaBuildEnv } from '../../.vitepress/config/captcha.mjs'
import { resolveUmamiConfig } from '../../.vitepress/config/umami.mjs'

// EdgeOne CLI 的构建子进程不会继承 CNB 的全部环境变量。
// 在 CLI 启动前准备 Vite 的公开配置，避免被拉取的 .env 覆盖。
for (const key of ['UMAMI_BASE_URL', 'UMAMI_WEBSITE_ID', 'UMAMI_SHARE_ID']) {
  if (!process.env[key]?.trim()) {
    throw new Error(`Missing ${key}: check the CNB DocVitePressOMR.yaml import`)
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

const contents = Object.entries(publicEnv).map(([key, value]) => {
  // 双引号保护 # 等字符，转义 $ 防止 dotenv-expand 将其当作变量引用。
  return `${key}=${JSON.stringify(String(value)).replace(/\$/g, '\\$')}`
}).join('\n') + '\n'

writeFileSync('.env.production.local', contents, { mode: 0o600 })
console.log('[Build] Prepared site configuration in .env.production.local')

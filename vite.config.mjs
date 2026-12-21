import { defineConfig, loadEnv } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'
import { resolveCaptchaBuildEnv } from './.vitepress/config/captcha.mjs'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const publicEnv = {
    AI_AGENT_API_URL: env.AI_AGENT_API_URL || env.AI_API_URL,
    AI_MAX_HISTORY_TURNS: env.AI_MAX_HISTORY_TURNS,
    AI_WELCOME_MESSAGE: env.AI_WELCOME_MESSAGE,
    ...resolveCaptchaBuildEnv(env)
  }

  return {
    server: {
      host: '0.0.0.0',
      allowedHosts: true,
      proxy: { '/api/v1': 'http://127.0.0.1:9000' }
    },
    define: Object.fromEntries(Object.entries(publicEnv)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)])),
    plugins: [
      viteStaticCopy({
        targets: [
          {
            src: [
              '.vitepress/theme/components/resources/fcitx5Online/Fcitx5.wasm',
              '.vitepress/theme/components/resources/fcitx5Online/libFcitx5Config.so',
              '.vitepress/theme/components/resources/fcitx5Online/libFcitx5Core.so',
              '.vitepress/theme/components/resources/fcitx5Online/libFcitx5Utils.so'
            ],
            dest: 'assets/chunks'
          }
        ]
      })
    ]
  }
})

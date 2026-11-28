export function resolveCaptchaBuildEnv(env) {
  const explicit = env.CAPTCHA_ENABLED?.trim()
  const type = env.CAPTCHA_TYPE?.trim()
  const legacy = env.AI_ENABLE_CAPTCHA?.trim()
  const appId = env.CAPTCHA_APP_ID?.trim() || env.AI_CAPTCHA_APP_ID?.trim()
  const publicEnv = {}

  if (explicit || type || legacy) {
    publicEnv.CAPTCHA_ENABLED = String(/^(true|1)$/i.test(explicit || (type ? 'true' : legacy)))
  }
  if (appId) {
    publicEnv.CAPTCHA_APP_ID = appId
  }

  return publicEnv
}

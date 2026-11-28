import assert from 'node:assert/strict'
import { test } from 'node:test'
import { resolveCaptchaBuildEnv } from './captcha.mjs'

test('publishes the same CAPTCHA switch as Go for explicit settings and provider defaults', () => {
  for (const [switchValue, provider, expected] of [
    ['  TRUE ', '', 'true'],
    ['1', '', 'true'],
    ['false', 'tencent', 'false'],
    ['', 'tencent', 'true'],
    [' ', ' ', undefined],
    ['unknown', 'tencent', 'false'],
  ]) {
    const env = { CAPTCHA_ENABLED: switchValue, CAPTCHA_TYPE: provider }
    assert.equal(resolveCaptchaBuildEnv(env).CAPTCHA_ENABLED, expected)
  }
})

test('supports legacy frontend config and only publishes the public CAPTCHA fields', () => {
  const env = {
    AI_ENABLE_CAPTCHA: 'true',
    AI_CAPTCHA_APP_ID: '12345',
    CAPTCHA_APP_SECRET_KEY: 'app-secret',
    CAPTCHA_TENCENT_SECRET_ID: 'runtime-api-id',
    CAPTCHA_TENCENT_SECRET_KEY: 'runtime-api-secret',
    CAPTCHA_TENCENT_ENDPOINT: 'captcha.intl.tencentcloudapi.com',
    TENCENTCLOUD_SECRET_ID: 'api-id',
    TENCENTCLOUD_SECRET_KEY: 'api-secret',
  }
  assert.deepEqual(resolveCaptchaBuildEnv(env), {
    CAPTCHA_ENABLED: 'true',
    CAPTCHA_APP_ID: '12345',
  })
  assert.deepEqual(resolveCaptchaBuildEnv({
    ...env,
    CAPTCHA_ENABLED: 'false',
    CAPTCHA_TYPE: 'tencent',
    CAPTCHA_APP_ID: ' 67890 ',
  }), {
    CAPTCHA_ENABLED: 'false',
    CAPTCHA_APP_ID: '67890',
  })
})

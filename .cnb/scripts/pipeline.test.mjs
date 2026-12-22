import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'docs-ci-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const executable = (name, contents) => writeFileSync(join(cwd, name), '#!/bin/sh\nset -eu\n' + contents, { mode: 0o700 })
  const run = (script, tag, ...args) => spawnSync('bash', [resolve('.cnb/scripts', script), ...args], {
    cwd, encoding: 'utf8', timeout: 10000,
    env: {
      PATH: cwd + ':/usr/bin:/bin', CNB_COMMIT: 'a'.repeat(40), CNB_BRANCH: tag, tag_name: tag,
      CNB_EVENT: script === 'deploy.sh' ? 'tag_deploy.production' : 'tag_push',
      CNB_DOCKER_REGISTRY: 'docker.cnb.cool', CNB_REPO_SLUG_LOWERCASE: 'mintimate/rime/docvitepressomr',
      GIT_PUBLIC_ACCESS_TOKEN: 'test-only'
    }
  })
  return { cwd, executable, run }
}

test('release pushes version + latest, RC only pushes its version', t => {
  const { cwd, executable, run } = fixture(t)
  writeFileSync(join(cwd, '.env.production.local'), 'test')
  executable('docker', 'case "$1" in run) echo cid ;; push) echo "$2" ;; esac')
  for (const version of ['1.2.3', '1.2.3-rc.1']) {
    const result = run('image.sh', 'v' + version)
    assert.equal(result.status, 0, result.stderr)
    const repo = 'docker.cnb.cool/mintimate/rime/docvitepressomr:'
    assert.deepEqual(result.stdout.split('\n').filter(s => s.startsWith(repo)),
      (version === '1.2.3' ? [version, 'latest'] : [version]).map(s => repo + s))
  }
  assert.notEqual(run('image.sh', '2026-12-21').status, 0)
})

test('deployment binds a stable version to its commit and digest', t => {
  const { executable, run } = fixture(t)
  const digest = 'sha256:' + 'd'.repeat(64)
  executable('docker', 'if [ "$4" = --format ]; then echo "linux/amd64 1.2.3 $CNB_COMMIT"; else echo "Digest: '+digest+'"; fi')
  const result = run('deploy.sh', 'v1.2.3', 'prepare')
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.stdout.trim(),'##[set-output image_tag=1.2.3@' + digest + ']')
  for (const tag of ['latest', 'v1.2.3-rc.1', '2026-12-21', 'v1.2.4']) {
    assert.notEqual(run('deploy.sh', tag, 'prepare').status, 0)
  }
})

function downloadFixture(t, response) {
  const { cwd, executable, run } = fixture(t)
  writeFileSync(join(cwd, 'release.json'), response)
  executable('curl', [
    'case "$*" in',
    '  *api.github.com*)',
    '    case "$*" in *--location-trusted*) exit 2 ;; esac',
    '    case "$*" in *"--location "*"--proto =https"*) ;; *) echo \'{"message":"Moved Permanently"}\'; exit 0 ;; esac',
    '    case "$*" in *RIME-LMDG*) exit 3 ;; esac',
    '    cat release.json ;;',
    '  *)',
    '    case "$*" in *Authorization*|*test-only*|*--header*) exit 4 ;; esac',
    '    while [ "$1" != -o ]; do shift; done',
    '    echo "$3" > "$2" ;;',
    'esac'
  ].join('\n'))
  executable('node', 'exec "' + process.execPath + '" "$@"')
  const result = run('download-releases.sh', 'mirror-2026-12-22')
  return { result, cwd }
}

test('follow repo redirects and keep the Simplified model even when Traditional is listed first', t => {
  const names = ['a.exe', 'b.pkg', 'Fcitx5-Rime.zip', 'wanxiang-lts-zh-hant.gram', 'wanxiang-lts-zh-hans.gram']
  const assets = names.map(name => ({ name, browser_download_url: 'https://github.com/example/' + name }))
  const { cwd, result } = downloadFixture(t, JSON.stringify({ assets }))
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /amzxyz\/rime-wanxiang-data tags\/LTS/)
  const yaml = readFileSync('.cnb/pipeline/tag-push.yml', 'utf8')
  for (const [name, upstream] of [
    ['weasel-installer-latest.exe', 'a.exe'],
    ['Squirrel-latest.pkg', 'b.pkg'],
    ['Fcitx5-Rime.zip', 'Fcitx5-Rime.zip'],
    ['wanxiang-lts-zh-hans.gram', 'wanxiang-lts-zh-hans.gram']
  ]) {
    assert.ok(yaml.includes('- ' + name))
    assert.equal(readFileSync(join(cwd, name), 'utf8').trim(), 'https://github.com/example/' + upstream)
  }
})

test('report the failed upstream without logging credentials or raw error responses', t => {
  for (const [response, reason] of [
    ['<html>private-error</html>', 'invalid JSON'],
    ['{"message":"private-error"}', 'no assets array'],
    ['{"assets":[]}', 'missing asset .exe'],
    ['{"assets":[{"name":"a.exe","browser_download_url":"https://untrusted.invalid/a.exe"}]}', 'invalid download URL']
  ]) {
    const { result } = downloadFixture(t, response)
    assert.notEqual(result.status, 0)
    assert.ok(result.stderr.includes('rime/weasel latest:') && result.stderr.includes(reason), result.stderr)
    assert.doesNotMatch(result.stderr + result.stdout, /TypeError|test-only|private-error/)
  }
})

test('production uses the latest deploy plugin with the server URL and token imported together', () => {
  const yaml = readFileSync('.cnb/pipeline/site.yml', 'utf8')
  assert.match(yaml, /^\s+image: docker\.cnb\.cool\/bring\/tools\/isrvddeploy:latest$/m)
  assert.match(yaml, /^\s+api_url: \$DOC_ISRVD_URL$/m)
  assert.match(yaml, /^\s+api_token: \$DOC_ISRVD_TOKEN$/m)
  assert.match(yaml, /^\s+tag: \$DOC_IMAGE_TAG$/m)
  assert.doesNotMatch(yaml, /isrvddeploy@|api_url:\s*https?:/)
})

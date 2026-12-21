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

test('download names match the four upstream Release attachments', t => {
  const { cwd, executable, run } = fixture(t)
  executable('curl', [
    'case "$*" in',
    '  *api.github.com*) echo \'{"assets":[{"name":"a.exe","browser_download_url":"https://github.com/a.exe"},{"name":"b.pkg","browser_download_url":"https://github.com/b.pkg"},{"name":"c-Rime.zip","browser_download_url":"https://github.com/c-Rime.zip"},{"name":"d.gram","browser_download_url":"https://github.com/d.gram"}]}\' ;;',
    '  *) while [ "$1" != -o ]; do shift; done; echo test > "$2" ;;',
    'esac'
  ].join('\n'))
  executable('node', 'exec "' + process.execPath + '" "$@"')
  const result = run('download-releases.sh', '2026-12-21')
  assert.equal(result.status, 0, result.stderr)
  const yaml = readFileSync('.cnb/pipeline/tag-push.yml', 'utf8')
  for (const name of ['weasel-installer-latest.exe','Squirrel-latest.pkg','Fcitx5-Rime.zip','wanxiang-lts-zh-hans.gram']) {
    assert.ok(yaml.includes('- ' + name))
    assert.equal(readFileSync(join(cwd, name), 'utf8').trim(), 'test')
  }
})

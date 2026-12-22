import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { batchKey, collectionTags, listReleases, plan, prune, removeTag } from './mirror-releases.mjs'

const current = 'mirror-2026-12-22'
const previous = ['2026-12-01', '2026-12-08', '2026-12-15']
const assets = [
  'weasel-installer-latest.exe', 'Squirrel-latest.pkg', 'wanxiang-lts-zh-hans.gram',
  'Fcitx5-Rime.zip', 'oh-my-rime-online.zip', 'rime-ice-online.zip'
].map(name => ({ name, size: 42 }))

function fixture() {
  const batches = [...previous, current]
  const tags = new Map(batches.map((tag, i) => [tag, 'oid-' + i]))
  const releases = new Map(batches.map((tag, i) => [tag, {
    id: String(100 + i), tag_name: tag, draft: false, prerelease: false,
    is_latest: tag === current, assets: tag === current ? assets : assets.slice(2)
  }]))
  const actions = []
  const request = async (path, method) => {
    if (method === 'DELETE') {
      const release = [...releases.values()].find(r => path === '/' + r.id)
      assert.ok(release && !release.is_latest)
      actions.push('release ' + release.tag_name)
      releases.delete(release.tag_name)
      return
    }
    if (path.startsWith('?page=')) return path.startsWith('?page=1&') ? [...releases.values()] : []
    if (path === '/latest') return releases.get(current)
    assert.match(path, /^\/tags\//)
    return releases.get(path.slice(6)) ?? null
  }
  const drop = (name, oid, dryRun) => {
    assert.equal(oid, tags.get(name))
    if (dryRun) return
    assert.ok(!releases.has(name))
    actions.push('tag ' + name)
  }
  return { tags, releases, actions, request, drop }
}

test('recognize only strict dates and the optional same-day time', () => {
  assert.equal(batchKey('mirror-2028-02-29-235959'), '2028-02-29-235959')
  assert.equal(batchKey('2026-12-01'), '2026-12-01')
  for (const name of ['latest', '20251121', '1.0.0', 'v1.0.0-rc.2', '2026-02-29',
    'mirror-2026-12-15-test', 'mirror-2026-12-12-246000', 'mirror-2026-12-15/extra']) {
    assert.equal(batchKey(name), null)
  }
})

test('a fourth success removes one old Release before its tag, leaving versions alone', async () => {
  const { tags, releases, actions, request, drop } = fixture()
  releases.set('v1.0.0', { id: '999', tag_name: 'v1.0.0', draft: false, prerelease: false })
  await prune(current, request, tags, () => tags, drop)
  assert.deepEqual(actions, ['release 2026-12-01', 'tag 2026-12-01'])
  assert.deepEqual([...releases.keys()], [...previous.slice(1), current, 'v1.0.0'])
})

test('keep three successful pairs, ignore newer orphan tags and preserve drafts', () => {
  const { tags, releases } = fixture()
  const later = current + '-130001'
  tags.set(later, 'another')
  tags.set('mirror-2026-10-01', 'expired orphan')
  releases.get(previous[0]).draft = true
  assert.deepEqual(plan(tags, releases, current), ['mirror-2026-10-01'])
  releases.get(previous[1]).prerelease = true
  assert.deepEqual(plan(tags, releases, current), [])
})

test('a same-day repeat is a new batch even when it points to the same commit', () => {
  const { tags, releases } = fixture()
  const second = current + '-164000'
  tags.set(second, 'new-oid')
  releases.get(current).is_latest = false
  releases.set(second, { ...releases.get(current), id: '104', tag_name: second, is_latest: true })
  assert.deepEqual(plan(tags, releases, second), previous.slice(0, 2))
})

test('missing attachments, stale latest or a changed tag stop deletion', async () => {
  for (const problem of ['incomplete', 'empty', 'latest', 'changed', 'current-moved', 'release-changed']) {
    const { tags, releases, actions, request, drop } = fixture()
    const live = new Map(tags)
    const now = releases.get(current)
    if (problem === 'incomplete') now.assets = assets.slice(1)
    if (problem === 'empty') now.assets = [...assets.slice(1), { ...assets[0], size: 0 }]
    if (problem === 'changed') live.set(previous[0], 'replaced')
    if (problem === 'current-moved') live.set(current, 'replaced')
    const api = (path, method) => {
      if (path === '/latest' && problem === 'latest') return releases.get(previous[2])
      if (path === '/tags/' + previous[0] && problem === 'release-changed') {
        return { ...releases.get(previous[0]), id: '998' }
      }
      return request(path, method)
    }
    await assert.rejects(prune(current, api, tags, () => live, drop))
    assert.deepEqual(actions, [])
  }
})

test('a failing pre-push hook leaves all Releases and tags intact', async () => {
  const { tags, actions, request, releases } = fixture()
  const blocked = (name, oid, dryRun) => {
    assert.equal(dryRun, true)
    throw new Error('git-lfs was not found')
  }
  await assert.rejects(prune(current, request, tags, () => tags, blocked), /git-lfs/)
  assert.deepEqual(actions, [])
  assert.equal(releases.size, 4)
})

test('release deletion failure or delayed deletion preserves the tag', async () => {
  for (const failed of [true, false]) {
    const { tags, actions, request, drop } = fixture()
    const api = async (path, method) => {
      if (method !== 'DELETE') return request(path, method)
      if (failed) throw new Error('deletion denied')
    }
    await assert.rejects(prune(current, api, tags, () => tags, drop))
    assert.deepEqual(actions, [])
  }
})

test('read all pages and refuse duplicate records', async () => {
  const { releases } = fixture()
  const pages = [[...releases.values()].slice(0, 2), [...releases.values()].slice(2), []]
  assert.deepEqual(await listReleases(() => pages.shift()), releases)
  await assert.rejects(listReleases(() => [...releases.values()]), /unstable/)
})

test('real Git: verify annotations in a fresh checkout, refuse stale ID, delete only expected ref', t => {
  const tmp = mkdtempSync(join(tmpdir(), 'mirror-git-'))
  const cwd = process.cwd()
  const home = process.env.HOME
  t.after(() => {
    process.chdir(cwd)
    if (home !== undefined) process.env.HOME = home
    else delete process.env.HOME
    rmSync(tmp, { recursive: true, force: true })
  })
  process.env.HOME = tmp
  process.chdir(tmp)
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
  git('init', '--quiet', '--bare', 'remote.git')
  git('init', '--quiet', 'source')
  process.chdir(join(tmp, 'source'))
  git('config', 'user.name', 'Mirror test')
  git('config', 'user.email', 'test@example.invalid')
  git('commit', '-qm', 'fixture', '--allow-empty')
  git('tag', '-a', current, '-m', 'Mirror downloads ' + current)
  git('tag', '-a', previous[0], '-m', 'Auto Sync at ' + previous[0])
  git('tag', '-a', previous[1], '-m', 'manual')
  git('tag', '-a', 'v1.0.0-rc.2', '-m', 'release')
  git('tag', previous[2])
  git('push', '-q', '../remote.git', '--tags')
  process.chdir(tmp)
  git('init', '--quiet', 'ci')
  process.chdir(join(tmp, 'ci'))
  git('remote', 'add', 'origin', join(tmp, 'remote.git'))
  const found = collectionTags()
  assert.deepEqual([...found.keys()].sort(), [previous[0], current])
  const hook = join(process.cwd(), '.git/hooks/pre-push')
  writeFileSync(hook, '#!/bin/sh\necho "git-lfs was not found" >&2\nexit 1\n', {mode: 0o755})
  assert.throws(() => removeTag(previous[0], found.get(previous[0]), true), /git-lfs was not found/)
  writeFileSync(hook, '#!/bin/sh\nexit 0\n')
  removeTag(previous[0], found.get(previous[0]), true)
  assert.throws(() => removeTag(previous[0], found.get(current)))
  assert.equal(git('ls-remote', '--tags', '--refs', 'origin').split('\n').length, 5)
  removeTag(previous[0], found.get(previous[0]))
  assert.equal(git('ls-remote', '--tags', '--refs', 'origin').split('\n').length, 4)
  assert.deepEqual([...collectionTags().keys()], [current])
})

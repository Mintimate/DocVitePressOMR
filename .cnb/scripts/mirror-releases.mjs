import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const repo = 'Mintimate/rime/DocVitePressOMR'
const keep = 3
const assets = [
  'weasel-installer-latest.exe', 'Squirrel-latest.pkg', 'Fcitx5-Rime.zip',
  'wanxiang-lts-zh-hans.gram', 'oh-my-rime-online.zip', 'rime-ice-online.zip'
]

function requireState(ok, message) {
  if (!ok) throw new Error(message)
}

// Sort by the collection date, not by the underlying Git commit (often shared).
export function batchKey(name) {
  const m = /^(?:mirror-)?(20\d\d-\d\d-\d\d)(?:-([01]\d|2[0-3])([0-5]\d)([0-5]\d))?$/.exec(name)
  if (!m) return null
  const day = new Date(m[1] + 'T00:00:00Z')
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== m[1]) return null
  return name.replace(/^mirror-/, '')
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', timeout: 60000, stdio: 'pipe' }).trim()
}

function remoteTags() {
  const tags = new Map()
  for (const line of git('ls-remote', '--refs', '--tags', 'origin', 'refs/tags/20*', 'refs/tags/mirror-*').split('\n')) {
    const [oid, name] = line.split('\trefs/tags/')
    if (batchKey(name) && /^[a-f0-9]{40}$/.test(oid)) tags.set(name, oid)
  }
  return tags
}

// An exact date alone is insufficient: only annotated automation tags are ours.
export function collectionTags() {
  const refs = remoteTags()
  const tags = new Map()
  if (!refs.size) return tags
  git('fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head',
    'origin', ...Array.from(refs.keys(), name => 'refs/tags/' + name))
  for (const [name, oid] of refs) {
    if (git('cat-file', '-t', oid) !== 'tag') continue
    const raw = git('cat-file', 'tag', oid)
    const end = raw.indexOf('\n\n')
    const header = raw.slice(0, end).split('\n')
    const text = raw.slice(end + 2)
    if (!header.includes('type commit') || !header.includes('tag ' + name)) continue
    if (text === 'Mirror downloads ' + name || (!name.startsWith('mirror-') && text === 'Auto Sync at ' + name)) {
      tags.set(name, oid)
    }
  }
  return tags
}

export function removeTag(name, oid, dryRun = false) {
  const ref = 'refs/tags/' + name
  git('push', ...(dryRun ? ['--dry-run'] : []), '--no-follow-tags',
    '--force-with-lease=' + ref + ':' + oid, 'origin', ':' + ref)
}

async function api(suffix = '', method = 'GET') {
  const res = await fetch('https://api.cnb.cool/' + repo + '/-/releases' + suffix, {
    method, redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: { Authorization: 'Bearer ' + process.env.CNB_TOKEN, Accept: 'application/json' }
  })
  if (res.status === 404 && method === 'GET' && suffix.startsWith('/tags/')) return null
  requireState(res.ok, method + ' releases' + suffix + ' failed: HTTP ' + res.status)
  if (method === 'GET') return res.json()
}

export async function listReleases(request) {
  const releases = new Map()
  for (let page = 1; ; page++) {
    const rows = await request('?page=' + page + '&page_size=50')
    requireState(Array.isArray(rows), 'Unexpected CNB release response')
    if (!rows.length) return releases
    for (const row of rows) {
      requireState(row.tag_name && row.id && !releases.has(row.tag_name), 'Incomplete or unstable release list')
      releases.set(row.tag_name, row)
    }
  }
}

function complete(release) {
  return assets.every(name => release?.assets?.some(asset => asset.name === name && asset.size > 0))
}

function published(release) {
  return release && release.draft === false && release.prerelease === false
}

function assertLatest(release, current) {
  requireState(release?.tag_name === current && release.is_latest === true && published(release) && complete(release),
    'Current collection is not a complete latest release; skipping cleanup')
}

export function plan(tags, releases, current) {
  requireState(tags.has(current), 'Unrecognized current collection')
  assertLatest(releases.get(current), current)
  const batches = [...tags.keys()].filter(name => published(releases.get(name)))
    .sort((a, b) => batchKey(b).localeCompare(batchKey(a)))
  if (batches.length < keep) return []
  const retained = new Set([current, ...batches.filter(t => t !== current).slice(0, keep - 1)])
  const cutoff = [...retained].map(batchKey).sort()[0]
  // A failed tag-only cleanup can be retried after it ages out of the retained window.
  return [...tags.keys()].filter(name => {
    if (retained.has(name)) return false
    const release = releases.get(name)
    if (!release) return batchKey(name) < cutoff
    return published(release) && release.is_latest === false
  })
}

export async function prune(current, request = api, tags = collectionTags(), refs = remoteTags, drop = removeTag) {
  const releases = await listReleases(request)
  const candidates = plan(tags, releases, current)
  assertLatest(await request('/latest'), current)
  console.log('Expired mirror batches:', candidates.join(', ') || 'none')
  // Run the actual Git hooks and check leases before the first Release deletion.
  for (const name of candidates) drop(name, tags.get(name), true)
  for (const name of candidates) {
    const oid = tags.get(name)
    const release = releases.get(name)
    const path = '/tags/' + name
    const live = await request(path)
    const remote = refs()
    requireState(remote.get(name) === oid && remote.get(current) === tags.get(current), 'Tag moved: ' + name)
    if (release) {
      requireState(live?.id === release.id && live.tag_name === name && live.is_latest === false &&
        published(live) && /^\d+$/.test(live.id), 'Release changed: ' + name)
      assertLatest(await request('/latest'), current)
      await request('/' + live.id, 'DELETE')
    }
    requireState((await request(path)) === null, 'Release still exists: ' + name)
    assertLatest(await request('/latest'), current)
    drop(name, oid)
  }
}

async function main(mode) {
  const { CNB_TOKEN, CNB_BRANCH: tag, CNB_EVENT, CNB_REPO_SLUG_LOWERCASE: slug } = process.env
  requireState(CNB_TOKEN && slug === repo.toLowerCase() && CNB_EVENT === 'tag_push' &&
    tag?.startsWith('mirror-') && batchKey(tag), 'Expected a mirror tag push in ' + repo)
  if (mode === 'check') {
    requireState(collectionTags().has(tag), 'Expected an annotated mirror tag')
    requireState((await api('/tags/' + tag)) === null, 'Release exists; start a fresh collection instead')
  } else if (mode === 'verify') {
    for (let attempt = 0; attempt < 5; attempt++) {
      const release = await api('/tags/' + tag)
      if (release?.tag_name === tag && complete(release)) return
      await delay(2000)
    }
    throw new Error('Incomplete mirror upload; keeping previous latest')
  } else if (mode === 'prune') {
    await prune(tag)
  } else {
    throw new Error('Expected check, verify or prune')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv[2])
}

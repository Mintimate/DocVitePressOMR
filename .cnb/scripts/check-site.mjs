import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = '.vitepress/dist'
for (const name of [
  'index.html', '404.html', 'en/index.html', 'zh/guide/index.html', 'en/guide/index.html',
  'mcp/index.html', 'sitemap.xml', 'robots.txt', 'assets/chunks/Fcitx5.wasm',
  ...['Config', 'Core', 'Utils'].map(lib => 'assets/chunks/libFcitx5' + lib + '.so'),
  'resources/fcitx5Online/rime-mint.zip', 'resources/ohMyRimeThemeForFcitx5.zip', 'resources/mint_green.conf'
]) {
  const path = join(root, name)
  const stat = statSync(path)
  if (!stat.isFile() || !stat.size) throw new Error('Missing site file: ' + name)
  const head = readFileSync(path).subarray(0, 64)
  if (head.toString().startsWith('version https://git-lfs.github.com/spec/')) throw new Error('Git LFS pointer: ' + name)
  if (name.endsWith('.zip') && head.toString('hex', 0, 2) !== '504b') throw new Error('Invalid ZIP: ' + name)
  if (name.endsWith('.wasm') && head.toString('hex', 0, 4) !== '0061736d') throw new Error('Invalid WASM: ' + name)
}
console.log('Verified bilingual docs, sitemap, MCP notice and Fcitx5 assets')

#!/usr/bin/env bash
set -euo pipefail

# Follow GitHub repository moves. Send the token only with the API request;
# curl strips Authorization on cross-origin redirects. Never use --location-trusted.
download() {
  local repo=$1 release=$2 selector=$3 filename=$4 metadata url
  printf '[mirror] %s %s -> %s\n' "$repo" "$release" "$filename"
  if ! metadata=$(curl -fsS --location --proto '=https' --max-redirs 5 --retry 3 --max-time 60 \
    --header @- "https://api.github.com/repos/$repo/releases/$release" \
    <<<"Authorization: Bearer $GIT_PUBLIC_ACCESS_TOKEN"); then
    echo "[mirror] $repo $release: GitHub release request failed" >&2
    return 1
  fi
  url=$(node -e '
    const [repo, ref, selector] = process.argv.slice(1)
    function fail(reason) {
      console.error(`[mirror] ${repo} ${ref}: ${reason}`)
      process.exit(1)
    }
    let release
    try {
      release = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    } catch {
      fail("invalid JSON from GitHub")
    }
    if (!Array.isArray(release?.assets)) fail("GitHub response has no assets array")
    const asset = release.assets.find(a => typeof a?.name === "string" &&
      (selector.startsWith(".") ? a.name.endsWith(selector) : a.name === selector))
    if (!asset) fail("missing asset " + selector)
    if (typeof asset.browser_download_url !== "string" ||
        !asset.browser_download_url.startsWith("https://github.com/")) fail("invalid download URL for " + selector)
    console.log(asset.browser_download_url)
  ' "$repo" "$release" "$selector" <<<"$metadata")
  curl -fsSL --proto '=https' --retry 3 --max-time 900 -o "$filename" "$url"
  test -s "$filename"
}

download rime/weasel latest .exe weasel-installer-latest.exe
download rime/squirrel latest .pkg Squirrel-latest.pkg
download fcitx-contrib/fcitx5-macos-installer latest Fcitx5-Rime.zip Fcitx5-Rime.zip
download amzxyz/rime-wanxiang-data tags/LTS wanxiang-lts-zh-hans.gram wanxiang-lts-zh-hans.gram

#!/usr/bin/env bash
set -euo pipefail

# Read asset URLs from the GitHub JSON response. Keep API credentials off asset redirects.
download() {
  local repo=$1 release=$2 suffix=$3 filename=$4 url
  url=$(curl -fsS --retry 3 --max-time 60 -H "Authorization: Bearer $GIT_PUBLIC_ACCESS_TOKEN" \
    "https://api.github.com/repos/$repo/releases/$release" | node -e '
      const release = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
      const asset = release.assets.find(a => a.name.endsWith(process.argv[1]))
      if (!asset || !asset.browser_download_url.startsWith("https://github.com/")) process.exit(1)
      console.log(asset.browser_download_url)
    ' "$suffix")
  curl -fsSL --proto '=https' --retry 3 --max-time 900 -o "$filename" "$url"
  test -s "$filename"
}

download rime/weasel latest .exe weasel-installer-latest.exe
download rime/squirrel latest .pkg Squirrel-latest.pkg
download fcitx-contrib/fcitx5-macos-installer latest Rime.zip Fcitx5-Rime.zip
download amzxyz/RIME-LMDG tags/LTS .gram wanxiang-lts-zh-hans.gram

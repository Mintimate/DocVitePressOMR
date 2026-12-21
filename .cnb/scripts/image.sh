#!/bin/sh
set -eu
case "$CNB_BRANCH" in
  v[0-9]*) version=${CNB_BRANCH#v} ;;
  *) echo 'Expected vX.Y.Z or vX.Y.Z-rc.N' >&2; exit 1 ;;
esac
printf '%s\n' "$version" | grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-rc\.[0-9]+)?$' || exit 1
repo="$CNB_DOCKER_REGISTRY/$CNB_REPO_SLUG_LOWERCASE"
image="$repo:$version"
test -s .env.production.local
config_rev=$(sha256sum .env.production.local | cut -d ' ' -f 1)
DOCKER_BUILDKIT=1 docker build --platform linux/amd64 \
  --secret id=site_env,src=.env.production.local --build-arg SITE_CONFIG_REV="$config_rev" \
  --build-arg VERSION="$version" --build-arg REVISION="$CNB_COMMIT" -t "$image" .

cid=$(docker run -d --network none --read-only --cap-drop ALL "$image")
trap 'docker rm -f "$cid" >/dev/null' EXIT
attempt=0
until docker exec "$cid" /docs healthcheck; do
  attempt=$((attempt+1))
  if [ "$attempt" -ge 18 ]; then docker logs "$cid"; exit 1; fi
  sleep 1
done
docker push "$image"
case "$version" in
  *-rc.*) echo "Published candidate $version" ;;
  *) docker tag "$image" "$repo:latest"; docker push "$repo:latest" ;;
esac

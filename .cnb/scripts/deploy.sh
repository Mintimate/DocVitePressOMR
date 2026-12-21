#!/bin/sh
set -eu

fail() { printf '%s\n' "$*" >&2; exit 1; }

[ "$CNB_EVENT" = tag_deploy.production ] || fail 'Only Tag → production can deploy.'
[ "$CNB_REPO_SLUG_LOWERCASE" = mintimate/rime/docvitepressomr ] || fail 'Unexpected repository.'
[ "$CNB_DOCKER_REGISTRY" = docker.cnb.cool ] || fail 'Unexpected registry.'
[ "$tag_name" = "$CNB_BRANCH" ] || fail 'Selected tag does not match the CNB event.'
case "$CNB_BRANCH" in
  v[0-9]*) version=$(printf '%s' "$CNB_BRANCH" | cut -c2-) ;;
  *) fail 'Select a stable vX.Y.Z tag.' ;;
esac
case "$version" in *[!0-9.]*) fail 'Production accepts stable releases only.' ;; esac
printf '%s\n' "$version" | grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' ||
  fail 'Select a stable vX.Y.Z tag.'

case "$1" in
  prepare)
    repo="$CNB_DOCKER_REGISTRY/$CNB_REPO_SLUG_LOWERCASE"
    # The release workflow publishes v1.2.3 as :1.2.3. Never fall back to latest.
    manifest=$(docker buildx imagetools inspect "$repo:$version") ||
      fail "No image for $CNB_BRANCH. Check that the tag build finished."
    digest=$(printf '%s\n' "$manifest" | awk '$1 == "Digest:" {print $2; exit}')
    printf '%s\n' "$digest" | grep -Eq '^sha256:[a-f0-9]{64}$' || fail 'Missing image digest.'
    metadata=$(docker buildx imagetools inspect --format \
      '{{.Image.OS}}/{{.Image.Architecture}} {{index .Image.Config.Labels "org.opencontainers.image.version"}} {{index .Image.Config.Labels "org.opencontainers.image.revision"}}' \
      "$repo@$digest")
    [ "$metadata" = "linux/amd64 $version $CNB_COMMIT" ] ||
      fail 'Image platform, release version or source commit does not match this tag.'
    # The plugin formats registry/image:tag. Pin the verified digest even if the tag moves.
    printf '##[set-output image_tag=%s@%s]\n' "$version" "$digest"
    ;;
  verify)
    attempt=0
    while [ "$attempt" -lt 30 ]; do
      if body=$(curl -fsS --max-time 5 -H 'Cache-Control: no-cache' https://www.mintimate.cc/api/v1/health) &&
        printf '%s' "$body" | tr -d '[:space:]' | grep -Fq '"status":"ok"' &&
        printf '%s' "$body" | tr -d '[:space:]' | grep -Fq "\"version\":\"$version\""; then
        printf 'FlagShip is serving %s\n' "$CNB_BRANCH"
        exit 0
      fi
      attempt=$((attempt + 1))
      sleep 2
    done
    fail "Public /health did not confirm $CNB_BRANCH. Check iSrvd before deploying again."
    ;;
  *) fail 'Expected prepare or verify.' ;;
esac

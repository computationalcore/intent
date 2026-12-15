#!/usr/bin/env bash
# Publish @jbvsmo/intent to npm.
#
#   NPM_TOKEN=<a publish token for the @jbvsmo scope> bash scripts/publish.sh
#
# The token is read from the environment only (on the maintainer's machine it lives in a
# gitignored secrets file). It goes into a throw-away npm config, never into ~/.npmrc,
# the repository or the shell history. Refuses to publish a dirty tree.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${NPM_TOKEN:?NPM_TOKEN is not set (a publish token for the @jbvsmo scope)}"
if [ -n "$(git status --porcelain)" ]; then
  echo "publish: commit first (the working tree is dirty)" >&2
  exit 1
fi
pkg() { node --input-type=commonjs -p "JSON.parse(require('fs').readFileSync('package.json', 'utf8')).$1"; }
name=$(pkg name); version=$(pkg version)
if npm view "$name@$version" version >/dev/null 2>&1; then
  echo "publish: $name@$version is already on npm" >&2
  exit 1
fi

tmp=$(mktemp)
trap 'rm -f "$tmp"' EXIT
chmod 600 "$tmp"
printf '//registry.npmjs.org/:_authToken=%s\n' "$NPM_TOKEN" > "$tmp"

echo "publishing $name@$version as $(npm whoami --userconfig "$tmp")"
npm test
npm pack --dry-run >/dev/null
npm publish --userconfig "$tmp"
# the registry may answer 202 and process a new package for a few minutes before serving it
for _ in $(seq 1 40); do
  if npm view "$name@$version" name version license dist.tarball dist.unpackedSize --userconfig "$tmp" 2>/dev/null; then
    echo "published: https://www.npmjs.com/package/$name/v/$version"
    exit 0
  fi
  sleep 15
done
echo "publish: $name@$version was accepted but is not visible yet; check https://www.npmjs.com/package/$name" >&2
exit 1

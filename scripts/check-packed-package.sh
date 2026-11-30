#!/bin/bash
# Installs the packed package without dev dependencies in an empty project and checks it runs.
set -euo pipefail
work="$1"; repo="$(cd "$2" && pwd)"
rm -rf "$work" && mkdir -p "$work/app"
(cd "$repo" && npm pack --pack-destination "$work" --silent >/dev/null)
cd "$work/app"
npm init -y >/dev/null
npm install --omit=dev --ignore-scripts --silent "$work"/witcher-*.tgz >/dev/null
expected=$(node -p "require('$repo/package.json').version")
actual=$(npx witcher --version | tail -1)
if [ "$actual" != "$expected" ]; then
  echo "::error::witcher --version printed $actual, expected $expected"
  exit 1
fi
npx witcher --help >/dev/null
echo "packed package OK ($actual)"

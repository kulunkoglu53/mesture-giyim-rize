#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"
node scripts/embed-site.mjs
rm -rf dist
mkdir -p dist/server dist/drizzle
cat worker/generated-data.js > dist/server/index.js
sed -n '3,$p' worker/index.js >> dist/server/index.js
cp -R drizzle/. dist/drizzle/
echo "Built Worker bundle at $root/dist/server/index.js"

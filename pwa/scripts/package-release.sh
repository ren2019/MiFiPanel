#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <output-directory> (run npm ci and npm run build in pwa first)" >&2
  exit 2
fi

mkdir -p "$1"
output_dir=$(cd "$1" && pwd)
pwa_dir=$(cd "$(dirname "$0")/.." && pwd)
repo_dir=$(dirname "$pwa_dir")
cd "$pwa_dir"

test -f dist/index.html || { echo 'Run npm run build in pwa first.' >&2; exit 1; }
version=$(node -p "require('./package.json').version")
asset="MiFiPanel-v${version}.zip"
for item in "$asset" "$asset.sha256"; do
  if [[ -e "$output_dir/$item" ]]; then
    echo "Output already exists: $output_dir/$item" >&2
    exit 1
  fi
done

scratch=$(mktemp -d)
trap 'rm -r "$scratch"' EXIT
bundle="$scratch/MiFiPanel"
mkdir -p "$bundle/scripts" "$bundle/licenses"
cp -R dist "$bundle/"
cp scripts/serve.mjs "$bundle/scripts/"
cp "$repo_dir/LICENSE" "$repo_dir/THIRD_PARTY_NOTICES.md" "$bundle/"
cp "$repo_dir/docs/INSTALL.md" "$bundle/INSTALL.md"
printf 'MiFiPanel %s\n' "$version" > "$bundle/VERSION"

node --input-type=module - "$bundle/licenses" <<'JS'
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const licenses = process.argv[2];
const dependencies = execFileSync('npm', ['ls', '--all', '--omit=dev', '--parseable'], { encoding: 'utf8' })
  .trim().split(/\r?\n/).map((directory) => resolve(directory))
  .filter((directory) => directory !== process.cwd());
for (const dependency of new Set(dependencies)) {
  const { name, version } = JSON.parse(readFileSync(join(dependency, 'package.json'), 'utf8'));
  const notices = readdirSync(dependency).filter((entry) => /^(licen[cs]es?|copying|notice)(?:[.-].*)?$/i.test(entry));
  if (notices.length === 0) throw new Error(`Missing license notice for ${name}@${version}`);
  const destination = join(licenses, name, version);
  mkdirSync(destination, { recursive: true });
  for (const notice of notices) cpSync(join(dependency, notice), join(destination, notice), { recursive: true });
}
JS

(
  cd "$scratch"
  zip -q -r "$output_dir/$asset" MiFiPanel
)
(
  cd "$output_dir"
  if command -v shasum >/dev/null; then
    shasum -a 256 "$asset" > "$asset.sha256"
  else
    sha256sum "$asset" > "$asset.sha256"
  fi
)
printf 'Packaged %s\n' "$output_dir/$asset"

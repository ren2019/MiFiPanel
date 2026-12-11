#!/usr/bin/env bash
set -euo pipefail
umask 077

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 {doctor|session|health|diagnostics|sms|wifi|charge|cellular|devices|device-regressions|backend-compatibility} " >&2
  exit 2
fi

journey=$1
browser_test=
case "$journey" in
  doctor|session|diagnostics) ;;
  health) browser_test=health-refresh; origin_var=PWA05_ORIGIN ;;
  sms) browser_test=sms; origin_var=PWA07_ORIGIN ;;
  wifi) browser_test=wifi; origin_var=PWA08_ORIGIN ;;
  charge) browser_test=charge-control; origin_var=PWA09_ORIGIN ;;
  cellular) browser_test=cellular; origin_var=PWA10_ORIGIN ;;
  devices) browser_test=device-profiles; origin_var=PWA_DEVICES_ORIGIN ;;
  device-regressions) browser_test=device-regressions; origin_var=PWA_DEVICES_ORIGIN ;;
  backend-compatibility) browser_test=backend-compatibility; origin_var=PWA_DEVICES_ORIGIN ;;
  *) echo "Unknown journey: $journey" >&2; exit 2 ;;
esac

scripts=$(cd "$(dirname "$0")" && pwd)
source_root=$(cd "$scripts/../.." && pwd)
if [[ ! -f "$source_root/pwa/tests/sms.browser.cjs" ]]; then
  echo "The MiFiPanel browser suites were not found." >&2
  exit 2
fi
if [[ -z "${PLAYWRIGHT_PATH:-}" ]]; then
  echo "Set PLAYWRIGHT_PATH to the Playwright package directory. See README.md." >&2
  exit 2
fi
node -e 'require(process.env.PLAYWRIGHT_PATH)' || exit 2

evidence_root="${XDG_STATE_HOME:-$HOME/.local/state}/mifipanel-verify"
mkdir -p "$evidence_root"
evidence_root=$(cd "$evidence_root" && pwd)
evidence=$(mktemp -d "$evidence_root/$journey.XXXXXX")
scratch=$(mktemp -d "${TMPDIR:-/tmp}/mifipanel-verify.XXXXXX")
mock_pid=
pwa_pid=

cleanup() {
  local result=$? pid
  for pid in "$pwa_pid" "$mock_pid"; do
    [[ -n "$pid" ]] || continue
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    if kill -0 "$pid" 2>/dev/null; then result=1; fi
  done
  node -e 'require("node:fs").rmSync(process.argv[1], {recursive: true})' "$scratch" || result=1
  printf 'pwa_pid=%s\nmock_pid=%s\nscratch=%s\nexit=%s\n' "$pwa_pid" "$mock_pid" "$scratch" "$result" > "$evidence/cleanup.txt"
  printf 'Evidence: %s\n' "$evidence"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

printf 'Evidence: %s\n' "$evidence"
{
  printf 'journey=%s\nsource=%s\nrevision=' "$journey" "$source_root"
  if [[ -e "$source_root/.git" ]]; then
    git -C "$source_root" rev-parse HEAD
    git -C "$source_root" status --short -- pwa
  else
    printf 'source archive\n'
  fi
  node --version
} > "$evidence/source.txt"
mkdir "$scratch/pwa"
cp -R "$source_root"/pwa/{package.json,package-lock.json,tsconfig.json,vite.config.ts,index.html,src,public,mock,tests,vendor} "$scratch/pwa/"
cd "$scratch/pwa"
(npm ci --no-audit --no-fund && npm run build) > "$evidence/build.log" 2>&1 || { tail -40 "$evidence/build.log" >&2; exit 1; }

ports=$(node --input-type=module - <<'JS'
import { createServer } from 'node:net';
const servers = [createServer(), createServer()];
for (const server of servers) {
  await new Promise((ready, fail) => server.once('error', fail).listen(0, '127.0.0.1', ready));
}
console.log(servers.map((server) => server.address().port).join(' '));
for (const server of servers) server.close();
JS
)
read -r mock_port pwa_port <<< "$ports"
origin="http://127.0.0.1:$pwa_port"
MOCK_PORT="$mock_port" MOCK_DEVICE=U60-Pro node mock/openui-mock.mjs > "$evidence/mock.log" 2>&1 &
mock_pid=$!
OPENUI_TARGET="http://127.0.0.1:$mock_port" node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port "$pwa_port" --strictPort > "$evidence/preview.log" 2>&1 &
pwa_pid=$!

doctor() {
  local public private
  lsof -a -p "$pwa_pid" -iTCP@127.0.0.1:"$pwa_port" -sTCP:LISTEN || return 1
  lsof -a -p "$mock_pid" -iTCP@127.0.0.1:"$mock_port" -sTCP:LISTEN || return 1
  curl --noproxy '*' -fsS --max-time 2 "$origin/" -o "$scratch/served-index.html" || return 1
  cmp "$scratch/served-index.html" dist/index.html || return 1
  public=$(curl --noproxy '*' -fsS --max-time 2 "$origin/api/public/dashboard") || return 1
  private=$(curl --noproxy '*' -sS --max-time 2 -o /dev/null -w '%{http_code}' "$origin/api/dashboard") || return 1
  [[ "$private" == 401 ]] || return 1
  node -e 'const {ok, data} = JSON.parse(process.argv[1]); if (!ok || data?.auth_mode !== "openui" || data?.battery?.percent !== 76) process.exit(1)' "$public" || return 1
  printf 'Build index matched at %s. Public mock telemetry ready. Private dashboard rejected anonymous access (%s).\n' "$origin" "$private"
}

ready=false
for attempt in {1..40}; do
  if doctor > "$evidence/doctor.txt" 2>&1; then ready=true; break; fi
  if ! kill -0 "$mock_pid" "$pwa_pid" 2>/dev/null; then break; fi
  sleep 0.25
done
if [[ "$ready" != true ]]; then
  cat "$evidence"/{doctor.txt,mock.log,preview.log} >&2
  exit 1
fi
cat "$evidence/doctor.txt"
[[ "$journey" != doctor ]] || exit 0

if [[ -n "$browser_test" ]]; then
  unset PWA08_BASELINE_ORIGIN
  env "$origin_var=$origin" "PWA_EVIDENCE_DIR=$evidence" node "tests/$browser_test.browser.cjs" > "$evidence/journey.log" 2>&1 || { cat "$evidence/journey.log" >&2; exit 1; }
else
  "$scripts/verify-browser.cjs" "$journey" "$origin" "$evidence" > "$evidence/journey.log" 2>&1 || { cat "$evidence/journey.log" >&2; exit 1; }
fi
cat "$evidence/journey.log"

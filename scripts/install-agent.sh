#!/usr/bin/env bash
# Install the device-bridge bundle into a DSH profile and run the web host as a
# systemd user service. Usage: install-agent.sh [package-dir] [profile] [port]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PKG="${1:-$ROOT/packages/plugin}"
PROFILE="${2:-web}"
PORT="${3:-3081}"

command -v node >/dev/null || { echo "Node >= 24.9 is required" >&2; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>24||(a===24&&(b>9||b===9))?0:1)' \
  || { echo "Node >= 24.9 is required (found $(node -v))" >&2; exit 1; }
command -v dsh >/dev/null || { echo "dsh is missing: npm i -g @deepseek-ai/dsh@0.2.2-rc.5" >&2; exit 1; }
command -v pnpm >/dev/null || npm i -g pnpm@11

dsh --profile "$PROFILE" --dump-config >/dev/null 2>&1 || true
dsh plugin --profile "$PROFILE" add "$PKG"

python3 - "$PROFILE" <<'PY'
import json, pathlib, sys
profile = sys.argv[1]
p = pathlib.Path.home()/f'.dsh/profiles/{profile}/package.json'
d = json.loads(p.read_text())
bundles = d.setdefault('dsh', {}).setdefault('profile', {}).setdefault('bundles', [])
if 'dsh-device-bridge' not in bundles:
    bundles.append('dsh-device-bridge')
    p.write_text(json.dumps(d, indent=2, ensure_ascii=False))
    print(f'added bundle entry to {p}')
PY

"$ROOT/scripts/install-linux-service.sh" "$PORT"
echo "done: open the DSH web UI locally or over tailscale and press Install/Generate in the Devices page"

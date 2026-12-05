#!/usr/bin/env bash
# Remove the service, the bundle entry, and the package from a profile.
# Usage: uninstall-agent.sh [profile] [--purge-state]
set -euo pipefail
PROFILE="${1:-web}"
PURGE="${2:-}"

systemctl --user disable --now dsh-device-bridge.service 2>/dev/null || true
rm -f "$HOME/.config/systemd/user/dsh-device-bridge.service"
systemctl --user daemon-reload 2>/dev/null || true

python3 - "$PROFILE" <<'PY'
import json, pathlib, sys
profile = sys.argv[1]
p = pathlib.Path.home()/f'.dsh/profiles/{profile}/package.json'
if not p.exists():
    raise SystemExit(0)
d = json.loads(p.read_text())
bundles = d.get('dsh', {}).get('profile', {}).get('bundles', [])
if 'dsh-device-bridge' in bundles:
    bundles.remove('dsh-device-bridge')
deps = d.get('dependencies', {})
deps.pop('dsh-device-bridge', None)
p.write_text(json.dumps(d, indent=2, ensure_ascii=False))
print(f'removed bundle entry from {p}')
PY

if command -v pnpm >/dev/null; then
  ( cd "$HOME/.dsh/profiles/$PROFILE" && pnpm install --silent ) || true
fi
if [ "$PURGE" = "--purge-state" ]; then
  rm -rf "$HOME/.dsh/device-bridge"
  echo "removed local device state"
fi
echo "uninstalled"

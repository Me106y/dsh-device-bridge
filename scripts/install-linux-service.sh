#!/usr/bin/env bash
# Install the DSH web profile (with this plugin) as a systemd user service.
# Usage: ./scripts/install-linux-service.sh [port]
set -euo pipefail

PORT="${1:-3081}"
DSH_BIN="$(command -v dsh || true)"
if [ -z "$DSH_BIN" ]; then
  echo "dsh was not found on PATH; install it first (npm i -g @deepseek-ai/dsh)" >&2
  exit 1
fi

UNIT_DIR="$HOME/.config/systemd/user"
UNIT="$UNIT_DIR/dsh-device-bridge.service"
mkdir -p "$UNIT_DIR"
sed -e "s|__DSH__|$DSH_BIN|g" -e "s|__PORT__|$PORT|g" \
  "$(dirname "$0")/../packaging/systemd/dsh-device-bridge.service" > "$UNIT"

systemctl --user daemon-reload
systemctl --user enable --now dsh-device-bridge.service
echo "installed $UNIT (port $PORT)"
systemctl --user --no-pager status dsh-device-bridge.service | head -5

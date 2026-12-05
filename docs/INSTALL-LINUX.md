# Install the host on Linux

This is the exact path verified on a Debian/Ubuntu machine (x86_64) on 2026-12-05.

## 1. Node 24.9+

`@deepseek-ai/dsh@0.2.2-rc.5` requires Node >= 24.9. If nodejs.org is unreachable,
install from a mirror into your home directory (no sudo):

```sh
V=24.23.0
mkdir -p ~/node
curl -fsSL "https://npmmirror.com/mirrors/node/v$V/node-v$V-linux-x64.tar.xz" -o /tmp/node.tar.xz
tar -xJf /tmp/node.tar.xz --strip-components=1 -C ~/node
export PATH="$HOME/node/bin:$PATH"
printf '\nexport PATH=$HOME/node/bin:$PATH\n' >> ~/.bashrc
node -v   # v24.x
```

## 2. DSH CLI and pnpm

```sh
npm config set registry https://registry.npmmirror.com
npm i -g @deepseek-ai/dsh@0.2.2-rc.5 --allow-scripts=@deepseek-ai/dsh-subprocess-local,koffi,node-pty,protobufjs
npm i -g pnpm@11
dsh --version
```

## 3. Install the plugin into the web profile

```sh
dsh --profile web --dump-config >/dev/null 2>&1 || true   # create the profile
dsh plugin --profile web add /absolute/path/to/dsh-device-bridge/packages/plugin
python3 - <<'PY'
import json, pathlib
p = pathlib.Path.home()/'.dsh/profiles/web/package.json'
d = json.loads(p.read_text())
bundles = d['dsh']['profile']['bundles']
if 'dsh-device-bridge' not in bundles:
    bundles.append('dsh-device-bridge')
    p.write_text(json.dumps(d, indent=2, ensure_ascii=False))
PY
```

## 4. Run it as a service

```sh
./scripts/install-linux-service.sh 3081
```

The unit runs `dsh --profile web --port 3081 --no-open`. Enable lingering so it
survives logout:

```sh
loginctl enable-linger "$USER"
```

## 5. Tailscale

```sh
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up
tailscale status
```

The plugin reconciles `tailscale serve --set-path /dsh-device-bridge` on startup,
pointing it at its own loopback bridge port (41309 by default).

## 6. Verify

```sh
curl -s http://127.0.0.1:3081/dsh-device-bridge/v1/handshake
curl -s https://<host>.<tailnet>.ts.net/dsh-device-bridge/v1/handshake
curl -s -o /dev/null -w '%{http_code}\n' https://<host>.<tailnet>.ts.net/dsh-device-bridge/v1/self   # 401 expected
```

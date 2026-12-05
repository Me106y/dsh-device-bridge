# dsh-device-bridge

Attach this DeepSeek Harness to a DSH running on another device, and work in that device's sessions from here — same native conversation surface, execution stays on the other machine.

**Status: M0 (self-use PoC).** M0 ships discovery, the Devices page, and the wire skeleton. Remote conversation mirroring is M1.

## Layout

```
packages/plugin/        installable DSH bundle (host + browser halves)
  index.js              Host entry: /dsh-device-bridge routes on the shared web server
  client.js             Browser artifact: sidebar entry + Devices page
  src/host/             routes, state, Tailscale discovery
  src/protocol.js       wire vocabulary (single source of truth for the Host half)
  cordis.patch.yml      bundle patch (one row)
  locale/               plugin-manager metadata (en, zh)
  docs/DETAIL.md        plugin detail page
scripts/check.mjs       static checks (manifest, locale, duplicated constants)
PRD.md                  product requirements and decisions
```

## Install (development)

```sh
node scripts/check.mjs
```

Then install the bundle directory into the current profile with the plugin manager
(`install_bundle`, target = absolute path of `packages/plugin`), or use
**Plugins → Add plugin** and pick that directory. A profile change needs a Desktop
restart before new JavaScript is loaded.

## What M0 does

- Host: `handshake`, `devices`, `self`, `attach`, `pair/code`, `pair`, `pair/request`,
  `devices/:id/revoke`, `probe`, and the M0 probe routes (`probe/mirror`, `probe/selftest`).
- Pairing: the attached-to device mints a 6-digit code (attach switch gates it); the
  controller posts its device id + public key and keeps the returned token.
- Tailscale: the status card reports installed/ready state. On macOS, **Install Tailscale**
  downloads the official package from `pkgs.tailscale.com`, verifies the published sha256
  and Tailscale's Developer ID Installer signature, then runs `installer` through macOS's
  administrator prompt and launches the app. Silent elevation is impossible by design;
  Linux only prints the install command.
- M0 probe (**Devices → M0 probe**): creates a stub session with a pre-registered Agent
  and streams a synthetic turn. Verified on 2026-12-04: the native chat renders the
  streamed answer and the durable message, with no local agent loop.
- Discovery: same-user, online peers from `tailscale status --json`, probed over
  `https://<peer>/dsh-device-bridge/v1/handshake`.
- Client: **Devices** page in the left sidebar with cards (name, online state,
  account, version) and a Remove action. **Start conversation** is disabled until M1.

## Verified in M0 (2026-12-04)

- Mirrored-session probe: stub session + pre-registered Agent + synthetic stream renders in the native chat.
- Tailnet surface: `handshake` answers over `https://<node>.<tailnet>.ts.net/dsh-device-bridge/v1/handshake`;
  token-gated routes answer 401 without a paired token; pairing through the tailnet succeeds.
- Dedicated loopback bridge listener (Q47) because `tailscale serve` strips the mount prefix and
  makes proxied requests look like loopback.
- Real two-device: the Mac discovers `rog` (Linux, same tailnet account) automatically and pairs
  through `https://rog.tailc92fe1.ts.net`; both sides list the peer afterwards.
- Approval forwarding is implemented with a fail-closed 180s timeout; the real
  end-to-end UI path is **not yet verified** (needs an `ask`-policy turn).
- Known gap: the bridge listener uses an ephemeral port, so a DSH restart leaves the existing
  `tailscale serve` target stale until **Run serve** is pressed again.

## One-shot host install (Linux)

On the machine that should be controlled:

```sh
./scripts/install-agent.sh /abs/path/to/dsh-device-bridge/packages/plugin web 3081
```

It checks Node >= 24.9, installs the bundle into the `web` profile, adds the bundle
entry, and enables the systemd user service. Remove it with:

```sh
./scripts/uninstall-agent.sh web            # keep local device state
./scripts/uninstall-agent.sh web --purge-state
```

## Run the host as a service (Linux)

```sh
./scripts/install-linux-service.sh 3081
```

The script writes `~/.config/systemd/user/dsh-device-bridge.service`, enables it with
`--no-open` (a service must not launch a browser), and starts it. With lingering enabled
(`loginctl enable-linger $USER`) the host keeps running after logout.

## Package the bundle

```sh
pnpm --dir packages/plugin pack
```

This produces `packages/plugin/dsh-device-bridge-<version>.tgz` containing only the host,
client, locale, docs, icon, and patch files.

## Security notes (M0)

- Only `/dsh-device-bridge/*` is meant to be exposed (`tailscale serve` path mount).
- Local-only routes reject non-loopback peers; the Tailscale handshake is open but
  returns no secrets.
- M0 keeps the device identity and tokens in `$DSH_HOME/device-bridge/state.json`
  (0600). M1 moves them to the Harness credential service.

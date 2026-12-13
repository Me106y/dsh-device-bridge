# Device bridge

Attach this DSH to another device that runs DSH with this plugin installed, and work in that device's sessions from here. The session really runs on the other device: its model, tools, skills and workspace stay there. This device shows the conversation in the native chat surface and forwards your input.

A personal WeChat gateway is built into this bundle: bind WeChat from the Devices page, then choose a workspace (remote ones are labelled with the device name) and session in chat.

## What it does

- **Devices page** in the left sidebar: devices on the same Tailscale account appear automatically, with an online dot, account, plugin version and last-seen time. Attach with one click; no pairing code is needed between devices on the same account.
- **Remote sessions**: choose a workspace and one of its recent sessions, or create a new session in that workspace. The mirrored session opens in the native chat surface with its history, streaming answers, tool cards and stop button. Input and stop are forwarded to the other device.
- **Approvals**: an approval raised on the other device appears in the native approval UI here. The answer is sent back; an unanswered request is treated as cancelled after 180 seconds (fail-closed).
- **Reconnect**: a dropped mirror retries with exponential backoff and catches up from the peer's history. Offline devices reject input.
- **File previews**: files referenced by the mirrored events and located inside the workspace are prefetched into a local placeholder directory, so images, PDFs and Office files can be opened by the native preview. Remote files are read-only.
- **Tailscale helpers**: the status row reports installed/ready state, can install Tailscale on macOS (official package, sha256 and Apple signature checks, then the system administrator prompt; never silent elevation), and shows the exact command on other platforms. The plugin reconciles `tailscale serve --set-path /dsh-device-bridge` on startup.
- **WeChat (built in, optional)**: scan from the Devices page, then pick a workspace (remote ones are labelled with the device name) and a recent session in WeChat and send text messages. `/switch`, `/status`, `/history`, `/rename`, `/stop`, `/approve`, `/deny`, `/answer` and `/help` are available.

## Requirements

- Both devices are on the same Tailscale account (same tailnet), with MagicDNS and HTTPS certificates enabled.
- Both devices run DSH `>= 0.2.2-rc.1 < 0.4.0` with this plugin. Protocol versions must match; a mismatch is filtered out during discovery. Verified against `0.2.2-rc.5` and `0.3.0-rc.1`.
- Node.js `>= 22.19.0` (the Linux host was verified on Node 24.9+).
- The verified combination is macOS (controlling) ↔ Linux (controlled). Windows is untested.
- The controlled device can be a headless `dsh --profile web` host.

## Install and use

1. Install this bundle into the profile on **both** devices, then restart DSH. On Linux, `scripts/install-agent.sh /abs/path/to/packages/plugin web 3081` also creates a systemd user service.
2. Install and sign in to Tailscale on both devices. The plugin exposes only `/dsh-device-bridge/*` through `tailscale serve`.
3. Open **Devices** on the controlling device, wait for the peer, press **Attach**, choose a workspace and session, then open it.
4. To use WeChat, press **Scan to connect** in the Devices page and scan with your phone. The WeChat host is part of this bundle; do not enable a separate `dsh-wechat-channel` bundle at the same time, since both use the same local host lock.

The full step-by-step guide, command-line examples and troubleshooting live in the repository README and `docs/`.

## Security and limitations

- Same-owner devices only. There is no sharing tier, read-only mode or multi-user authorization.
- Only `/dsh-device-bridge/*` is exposed; all remote routes except the handshake and a pairing request require a paired device's bearer token. State is stored in `$DSH_HOME/device-bridge/state.json` (0600).
- A WeChat binding has full execution access to the controlling device; there is no workspace allowlist.
- No remote file write-back, remote terminal, peer file tree or session migration.
- No offline queue: input is rejected while disconnected.
- The WeChat gateway currently forwards text to remote sessions; images, files, cross-device approvals and attachments back to WeChat are not fully wired yet.
- End-to-end approval UI still needs fuller real-world verification.

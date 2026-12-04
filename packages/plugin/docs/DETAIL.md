# Device bridge

Attach this DSH to another device that runs DSH with this plugin installed, and work in that device's sessions from here.

The session really runs on the other device: its model, its tools, its skills and its workspace. This device shows the conversation in the native chat surface and forwards your input.

## Status

M0 (self-use proof of concept). The M0 install ships:

- a **Devices** page in the left sidebar with device cards (name, online state, account, version);
- device discovery over the local Tailscale network;
- pairing with the other device (one confirmation there);
- removing a device from this one.

Remote conversation mirroring, workspace/session pickers, approvals routed to this device, and file previews from the other device are M1 work. The **Start conversation** button is disabled until then.

## Requirements

- Both devices log in to the same DeepSeek account and the same Tailscale tailnet.
- Both devices run DSH 0.2.2-rc.1 or newer with this plugin installed.
- Tailscale must be installed and running. On macOS the plugin can install it for you: it downloads the official package, verifies the published checksum and Tailscale's signature, then asks macOS for administrator approval (a password dialog is unavoidable). It never elevates silently. On Linux it prints the install command.

## Limitations

- Same-owner devices only. There is no sharing tier, no read-only mode, and no multi-user authorization.
- The plugin exposes only `/dsh-device-bridge/*` through `tailscale serve`; other DSH paths stay unreachable from the tailnet.
- A strict version handshake rejects mismatched plugin or protocol versions.
- Offline devices reject input. There is no offline queue.

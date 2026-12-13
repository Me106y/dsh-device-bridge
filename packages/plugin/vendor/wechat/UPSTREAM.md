# Vendored WeChat host

- Project: https://github.com/Me106y/dsh-wechat-channel
- Snapshot commit: `7b7666d`
- Upstream version: 0.2.0
- License: MIT (see `LICENSE`)

`index.js` and `worker.js` are the upstream built host half. They are loaded
from `packages/plugin/index.js` so the device-bridge bundle can provide the
WeChat gateway without a separate `dsh-wechat-channel` bundle.

The upstream browser page (`lib/client.js`, `lib/client-page.js`) is intentionally
not copied: the Devices page owns the QR/status row and the WeChat conversation
happens in WeChat.

Runtime dependencies (`qrcode`, `json-bigint`) are declared in the bundle
`package.json`; they are not vendored here.

## Local compatibility patches (DSH 0.3.0-rc.1)

The snapshot targets DSH 0.2.x. These minimal patches keep the host running on
0.3.0-rc.1:

- Drop the `connection.requestRejection()` preflight. DSH 0.3 removed it; the
  route is registered on `webServer` with the default `auth: 'required'`, so
  admission happens before this handler.
- Build `/history` from `sessionQuery.readSession()` because
  `sessionController.inspect()` was removed. The old path remains as a fallback.

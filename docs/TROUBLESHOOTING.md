# Troubleshooting

Verified failures from the first two-device bring-up.

## The Devices page says "Tailscale is stopped"

The Tailscale backend is not running, so `tailscale serve` cannot configure the
tailnet route. Start the Tailscale app; on macOS the Devices page now offers a
**Start Tailscale** button for this case. The plugin deliberately does not
silently start a stopped backend on Linux.

## The WeChat row is missing

The WeChat host is built into `dsh-device-bridge` since this version. Restart DSH
after updating the bundle, and do not enable a separate `dsh-wechat-channel`
bundle at the same time: both use `$DSH_HOME/plugins/wechat-channel/host.lock`.
The old standalone bundle is also rejected by DSH 0.3 because its peer range
stops below `0.3.0`; the embedded host carries the small 0.3 compatibility
patches instead.

## `tailscale-not-installed` although Tailscale is installed

The Tailscale CLI falls back to launching the GUI when `TERM` is absent, and a
macOS app process has no `TERM`. The plugin sets `TERM=dumb` before spawning it.
If you see the GUI error ("Another instance is already running"), the fix is that
environment variable, not the install.

## Tailnet path returns an unrelated web page

`tailscale serve --set-path` strips the mount prefix and forwards everything under
that path. If another app already serves `/`, check `tailscale serve status`; the
plugin's reachability probe validates the handshake JSON instead of trusting 200.

## Paired device lost its token

Discovery used to overwrite the stored device record with the bare DNS name,
dropping the token. The merge now preserves paired fields; re-pair if the token is
already gone ("Generate pairing code" on the peer, "Attach" here).

## `serve` target goes stale after a restart

The bridge port is fixed at 41309 and reconciled on startup. If the port is taken,
the bridge falls back to an ephemeral port and the next startup rewrites the serve
target. Check the Tailscale card for the current command.

## `dsh plugin` says pnpm is missing

`dsh plugin` forwards to pnpm. Install it with `npm i -g pnpm@11`.

## Profile refuses to start: incompatible plugin

The profile may contain unrelated bundles that require an older DSH
(`dsh-peak-indicator` on the test host). DSH skips it with a warning; remove it or
grant the exact-version exemption if you need it.

## GitHub push hangs at SSH handshake

`KEX_ECDH_REPLY` stalls are network interference on port 22. Push over HTTPS with
a token that has `Contents: write` for the repository, or retry later.

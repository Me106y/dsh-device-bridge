/**
 * Browser half of dsh-device-bridge.
 *
 * Layout: one full-width Tailscale status row, then a device grid. Everything
 * else (pairing codes, manual addresses, per-device meta pages) is intentionally
 * absent: discovery and same-account attach are enough for the supported mode.
 *
 * This file cannot import other files: the Client module table only exposes
 * platform modules through `require`. Keep the few shared constants in sync with
 * `src/protocol.js` (scripts/check.mjs guards the copies).
 */
window.__ModuleLoader__.load({
  id: 'dsh-device-bridge',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const PANEL_ID = 'dsh-device-bridge'
    const API = '/dsh-device-bridge/v1'
    const WECHAT_API = '/dsh-wechat-channel/api'
    const POLL_MS = 5000
    let pluginCtx = null

    const zh = (navigator.language || '').toLowerCase().startsWith('zh')
    const t = (cn, en) => (zh ? cn : en)

    const styles = `
      .ddb-page { --ddb-ink:#0b0b0b; --ddb-mute:#6f6f6f; --ddb-faint:#a3a3a3; --ddb-line:#e8e8e8; --ddb-soft:#f6f6f6;
        box-sizing:border-box; height:100%; overflow:auto; padding:28px 36px 56px; background:#fff; color:var(--ddb-ink); }
      .ddb-page * { box-sizing:border-box; }
      .ddb-header { display:flex; align-items:flex-end; justify-content:space-between; gap:20px; padding-bottom:16px; border-bottom:1px solid var(--ddb-line); }
      .ddb-title { margin:0; font-size:22px; line-height:1.2; font-weight:650; letter-spacing:-.02em; }
      .ddb-sub { margin:6px 0 0; font-size:13px; line-height:1.5; color:var(--ddb-mute); }
      .ddb-ta { display:flex; align-items:center; gap:18px; margin-top:20px; padding:18px 20px; border:1px solid var(--ddb-line);
        border-radius:16px; box-shadow:0 1px 2px rgba(0,0,0,.03), 0 10px 30px -14px rgba(0,0,0,.16); background:#fff; }
      .ddb-ta-main { display:flex; flex-direction:column; gap:6px; min-width:0; }
      .ddb-ta-title { display:flex; align-items:center; gap:9px; font-size:15px; font-weight:600; }
      .ddb-ta-meta { display:flex; flex-wrap:wrap; gap:4px 16px; font-size:12px; color:var(--ddb-mute); }
      .ddb-ta-actions { margin-left:auto; display:flex; align-items:center; gap:8px; flex:none; }
      .ddb-section { margin-top:26px; display:flex; flex-direction:column; gap:12px; }
      .ddb-section-head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
      .ddb-h2 { margin:0; font-size:11px; font-weight:600; letter-spacing:.1em; text-transform:uppercase; color:var(--ddb-faint); }
      .ddb-count { font-size:12px; color:var(--ddb-faint); }
      .ddb-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:14px; }
      .ddb-card { background:#fff; border:1px solid var(--ddb-line); border-radius:16px; box-shadow:0 1px 2px rgba(0,0,0,.03), 0 10px 30px -14px rgba(0,0,0,.14); padding:18px; }
      .ddb-device { display:flex; flex-direction:column; gap:14px; min-height:180px; }
      .ddb-device-top { display:flex; align-items:center; gap:9px; min-width:0; }
      .ddb-device-name { font-size:15px; font-weight:600; letter-spacing:-.01em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .ddb-device-meta { display:flex; flex-wrap:wrap; gap:5px 14px; font-size:12px; color:var(--ddb-mute); }
      .ddb-device-actions { margin-top:auto; display:flex; flex-direction:column; gap:10px; }
      .ddb-dot { width:8px; height:8px; border-radius:50%; flex:none; background:#1f9d55; box-shadow:0 0 0 3px rgba(31,157,85,.16); }
      .ddb-dot.off { background:#d64545; box-shadow:0 0 0 3px rgba(214,69,69,.16); }
      .ddb-pill { font-size:11px; line-height:1; padding:5px 8px; border-radius:999px; background:var(--ddb-soft); color:#3d3d3d; white-space:nowrap; }
      .ddb-btn { display:inline-flex; align-items:center; justify-content:center; height:34px; padding:0 14px; border-radius:9px;
        border:1px solid var(--ddb-line); background:#fff; color:var(--ddb-ink); font:inherit; font-size:13px; font-weight:520;
        cursor:pointer; white-space:nowrap; transition:background .12s ease, border-color .12s ease; }
      .ddb-btn:hover:not(:disabled) { background:var(--ddb-soft); }
      .ddb-btn.primary { background:#0b0b0b; border-color:#0b0b0b; color:#fff; }
      .ddb-btn.primary:hover:not(:disabled) { background:#262626; border-color:#262626; }
      .ddb-btn.quiet { border-color:transparent; color:var(--ddb-mute); padding:0 8px; }
      .ddb-btn.quiet:hover:not(:disabled) { color:var(--ddb-ink); background:var(--ddb-soft); }
      .ddb-btn:disabled { opacity:.38; cursor:default; }
      .ddb-select { height:36px; padding:0 11px; border:1px solid var(--ddb-line); border-radius:9px; background:#fff;
        color:var(--ddb-ink); font:inherit; font-size:13px; width:100%; min-width:0; outline:none; cursor:pointer; }
      .ddb-select:focus { border-color:#0b0b0b; box-shadow:0 0 0 3px rgba(11,11,11,.08); }
      .ddb-empty { border:1px dashed var(--ddb-line); border-radius:16px; padding:28px 20px; text-align:center; color:var(--ddb-mute); font-size:13px; line-height:1.6; }
      .ddb-empty strong { display:block; color:var(--ddb-ink); font-size:14px; margin-bottom:4px; }
      .ddb-alert { margin-top:16px; border:1px solid var(--ddb-line); border-radius:12px; padding:10px 12px; font-size:12px; color:#3d3d3d; background:var(--ddb-soft); }
      .ddb-hint { font-size:12px; color:var(--ddb-mute); line-height:1.5; }
      .ddb-code { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; line-height:1.5; color:#3d3d3d;
        background:var(--ddb-soft); border-radius:10px; padding:10px 12px; white-space:pre-wrap; word-break:break-all; }
      .ddb-qr-overlay { position:fixed; inset:0; background:rgba(0,0,0,.42); display:flex; align-items:center; justify-content:center; z-index:60; }
      .ddb-qr-dialog { background:#fff; border-radius:18px; padding:22px 24px 20px; width:300px; box-shadow:0 24px 60px rgba(0,0,0,.28); text-align:center; }
      .ddb-qr-title { font-size:15px; font-weight:600; margin:0 0 4px; }
      .ddb-qr-hint { font-size:12px; color:var(--ddb-mute); margin:0 0 14px; line-height:1.5; }
      .ddb-qr-img { width:224px; height:224px; border-radius:10px; border:1px solid var(--ddb-line); display:block; margin:0 auto; object-fit:contain; }
      @media (max-width:720px) {
        .ddb-page { padding:20px 18px 40px; }
        .ddb-ta { flex-wrap:wrap; }
        .ddb-ta-actions { margin-left:0; width:100%; }
      }
    `

    function Icon() {
      return h('svg', {
        viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('rect', { x: 2.5, y: 4, width: 8, height: 12, rx: 1.6 }),
        h('rect', { x: 13.5, y: 8, width: 8, height: 12, rx: 1.6 }),
        h('path', { d: 'M10.5 10h3' }),
      )
    }

    function Dot({ online }) {
      return h('span', { className: online ? 'ddb-dot' : 'ddb-dot off' })
    }

    function Pill({ children }) {
      return h('span', { className: 'ddb-pill' }, children)
    }

    function SessionPicker({ device, onOpen }) {
      const [state, setState] = React.useState({ workspaces: [], cwd: '', sessions: [], loading: true, error: null })
      const [session, setSession] = React.useState('__new__')

      React.useEffect(() => {
        let alive = true
        ;(async () => {
          try {
            const response = await fetch(`${API}/remote/devices/${encodeURIComponent(device.id)}/workspaces`)
            const body = await response.json()
            if (!response.ok) throw new Error(body?.error?.message || `HTTP ${response.status}`)
            const workspaces = body.workspaces ?? []
            if (!alive) return
            setState({ workspaces, cwd: workspaces[0]?.cwd ?? '', sessions: [], loading: Boolean(workspaces[0]), error: null })
          } catch (error) {
            if (alive) setState({ workspaces: [], cwd: '', sessions: [], loading: false, error: String(error?.message ?? error) })
          }
        })()
        return () => { alive = false }
      }, [device.id])

      React.useEffect(() => {
        if (!state.cwd) return undefined
        let alive = true
        setState((prev) => ({ ...prev, loading: true }))
        ;(async () => {
          try {
            const response = await fetch(`${API}/remote/devices/${encodeURIComponent(device.id)}/sessions?cwd=${encodeURIComponent(state.cwd)}`)
            const body = await response.json()
            if (!response.ok) throw new Error(body?.error?.message || `HTTP ${response.status}`)
            if (alive) setState((prev) => ({ ...prev, sessions: body.sessions ?? [], loading: false, error: null }))
          } catch (error) {
            if (alive) setState((prev) => ({ ...prev, sessions: [], loading: false, error: String(error?.message ?? error) }))
          }
        })()
        return () => { alive = false }
      }, [device.id, state.cwd])

      if (state.error) return h('div', { className: 'ddb-hint' }, t('无法读取：', 'Unavailable: ') + state.error)
      if (state.workspaces.length === 0) return h('div', { className: 'ddb-hint' }, t('对方没有可用的工作区', 'No workspaces on the peer'))

      const titleOf = (session) => session.title || t('未命名会话', 'Untitled session')
      return h('div', { className: 'ddb-device-actions' },
        h('select', {
          className: 'ddb-select',
          value: state.cwd,
          onChange: (event) => { setSession('__new__'); setState((prev) => ({ ...prev, cwd: event.target.value })) },
        },
          state.workspaces.map((workspace) => h('option', { key: workspace.cwd, value: workspace.cwd }, workspace.name)),
        ),
        h('select', {
          className: 'ddb-select',
          value: session,
          onChange: (event) => setSession(event.target.value),
        },
          h('option', { value: '__new__' }, t('＋ 新会话', '+ New session') + ' · ' + ((state.workspaces.find((w) => w.cwd === state.cwd)?.name) ?? '')),
          state.sessions.map((item) => h('option', { key: item.id, value: item.id },
            `${titleOf(item)} · ${item.id.slice(0, 8)}${item.active ? ' •' : ''}`)),
        ),
        h('button', {
          className: 'ddb-btn primary',
          disabled: state.loading || !state.cwd,
          onClick: () => onOpen(device, session === '__new__'
            ? { cwd: state.cwd, create: true }
            : { sessionId: session }),
        }, session === '__new__' ? t('新建并打开', 'Create & open') : t('在本地打开', 'Open here')),
      )
    }

    function WechatRow({ status, onStart, onStop }) {
      if (!status) return null
      const connected = Boolean(status.ownerId)
      const state = connected ? t('已连接', 'Connected')
        : status.pairing?.qrDataUrl ? t('等待扫码', 'Waiting for scan')
          : t('未连接', 'Not connected')
      return h('div', { className: 'ddb-ta' },
        h('div', { className: 'ddb-ta-main' },
          h('div', { className: 'ddb-ta-title' },
            h(Dot, { online: connected }),
            t('微信', 'WeChat'),
            h(Pill, null, state),
            status.ownerId ? h('span', { className: 'ddb-count' }, status.ownerId) : null,
          ),
          h('div', { className: 'ddb-ta-meta' },
            status.error ? h('span', { className: 'ddb-count' }, status.error) : null,
            h('span', { className: 'ddb-count' }, t('手机微信绑定本机，在微信里选择工作区与会话', 'Bind your WeChat to this device; choose workspaces and sessions in chat')),
          ),
        ),
        h('div', { className: 'ddb-ta-actions' },
          !connected ? h('button', { className: 'ddb-btn primary', onClick: onStart }, t('扫码连接', 'Scan to connect')) : null,
          connected ? h('button', { className: 'ddb-btn', onClick: onStop }, t('断开', 'Disconnect')) : null,
        ),
      )
    }

    function DeviceCard({ device, onOpen, onAttach, onRemove }) {
      const online = device.online === true
      const paired = device.paired === true
      return h('div', { className: 'ddb-card ddb-device' },
        h('div', { className: 'ddb-device-top' },
          h(Dot, { online }),
          h('span', { className: 'ddb-device-name' }, device.name || device.id),
          device.current ? h(Pill, null, t('本机', 'This device')) : null,
          paired && !device.current ? h(Pill, null, t('已接入', 'Attached')) : null,
        ),
        h('div', { className: 'ddb-device-meta' },
          h('span', null, device.account || t('未知账号', 'Unknown account')),
          h('span', null, device.pluginVersion ? `v${device.pluginVersion}` : ''),
          h('span', null, online
            ? t('在线', 'Online')
            : device.lastSeen ? t('最后在线 ', 'Last seen ') + new Date(device.lastSeen).toLocaleString() : t('离线', 'Offline')),
        ),
        device.current
          ? h('div', { className: 'ddb-hint' }, t('这是你正在使用的设备', 'You are using this device'))
          : online && paired
            ? h(SessionPicker, { device, onOpen })
            : online
              ? h('div', { className: 'ddb-device-actions' },
                  h('button', { className: 'ddb-btn primary', onClick: () => onAttach(device) }, t('接入', 'Attach')),
                )
              : h('div', { className: 'ddb-hint' }, t('设备离线，无法读取会话', 'Offline; sessions are unavailable')),
        !device.current && paired
          ? h('button', { className: 'ddb-btn quiet', onClick: () => onRemove(device) }, t('移除设备', 'Remove device'))
          : null,
      )
    }

    function TailscaleRow({ status, install, onInstall, onServe, onStart }) {
      const ready = Boolean(status.installed && status.running && status.reachable)
      const stopped = status.stopped === true || (status.startable === true && status.running === false)
      const label = !status.installed ? t('未安装', 'Not installed')
        : stopped ? t('未启动', 'Not running')
          : ready ? t('已就绪', 'Ready')
            : t('尚未暴露', 'Not exposed')
      return h('div', { className: 'ddb-ta' },
        h('div', { className: 'ddb-ta-main' },
          h('div', { className: 'ddb-ta-title' },
            h(Dot, { online: ready }),
            'Tailscale',
            h(Pill, null, label),
            status.self?.login ? h('span', { className: 'ddb-count' }, status.self.login) : null,
          ),
          h('div', { className: 'ddb-ta-meta' },
            status.origin ? h('span', { className: 'ddb-count' }, status.origin) : null,
            status.installed ? h('span', { className: 'ddb-count' }, t('同网设备 ', 'Peers ') + String(status.peers ?? 0)) : null,
            install ? h('span', { className: 'ddb-count' }, t('安装：', 'Install: ') + install.step) : null,
          ),
        ),
        !status.installed && status.installable
          ? h('div', { className: 'ddb-ta-actions' },
              h('button', { className: 'ddb-btn primary', disabled: install?.status === 'running', onClick: onInstall },
                t('安装 Tailscale', 'Install Tailscale')),
            )
          : stopped && status.startable
            ? h('div', { className: 'ddb-ta-actions' },
                h('button', { className: 'ddb-btn primary', onClick: onStart }, t('启动 Tailscale', 'Start Tailscale')),
              )
            : status.installed && !status.reachable
            ? h('div', { className: 'ddb-ta-actions' },
                h('button', { className: 'ddb-btn primary', onClick: onServe }, t('启用服务', 'Enable serve')),
              )
            : null,
      )
    }

    function Page() {
      const [state, setState] = React.useState({ devices: [], tailscale: null, wechat: null, discovery: null, error: null })
      const [qr, setQr] = React.useState(null)
      const [note, setNote] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [install, setInstall] = React.useState(null)

      const load = React.useCallback(async () => {
        try {
          const [devicesResponse, tailscaleResponse, wechatResponse] = await Promise.all([
            fetch(`${API}/devices`, { headers: { accept: 'application/json' } }),
            fetch(`${API}/tailscale`, { headers: { accept: 'application/json' } }),
            fetch(`${WECHAT_API}/status`, { headers: { accept: 'application/json' } }).catch(() => null),
          ])
          if (!devicesResponse.ok) throw new Error(`HTTP ${devicesResponse.status}`)
          const devicesBody = await devicesResponse.json()
          const tailscaleBody = tailscaleResponse.ok ? await tailscaleResponse.json() : null
          const wechatBody = wechatResponse && wechatResponse.ok ? await wechatResponse.json() : null
          if (wechatBody?.ownerId) setQr(null)
          setState({
            devices: Array.isArray(devicesBody.devices) ? devicesBody.devices : [],
            discovery: devicesBody.discovery ?? null,
            tailscale: tailscaleBody,
            wechat: wechatBody,
            error: null,
          })
        } catch (error) {
          setState((prev) => ({ ...prev, error: String(error?.message ?? error) }))
        }
      }, [])

      React.useEffect(() => {
        let alive = true
        const tick = () => { if (alive) void load() }
        tick()
        const timer = setInterval(tick, POLL_MS)
        return () => { alive = false; clearInterval(timer) }
      }, [load])

      const startWechat = React.useCallback(async () => {
        try {
          const response = await fetch(`${WECHAT_API}/pairing/start`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-dsh-wechat-channel': '1' },
            body: '{}',
          })
          const body = await response.json().catch(() => ({}))
          if (!response.ok) {
            const detail = typeof body?.error === 'string'
              ? body.error
              : body?.error?.code
                ? `${body.error.code}: ${body.error.message ?? ''}`
                : `HTTP ${response.status}`
            throw new Error(detail)
          }
          setQr(body.pairing?.qrDataUrl ?? null)
          await load()
        } catch (error) {
          setNote(t('微信连接失败：', 'WeChat connect failed: ') + String(error?.message ?? error))
        }
      }, [load])

      const stopWechat = React.useCallback(async () => {
        try {
          await fetch(`${WECHAT_API}/connection/stop`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-dsh-wechat-channel': '1' },
            body: '{}',
          })
          await load()
        } catch (error) {
          setNote(t('断开失败：', 'Disconnect failed: ') + String(error?.message ?? error))
        }
      }, [load])

      const attachDevice = React.useCallback(async (device) => {
        setBusy(true)
        setNote(null)
        try {
          const response = await fetch(`${API}/devices/${encodeURIComponent(device.id)}/attach`, { method: 'POST' })
          const body = await response.json()
          if (!response.ok) throw new Error(body?.error?.message || `HTTP ${response.status}`)
          setNote(t('已接入 ', 'Attached ') + (device.name || device.id))
          await load()
        } catch (error) {
          setNote(t('接入失败：', 'Attach failed: ') + String(error?.message ?? error))
        } finally { setBusy(false) }
      }, [load])

      const openRemote = React.useCallback(async (device, target) => {
        setNote(t('正在镜像远程会话…', 'Mirroring the remote session…'))
        try {
          const response = await fetch(`${API}/remote/devices/${encodeURIComponent(device.id)}/mirror`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(target),
          })
          const body = await response.json()
          if (!response.ok) throw new Error(body?.error?.message || `HTTP ${response.status}`)
          if (pluginCtx) {
            pluginCtx.layout.selectPanel(null)
            if (body.workspaceId && pluginCtx.uiWorkspace?.connectWorkspace) {
              pluginCtx.uiWorkspace.connectWorkspace(body.workspaceId)
            }
            pluginCtx.uiWorkspace.openSession(body.sessionId)
          }
          setNote(null)
        } catch (error) {
          setNote(t('镜像失败：', 'Mirror failed: ') + String(error?.message ?? error))
        }
      }, [])

      const remove = React.useCallback(async (device) => {
        try {
          await fetch(`${API}/devices/${encodeURIComponent(device.id)}/revoke`, { method: 'POST' })
        } finally {
          await load()
        }
      }, [load])

      const installTailscale = React.useCallback(async () => {
        setNote(null)
        try {
          const response = await fetch(`${API}/tailscale/install`, { method: 'POST' })
          const body = await response.json()
          if (!response.ok) throw new Error(body?.error?.message || `HTTP ${response.status}`)
          setInstall({ id: body.jobId, status: 'running', step: 'queued', log: [] })
        } catch (error) {
          setNote(t('安装失败：', 'Install failed: ') + String(error?.message ?? error))
        }
      }, [])

      React.useEffect(() => {
        if (!install || install.status !== 'running') return undefined
        let alive = true
        const timer = setInterval(async () => {
          try {
            const response = await fetch(`${API}/tailscale/install/${encodeURIComponent(install.id)}`)
            if (!response.ok) return
            const job = await response.json()
            if (!alive) return
            setInstall(job)
            if (job.status !== 'running') void load()
          } catch { /* keep polling */ }
        }, 1000)
        return () => { alive = false; clearInterval(timer) }
      }, [install, load])

      const configureServe = React.useCallback(async () => {
        setNote(null)
        try {
          const response = await fetch(`${API}/tailscale/serve`, { method: 'POST' })
          const body = await response.json()
          setNote(body.ok ? t('服务已启用，正在重新检测…', 'Serve enabled; re-checking…')
            : t('启用失败：', 'Serve failed: ') + (body.stderr || body.code || ''))
          setTimeout(() => void load(), 1500)
        } catch (error) {
          setNote(t('启用失败：', 'Serve failed: ') + String(error?.message ?? error))
        }
      }, [load])

      const startTailscale = React.useCallback(async () => {
        setNote(null)
        try {
          const response = await fetch(`${API}/tailscale/start`, { method: 'POST' })
          const body = await response.json()
          if (!response.ok || body.ok === false) {
            throw new Error(body?.stderr || body?.error?.message || `HTTP ${response.status}`)
          }
          setNote(t('正在启动 Tailscale，稍后自动刷新…', 'Starting Tailscale; refreshing shortly…'))
          setTimeout(() => void load(), 2500)
        } catch (error) {
          setNote(t('启动失败：', 'Start failed: ') + String(error?.message ?? error))
        }
      }, [load])

      const devices = state.devices
      return h('div', { className: 'ddb-page' },
        h('div', { className: 'ddb-header' },
          h('div', null,
            h('h1', { className: 'ddb-title' }, t('设备', 'Devices')),
            h('p', { className: 'ddb-sub' }, t(
              '接入另一台设备上正在运行的 DSH。会话在对方执行，界面在这里。',
              'Attach to a DSH running on another device. The session runs there; the surface is here.',
            )),
          ),
          h('button', { className: 'ddb-btn quiet', onClick: () => void load() }, t('刷新', 'Refresh')),
        ),

        state.tailscale
          ? h(TailscaleRow, {
              status: state.tailscale,
              install,
              onInstall: () => void installTailscale(),
              onServe: () => void configureServe(),
              onStart: () => void startTailscale(),
            })
          : null,

        state.wechat ? h(WechatRow, {
          status: state.wechat,
          onStart: () => void startWechat(),
          onStop: () => void stopWechat(),
        }) : null,

        state.error ? h('div', { className: 'ddb-alert' }, t('读取失败：', 'Failed to load: ') + state.error) : null,
        note ? h('div', { className: 'ddb-alert' }, note) : null,

        qr ? h('div', { className: 'ddb-qr-overlay', onClick: () => setQr(null) },
          h('div', { className: 'ddb-qr-dialog', onClick: (event) => event.stopPropagation() },
            h('h3', { className: 'ddb-qr-title' }, t('用手机微信扫一扫', 'Scan with WeChat')),
            h('p', { className: 'ddb-qr-hint' }, t('扫码并在手机上确认，本页会自动关闭。', 'Scan and confirm on your phone; this closes automatically.')),
            h('img', { className: 'ddb-qr-img', src: qr, alt: 'WeChat QR' }),
            h('button', { className: 'ddb-btn quiet', style: { marginTop: 14 }, onClick: () => setQr(null) }, t('关闭', 'Close')),
          ),
        ) : null,

        h('div', { className: 'ddb-section' },
          h('div', { className: 'ddb-section-head' },
            h('h2', { className: 'ddb-h2' }, t('设备', 'Devices')),
            h('span', { className: 'ddb-count' }, String(devices.length)),
          ),
          devices.length === 0
            ? h('div', { className: 'ddb-empty' },
                h('strong', null, t('没有发现设备', 'No devices found')),
                t('同一 Tailscale 网络、同一 DeepSeek 账号的设备会自动出现。', 'Devices on the same tailnet and DeepSeek account appear automatically.'),
              )
            : h('div', { className: 'ddb-grid' },
                devices.map((device) => h(DeviceCard, {
                  key: device.id,
                  device,
                  busy,
                  onOpen: openRemote,
                  onAttach: attachDevice,
                  onRemove: remove,
                })),
              ),
        ),
      )
    }

    return {
      inject: ['slots', 'layout', 'sessions', 'uiWorkspace'],
      apply(ctx) {
        pluginCtx = ctx
        ctx.effect(() => {
          const style = document.createElement('style')
          style.textContent = styles
          document.head.append(style)
          return () => style.remove()
        }, 'dsh-device-bridge: styles')

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 21,
          label: () => t('设备', 'Devices'),
        }, Icon))

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main', key: PANEL_ID,
        }, Page))
      },
    }
  },
})

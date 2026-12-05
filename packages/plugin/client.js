/**
 * Browser half of dsh-device-bridge.
 *
 * The Devices page has two columns: the controllable devices on the left and
 * this device's identity / tailnet state / live links on the right. The visual
 * language is monochrome (Tailscale-like): white surfaces, near-black text,
 * rounded cards with a soft shadow.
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
    const POLL_MS = 5000
    let pluginCtx = null

    const zh = (navigator.language || '').toLowerCase().startsWith('zh')
    const t = (cn, en) => (zh ? cn : en)

    const styles = `
      .ddb-page { --ddb-ink:#0b0b0b; --ddb-mute:#6f6f6f; --ddb-faint:#a3a3a3; --ddb-line:#e8e8e8; --ddb-soft:#f6f6f6;
        box-sizing:border-box; height:100%; overflow:auto; padding:28px 36px 56px; background:#fff; color:var(--ddb-ink);
        font-feature-settings:"ss01","cv11"; }
      .ddb-page * { box-sizing:border-box; }
      .ddb-header { display:flex; align-items:flex-end; justify-content:space-between; gap:20px; padding-bottom:16px; border-bottom:1px solid var(--ddb-line); }
      .ddb-title { margin:0; font-size:22px; line-height:1.2; font-weight:650; letter-spacing:-.02em; }
      .ddb-sub { margin:6px 0 0; font-size:13px; line-height:1.5; color:var(--ddb-mute); }
      .ddb-layout { display:grid; grid-template-columns:minmax(0,1fr) 380px; gap:28px; margin-top:24px; align-items:start; }
      .ddb-col { display:flex; flex-direction:column; gap:26px; min-width:0; }
      .ddb-side { position:sticky; top:0; }
      .ddb-section { display:flex; flex-direction:column; gap:12px; }
      .ddb-section-head { display:flex; align-items:center; justify-content:space-between; gap:12px; }
      .ddb-h2 { margin:0; font-size:11px; font-weight:600; letter-spacing:.1em; text-transform:uppercase; color:var(--ddb-faint); }
      .ddb-card { background:#fff; border:1px solid var(--ddb-line); border-radius:16px; box-shadow:0 1px 2px rgba(0,0,0,.03), 0 10px 30px -12px rgba(0,0,0,.14); padding:18px; }
      .ddb-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:14px; }
      .ddb-device { display:flex; flex-direction:column; gap:14px; min-height:186px; }
      .ddb-device-top { display:flex; align-items:center; gap:10px; }
      .ddb-device-name { font-size:15px; font-weight:600; letter-spacing:-.01em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .ddb-device-meta { display:flex; flex-wrap:wrap; gap:6px 14px; font-size:12px; color:var(--ddb-mute); }
      .ddb-device-actions { margin-top:auto; display:flex; flex-direction:column; gap:10px; }
      .ddb-dot { width:7px; height:7px; border-radius:50%; flex:none; background:#0b0b0b; }
      .ddb-dot.off { background:transparent; box-shadow:inset 0 0 0 1.5px var(--ddb-faint); }
      .ddb-pill { font-size:11px; line-height:1; padding:5px 8px; border-radius:999px; background:var(--ddb-soft); color:#3d3d3d; border:1px solid transparent; white-space:nowrap; }
      .ddb-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:34px; padding:0 14px; border-radius:9px; border:1px solid var(--ddb-line); background:#fff; color:var(--ddb-ink); font:inherit; font-size:13px; font-weight:520; cursor:pointer; white-space:nowrap; transition:background .12s ease, border-color .12s ease; }
      .ddb-btn:hover:not(:disabled) { background:var(--ddb-soft); }
      .ddb-btn.primary { background:#0b0b0b; border-color:#0b0b0b; color:#fff; }
      .ddb-btn.primary:hover:not(:disabled) { background:#262626; border-color:#262626; }
      .ddb-btn.quiet { border-color:transparent; color:var(--ddb-mute); padding:0 8px; }
      .ddb-btn.quiet:hover:not(:disabled) { color:var(--ddb-ink); background:var(--ddb-soft); }
      .ddb-btn:disabled { opacity:.38; cursor:default; }
      .ddb-input, .ddb-select { height:36px; padding:0 11px; border:1px solid var(--ddb-line); border-radius:9px; background:#fff; color:var(--ddb-ink); font:inherit; font-size:13px; min-width:0; width:100%; outline:none; }
      .ddb-select { cursor:pointer; }
      .ddb-input:focus, .ddb-select:focus { border-color:#0b0b0b; box-shadow:0 0 0 3px rgba(11,11,11,.08); }
      .ddb-form { display:flex; gap:8px; align-items:center; }
      .ddb-form .ddb-input { flex:1 1 auto; }
      .ddb-form .ddb-code-input { flex:0 0 110px; }
      .ddb-empty { border:1px dashed var(--ddb-line); border-radius:16px; padding:28px 20px; text-align:center; color:var(--ddb-mute); font-size:13px; line-height:1.6; }
      .ddb-empty strong { display:block; color:var(--ddb-ink); font-size:14px; margin-bottom:4px; }
      .ddb-alert { border:1px solid var(--ddb-line); border-radius:12px; padding:10px 12px; font-size:12px; color:#3d3d3d; background:var(--ddb-soft); }
      .ddb-rows { display:flex; flex-direction:column; }
      .ddb-row { display:flex; align-items:center; gap:10px; min-height:40px; padding:8px 0; border-top:1px solid var(--ddb-line); font-size:13px; }
      .ddb-row:first-child { border-top:0; }
      .ddb-row-label { color:var(--ddb-mute); font-size:12px; }
      .ddb-row-value { margin-left:auto; color:var(--ddb-ink); font-size:12px; text-align:right; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .ddb-mono { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:12px; }
      .ddb-code { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:22px; letter-spacing:.28em; font-weight:600; padding:8px 12px 8px 16px; border-radius:10px; background:var(--ddb-soft); }
      .ddb-command { font-family:ui-monospace, SFMono-Regular, Menlo, monospace; font-size:11px; line-height:1.5; color:#3d3d3d; background:var(--ddb-soft); border-radius:10px; padding:10px 12px; overflow:auto; white-space:pre-wrap; word-break:break-all; }
      .ddb-divider { height:1px; background:var(--ddb-line); margin:2px 0; }
      .ddb-link { color:inherit; text-decoration:none; border-bottom:1px solid var(--ddb-line); }
      .ddb-hint { font-size:12px; color:var(--ddb-mute); line-height:1.5; }
      @media (max-width:1120px) { .ddb-layout { grid-template-columns:1fr; } .ddb-side { position:static; } }
      @media (max-width:640px) { .ddb-page { padding:20px 18px 40px; } .ddb-form { flex-wrap:wrap; } .ddb-form .ddb-code-input { flex:1 1 100%; } }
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
      const [state, setState] = React.useState({ loading: true, sessions: [], error: null })
      const [selected, setSelected] = React.useState('')

      const load = React.useCallback(async () => {
        setState({ loading: true, sessions: [], error: null })
        try {
          const response = await fetch(`${API}/remote/devices/${encodeURIComponent(device.id)}/sessions`)
          const body = await response.json()
          if (!response.ok) throw new Error(body?.error?.message || `HTTP ${response.status}`)
          setState({ loading: false, sessions: body.sessions ?? [], error: null })
        } catch (error) {
          setState({ loading: false, sessions: [], error: String(error?.message ?? error) })
        }
      }, [device.id])

      React.useEffect(() => { void load() }, [load])

      if (state.loading) {
        return h('div', { className: 'ddb-hint' }, t('正在读取会话…', 'Loading sessions…'))
      }
      if (state.error) {
        return h('div', { className: 'ddb-hint' }, t('无法读取会话：', 'Unavailable: ') + state.error)
      }
      if (state.sessions.length === 0) {
        return h('div', { className: 'ddb-hint' }, t('对方还没有可镜像的会话', 'No sessions to mirror yet'))
      }
      return h('div', { className: 'ddb-device-actions' },
        h('select', {
          className: 'ddb-select',
          value: selected,
          onChange: (event) => setSelected(event.target.value),
        },
          h('option', { value: '' }, t('选择会话…', 'Select a session…')),
          state.sessions.map((session) => h('option', { key: session.id, value: session.id },
            `${(session.cwd || '').split('/').filter(Boolean).pop() || 'session'} · ${session.id.slice(0, 8)}${session.active ? ' •' : ''}`)),
        ),
        h('button', {
          className: 'ddb-btn primary',
          disabled: !selected,
          onClick: () => onOpen(device, selected),
        }, t('在本地打开', 'Open here')),
      )
    }

    function DeviceCard({ device, onRemove, onOpen }) {
      const online = device.online === true
      return h('div', { className: 'ddb-card ddb-device' },
        h('div', { className: 'ddb-device-top' },
          h(Dot, { online }),
          h('span', { className: 'ddb-device-name' }, device.name || device.id),
          device.paired ? h(Pill, null, t('已配对', 'Paired')) : null,
        ),
        h('div', { className: 'ddb-device-meta' },
          h('span', null, device.account || t('未知账号', 'Unknown account')),
          h('span', null, device.pluginVersion ? `v${device.pluginVersion}` : ''),
          h('span', null, online
            ? t('在线', 'Online')
            : device.lastSeen ? t('最后在线 ', 'Last seen ') + new Date(device.lastSeen).toLocaleString() : t('从未连接', 'Never connected')),
        ),
        online
          ? h(SessionPicker, { device, onOpen })
          : h('div', { className: 'ddb-hint' }, t('设备离线，暂时无法读取会话', 'Offline; sessions are unavailable')),
        h('div', { className: 'ddb-device-actions' },
          h('button', { className: 'ddb-btn quiet', onClick: () => onRemove(device) }, t('移除设备', 'Remove device')),
        ),
      )
    }

    function SelfCard({ self, busy, code, onToggle, onMint }) {
      return h('div', { className: 'ddb-card' },
        h('div', { className: 'ddb-device-top' },
          h(Dot, { online: true }),
          h('span', { className: 'ddb-device-name' }, self.name),
          h(Pill, null, self.attachEnabled ? t('允许接入', 'Attach on') : t('已关闭', 'Off')),
        ),
        h('div', { className: 'ddb-rows' },
          h('div', { className: 'ddb-row' },
            h('span', { className: 'ddb-row-label' }, t('设备 ID', 'Device ID')),
            h('span', { className: 'ddb-row-value ddb-mono' }, self.deviceId.slice(0, 8)),
          ),
          h('div', { className: 'ddb-row' },
            h('span', { className: 'ddb-row-label' }, t('已配对', 'Paired')),
            h('span', { className: 'ddb-row-value' }, String(self.paired.length)),
          ),
          self.origin ? h('div', { className: 'ddb-row' },
            h('span', { className: 'ddb-row-label' }, t('本机地址', 'Origin')),
            h('span', { className: 'ddb-row-value ddb-mono' }, self.origin),
          ) : null,
        ),
        h('div', { className: 'ddb-divider' }),
        h('div', { className: 'ddb-form', style: { marginTop: 12 } },
          h('button', { className: 'ddb-btn', disabled: busy, onClick: onToggle },
            self.attachEnabled ? t('关闭接入', 'Turn off') : t('允许接入', 'Turn on')),
          h('button', { className: 'ddb-btn primary', disabled: busy || !self.attachEnabled, onClick: onMint },
            t('生成配对码', 'Pairing code')),
          code ? h('span', { className: 'ddb-code' }, code.code) : null,
        ),
        code ? h('div', { className: 'ddb-hint', style: { marginTop: 8 } }, t('60 秒内有效，只显示一次', 'Valid for 60s, shown once')) : null,
      )
    }

    function TailscaleCard({ status, onInstall, onServe, install }) {
      const ready = Boolean(status.installed && status.running && status.reachable)
      const state = !status.installed ? t('未安装', 'Not installed')
        : ready ? t('已就绪', 'Ready')
          : t('已安装，尚未暴露', 'Installed, not exposed')
      return h('div', { className: 'ddb-card' },
        h('div', { className: 'ddb-device-top' },
          h(Dot, { online: ready }),
          h('span', { className: 'ddb-device-name' }, 'Tailscale'),
          status.self?.login ? h(Pill, null, status.self.login) : null,
        ),
        h('div', { className: 'ddb-rows' },
          h('div', { className: 'ddb-row' },
            h('span', { className: 'ddb-row-label' }, t('状态', 'Status')),
            h('span', { className: 'ddb-row-value' }, state),
          ),
          status.origin ? h('div', { className: 'ddb-row' },
            h('span', { className: 'ddb-row-label' }, t('地址', 'Origin')),
            h('span', { className: 'ddb-row-value ddb-mono' }, status.origin),
          ) : null,
          status.installed ? h('div', { className: 'ddb-row' },
            h('span', { className: 'ddb-row-label' }, t('同网设备', 'Tailnet peers')),
            h('span', { className: 'ddb-row-value' }, String(status.peers ?? 0)),
          ) : null,
        ),
        !status.installed && status.installable
          ? h('div', { style: { marginTop: 12 } },
              h('button', { className: 'ddb-btn primary', disabled: install?.status === 'running', onClick: onInstall },
                t('安装 Tailscale', 'Install Tailscale')),
              h('div', { className: 'ddb-hint', style: { marginTop: 8 } },
                t('会下载官方安装包并校验签名，随后 macOS 会要求输入一次管理员密码。', 'Downloads and verifies the official package; macOS asks for your admin password once.')),
            )
          : null,
        status.installed && !status.reachable
          ? h('div', { style: { marginTop: 12 } },
              h('div', { className: 'ddb-command' }, status.command),
              h('button', { className: 'ddb-btn primary', style: { marginTop: 8 }, onClick: onServe }, t('运行 serve', 'Run serve')),
              h('div', { className: 'ddb-hint', style: { marginTop: 8 } },
                t('serve 把桥接端点限制在 /dsh-device-bridge，其他路径不可达。', 'serve exposes only /dsh-device-bridge; other paths stay unreachable.')),
            )
          : null,
        install
          ? h('div', { className: 'ddb-hint', style: { marginTop: 10 } },
              t('安装进度：', 'Install: ') + install.step + (install.error ? ` · ${install.error}` : ''))
          : null,
      )
    }

    function LinksCard({ mirrors }) {
      const label = (status) => status === 'connected'
        ? t('已连接', 'Connected')
        : status === 'retrying' ? t('重连中', 'Retrying') : t('降级', 'Degraded')
      return h('div', { className: 'ddb-card' },
        mirrors.length === 0
          ? h('div', { className: 'ddb-hint' }, t('还没有打开的远程会话', 'No remote sessions open'))
          : h('div', { className: 'ddb-rows' },
              mirrors.map((mirror) => h('div', { className: 'ddb-row', key: mirror.localSessionId },
                h(Dot, { online: mirror.status === 'connected' }),
                h('span', { className: 'ddb-mono' }, mirror.remoteSessionId.slice(0, 8)),
                h('span', { className: 'ddb-row-value' }, label(mirror.status)),
              )),
            ),
      )
    }

    function Page() {
      const [state, setState] = React.useState({ loading: true, devices: [], self: null, tailscale: null, mirrors: [], error: null })
      const [code, setCode] = React.useState(null)
      const [address, setAddress] = React.useState('')
      const [pairCode, setPairCode] = React.useState('')
      const [note, setNote] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const [install, setInstall] = React.useState(null)

      const load = React.useCallback(async () => {
        try {
          const [devicesResponse, selfResponse, tailscaleResponse, mirrorsResponse] = await Promise.all([
            fetch(`${API}/devices`, { headers: { accept: 'application/json' } }),
            fetch(`${API}/self`, { headers: { accept: 'application/json' } }),
            fetch(`${API}/tailscale`, { headers: { accept: 'application/json' } }),
            fetch(`${API}/remote/mirrors`, { headers: { accept: 'application/json' } }),
          ])
          if (!devicesResponse.ok) throw new Error(`HTTP ${devicesResponse.status}`)
          const devicesBody = await devicesResponse.json()
          const selfBody = selfResponse.ok ? await selfResponse.json() : null
          const tailscaleBody = tailscaleResponse.ok ? await tailscaleResponse.json() : null
          const mirrorsBody = mirrorsResponse.ok ? await mirrorsResponse.json() : null
          setState({
            loading: false,
            devices: Array.isArray(devicesBody.devices) ? devicesBody.devices : [],
            discovery: devicesBody.discovery ?? null,
            self: selfBody,
            tailscale: tailscaleBody,
            mirrors: Array.isArray(mirrorsBody?.mirrors) ? mirrorsBody.mirrors : [],
            error: null,
          })
        } catch (error) {
          setState((prev) => ({ ...prev, loading: false, error: String(error?.message ?? error) }))
        }
      }, [])

      React.useEffect(() => {
        let alive = true
        const tick = () => { if (alive) void load() }
        tick()
        const timer = setInterval(tick, POLL_MS)
        return () => { alive = false; clearInterval(timer) }
      }, [load])

      const toggleAttach = React.useCallback(async () => {
        if (!state.self) return
        setBusy(true)
        try {
          await fetch(`${API}/attach`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ enabled: !state.self.attachEnabled }),
          })
          await load()
        } finally { setBusy(false) }
      }, [state.self, load])

      const mintCode = React.useCallback(async () => {
        setBusy(true)
        setNote(null)
        try {
          const response = await fetch(`${API}/pair/code`, { method: 'POST' })
          const body = await response.json()
          if (!response.ok) throw new Error(body?.error?.message || `HTTP ${response.status}`)
          setCode({ code: body.code, expiresAt: body.expiresAt })
        } catch (error) {
          setNote(t('生成配对码失败：', 'Could not mint a code: ') + String(error?.message ?? error))
        } finally { setBusy(false) }
      }, [])

      const addDevice = React.useCallback(async () => {
        if (!address.trim() || pairCode.trim().length !== 6) return
        setBusy(true)
        setNote(null)
        try {
          const response = await fetch(`${API}/pair`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ address: address.trim(), code: pairCode.trim() }),
          })
          const body = await response.json()
          if (!response.ok) throw new Error(body?.error?.message || `HTTP ${response.status}`)
          setAddress('')
          setPairCode('')
          setNote(t('已接入 ', 'Attached ') + (body.device?.name || body.device?.id || ''))
          await load()
        } catch (error) {
          setNote(t('接入失败：', 'Attach failed: ') + String(error?.message ?? error))
        } finally { setBusy(false) }
      }, [address, pairCode, load])

      const openRemote = React.useCallback(async (device, remoteSessionId) => {
        setNote(t('正在镜像远程会话…', 'Mirroring the remote session…'))
        try {
          const response = await fetch(`${API}/remote/devices/${encodeURIComponent(device.id)}/mirror`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId: remoteSessionId }),
          })
          const body = await response.json()
          if (!response.ok) throw new Error(body?.error?.message || `HTTP ${response.status}`)
          if (pluginCtx) {
            pluginCtx.layout.selectPanel(null)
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
          setNote(body.ok
            ? t('serve 已配置，正在重新检测…', 'serve configured; re-checking…')
            : t('serve 失败：', 'serve failed: ') + (body.stderr || body.code || ''))
          setTimeout(() => void load(), 1500)
        } catch (error) {
          setNote(t('serve 失败：', 'serve failed: ') + String(error?.message ?? error))
        }
      }, [load])

      const self = state.self
      const others = state.devices.filter((device) => !device.current)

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
        state.error ? h('div', { className: 'ddb-alert', style: { marginTop: 16 } }, t('读取失败：', 'Failed to load: ') + state.error) : null,
        note ? h('div', { className: 'ddb-alert', style: { marginTop: 16 } }, note) : null,

        h('div', { className: 'ddb-layout' },
          h('div', { className: 'ddb-col' },
            h('div', { className: 'ddb-section' },
              h('div', { className: 'ddb-section-head' },
                h('h2', { className: 'ddb-h2' }, t('其他设备', 'Other devices')),
                h('span', { className: 'ddb-hint' }, String(others.length)),
              ),
              others.length === 0
                ? h('div', { className: 'ddb-empty' },
                    h('strong', null, t('还没有接入设备', 'No devices yet')),
                    t('同一 Tailscale 网络、同一 DeepSeek 账号的设备会自动出现。', 'Devices on the same tailnet and DeepSeek account appear automatically.'),
                  )
                : h('div', { className: 'ddb-grid' },
                    others.map((device) => h(DeviceCard, { key: device.id, device, onRemove: remove, onOpen: openRemote })),
                  ),
            ),

            h('div', { className: 'ddb-section' },
              h('div', { className: 'ddb-section-head' }, h('h2', { className: 'ddb-h2' }, t('手动添加', 'Add manually'))),
              h('div', { className: 'ddb-card' },
                h('div', { className: 'ddb-form' },
                  h('input', {
                    className: 'ddb-input', value: address,
                    placeholder: t('对方地址，如 https://peer.tailnet.ts.net', 'Peer origin, e.g. https://peer.tailnet.ts.net'),
                    onChange: (event) => setAddress(event.target.value),
                  }),
                  h('input', {
                    className: 'ddb-input ddb-code-input', value: pairCode,
                    placeholder: t('6 位配对码', '6-digit code'), maxLength: 6,
                    onChange: (event) => setPairCode(event.target.value.replace(/\D/g, '')),
                  }),
                  h('button', {
                    className: 'ddb-btn primary',
                    disabled: busy || !address.trim() || pairCode.length !== 6,
                    onClick: () => void addDevice(),
                  }, t('接入', 'Attach')),
                ),
                state.discovery?.error
                  ? h('div', { className: 'ddb-hint', style: { marginTop: 10 } },
                      t('自动发现不可用：', 'Automatic discovery unavailable: ') + state.discovery.error)
                  : null,
              ),
            ),
          ),

          h('div', { className: 'ddb-col ddb-side' },
            self ? h('div', { className: 'ddb-section' },
              h('div', { className: 'ddb-section-head' }, h('h2', { className: 'ddb-h2' }, t('本机', 'This device'))),
              h(SelfCard, { self, busy, code, onToggle: () => void toggleAttach(), onMint: () => void mintCode() }),
            ) : null,

            state.tailscale ? h('div', { className: 'ddb-section' },
              h('div', { className: 'ddb-section-head' }, h('h2', { className: 'ddb-h2' }, 'Tailscale')),
              h(TailscaleCard, {
                status: state.tailscale,
                install,
                onInstall: () => void installTailscale(),
                onServe: () => void configureServe(),
              }),
            ) : null,

            h('div', { className: 'ddb-section' },
              h('div', { className: 'ddb-section-head' }, h('h2', { className: 'ddb-h2' }, t('远程会话', 'Remote sessions'))),
              h(LinksCard, { mirrors: state.mirrors }),
            ),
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

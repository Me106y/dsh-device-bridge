/**
 * Browser half of dsh-device-bridge.
 *
 * The Devices page has two halves: this device (attach switch, pairing code,
 * paired peers) and other devices (discovered or manually paired cards).
 * The M0 probe button mirrors a local stub session to validate R1/R4.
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
    const BASE = '/dsh-device-bridge'
    const POLL_MS = 5000
    let pluginCtx = null

    const zh = (navigator.language || '').toLowerCase().startsWith('zh')
    const t = (cn, en) => (zh ? cn : en)

    const styles = `
      .ddb-page { display: flex; flex-direction: column; gap: 18px; padding: 24px 28px; height: 100%; overflow: auto; color: var(--dsw-alias-text-primary, inherit); }
      .ddb-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
      .ddb-title { margin: 0; font-size: 20px; font-weight: 600; line-height: 1.3; }
      .ddb-sub { margin: 4px 0 0; font-size: 13px; opacity: .65; }
      .ddb-section { display: flex; flex-direction: column; gap: 12px; }
      .ddb-h2 { margin: 0; font-size: 14px; font-weight: 600; }
      .ddb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
      .ddb-card { border: 1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,.24)); border-radius: 12px; padding: 14px 16px; background: var(--dsw-alias-bg-elevated, transparent); display: flex; flex-direction: column; gap: 10px; }
      .ddb-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .ddb-name { font-size: 15px; font-weight: 600; }
      .ddb-meta { font-size: 12px; opacity: .62; display: flex; gap: 10px; flex-wrap: wrap; }
      .ddb-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
      .ddb-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
      .ddb-btn { font: inherit; font-size: 13px; line-height: 1.2; padding: 6px 12px; border-radius: 8px; cursor: pointer; border: 1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,.28)); background: transparent; color: inherit; }
      .ddb-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-hover, rgba(127,127,127,.08)); }
      .ddb-btn:disabled { opacity: .45; cursor: default; }
      .ddb-btn.primary { background: var(--dsw-alias-accent-primary, #247bbf); border-color: transparent; color: #fff; }
      .ddb-input { font: inherit; font-size: 13px; padding: 7px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,.28)); background: transparent; color: inherit; min-width: 220px; }
      .ddb-form { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
      .ddb-empty { border: 1px dashed var(--dsw-alias-border-secondary, rgba(127,127,127,.3)); border-radius: 12px; padding: 28px 20px; text-align: center; }
      .ddb-empty h3 { margin: 0 0 6px; font-size: 15px; }
      .ddb-empty p { margin: 0; font-size: 13px; opacity: .65; line-height: 1.6; }
      .ddb-alert { border-radius: 10px; padding: 10px 14px; font-size: 13px; background: var(--dsw-alias-bg-warning, rgba(200,140,40,.14)); }
      .ddb-badge { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: var(--dsw-alias-bg-secondary, rgba(127,127,127,.14)); opacity: .85; }
      .ddb-code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 18px; letter-spacing: 3px; padding: 4px 10px; border-radius: 8px; background: var(--dsw-alias-bg-secondary, rgba(127,127,127,.14)); }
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
      return h('span', {
        className: 'ddb-dot',
        style: { background: online ? '#2fa36b' : 'var(--dsw-alias-text-tertiary, #9aa0a6)' },
      })
    }

    function Badge({ children }) {
      return h('span', { className: 'ddb-badge' }, children)
    }

    function SessionPicker({ device, onOpen }) {
      const [state, setState] = React.useState({ loading: false, sessions: null, error: null })
      const [selected, setSelected] = React.useState('')

      const load = React.useCallback(async () => {
        setState({ loading: true, sessions: null, error: null })
        try {
          const response = await fetch(`${API}/remote/devices/${encodeURIComponent(device.id)}/sessions`)
          const body = await response.json()
          if (!response.ok) throw new Error(body?.error?.message || `HTTP ${response.status}`)
          setState({ loading: false, sessions: body.sessions ?? [], error: null })
        } catch (error) {
          setState({ loading: false, sessions: null, error: String(error?.message ?? error) })
        }
      }, [device.id])

      React.useEffect(() => { void load() }, [load])

      if (state.loading) return h('span', { className: 'ddb-meta' }, t('读取会话…', 'Loading sessions…'))
      if (state.error) {
        return h('div', { className: 'ddb-row' },
          h('span', { className: 'ddb-meta' }, t('无法读取：', 'Unavailable: ') + state.error),
          h('button', { className: 'ddb-btn', onClick: () => void load() }, t('重试', 'Retry')),
        )
      }
      if (!state.sessions || state.sessions.length === 0) {
        return h('span', { className: 'ddb-meta' }, t('对方没有可镜像的会话', 'No sessions to mirror'))
      }
      return h('div', { className: 'ddb-form' },
        h('select', {
          className: 'ddb-input',
          value: selected,
          onChange: (event) => setSelected(event.target.value),
        },
          h('option', { value: '' }, t('选择会话…', 'Pick a session…')),
          state.sessions.map((session) => h('option', { key: session.id, value: session.id },
            `${(session.cwd || '').split('/').pop() || 'session'} · ${session.id.slice(0, 8)}${session.active ? ' ●' : ''}`)),
        ),
        h('button', {
          className: 'ddb-btn primary',
          disabled: !selected,
          onClick: () => onOpen(device, selected),
        }, t('打开', 'Open')),
      )
    }

    function Card({ device, onRemove, onOpen }) {
      const online = device.online === true
      return h('div', { className: 'ddb-card' },
        h('div', { className: 'ddb-row' },
          h(Dot, { online }),
          h('span', { className: 'ddb-name' }, device.name || device.id),
          device.current ? h(Badge, null, t('当前设备', 'This device')) : null,
          device.paired ? h(Badge, null, t('已配对', 'Paired')) : null,
        ),
        h('div', { className: 'ddb-meta' },
          h('span', null, device.account || t('未知账号', 'Unknown account')),
          h('span', null, device.pluginVersion ? `v${device.pluginVersion}` : ''),
          h('span', null, online
            ? t('在线', 'Online')
            : device.lastSeen
              ? t('最后在线 ', 'Last seen ') + new Date(device.lastSeen).toLocaleString()
              : t('从未连接', 'Never connected')),
        ),
        h(SessionPicker, { device, onOpen }),
        h('div', { className: 'ddb-actions' },
          h('button', { className: 'ddb-btn', onClick: () => onRemove(device) }, t('删除', 'Remove')),
        ),
      )
    }

    function Empty() {
      return h('div', { className: 'ddb-empty' },
        h('h3', null, t('还没有接入设备', 'No devices yet')),
        h('p', null, t(
          '在同一 Tailscale 网络、登录同一 DeepSeek 账号的设备会自动出现在这里；也可以用「本机」的配对码手动添加。',
          'Devices on the same Tailscale network and DeepSeek account appear here automatically; you can also pair manually with this device’s code.',
        )),
      )
    }

    function Page() {
      const [state, setState] = React.useState({ loading: true, devices: [], self: null, tailscale: null, mirrors: [], discovery: null, error: null })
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
        if (!address.trim() || !pairCode.trim()) return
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
          setNote(t('已接入：', 'Attached: ') + (body.device?.name || body.device?.id || ''))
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
          setNote(t('已打开镜像会话（只读）', 'Mirror opened (read-only)'))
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

      const configureServe = React.useCallback(async () => {
        setNote(null)
        try {
          const response = await fetch(`${API}/tailscale/serve`, { method: 'POST' })
          const body = await response.json()
          setNote(body.ok
            ? t('serve 已配置，几秒后重新检测。', 'serve configured; re-checking shortly.')
            : t('serve 失败（可能需要 sudo）：', 'serve failed (it may need sudo): ') + (body.stderr || body.code || ''))
          setTimeout(() => void load(), 1500)
        } catch (error) {
          setNote(t('serve 失败：', 'serve failed: ') + String(error?.message ?? error))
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
            if (job.status !== 'running') {
              void load()
            }
          } catch { /* keep polling */ }
        }, 1000)
        return () => { alive = false; clearInterval(timer) }
      }, [install, load])

      const runProbe = React.useCallback(async () => {
        if (!pluginCtx) return
        setNote(t('正在创建镜像会话…', 'Creating a mirrored session…'))
        try {
          const response = await fetch(`${BASE}/probe/mirror`, { method: 'POST' })
          const created = await response.json()
          if (!response.ok) throw new Error(created?.error?.message || `HTTP ${response.status}`)
          pluginCtx.layout.selectPanel(null)
          pluginCtx.uiWorkspace.openSession(created.sessionId)
          setTimeout(() => {
            void fetch(`${BASE}/probe/mirror/${encodeURIComponent(created.sessionId)}/stream`, { method: 'POST' })
          }, 900)
          setNote(t('已创建镜像会话，正在推送流式帧…', 'Mirror created; streaming frames…'))
        } catch (error) {
          setNote(t('实验失败：', 'Probe failed: ') + String(error?.message ?? error))
        }
      }, [])

      const children = []
      children.push(h('div', { className: 'ddb-head', key: 'head' },
        h('div', null,
          h('h1', { className: 'ddb-title' }, t('设备', 'Devices')),
          h('p', { className: 'ddb-sub' }, t(
            '接入另一台设备上正在运行的 DSH。会话在对方执行，界面在这里。',
            'Attach to a DSH running on another device. The session runs there; the surface is here.',
          )),
        ),
        h('div', { className: 'ddb-actions' },
          h('button', { className: 'ddb-btn', onClick: () => void runProbe() }, t('M0 实验：镜像会话', 'M0 probe: mirror session')),
          h('button', { className: 'ddb-btn', onClick: () => void load() }, t('刷新', 'Refresh')),
        ),
      ))

      if (state.error) children.push(h('div', { className: 'ddb-alert', key: 'err' }, t('读取设备失败：', 'Failed to load devices: ') + state.error))
      if (note) children.push(h('div', { className: 'ddb-alert', key: 'note' }, note))

      const self = state.self
      if (self) {
        children.push(h('div', { className: 'ddb-section', key: 'self' },
          h('h2', { className: 'ddb-h2' }, t('本机', 'This device')),
          h('div', { className: 'ddb-card' },
            h('div', { className: 'ddb-row' },
              h(Dot, { online: true }),
              h('span', { className: 'ddb-name' }, self.name),
              h(Badge, null, self.attachEnabled ? t('允许接入', 'Attach on') : t('已关闭接入', 'Attach off')),
            ),
            h('div', { className: 'ddb-meta' },
              h('span', null, self.deviceId.slice(0, 8)),
              h('span', null, t('已配对 ', 'Paired ') + self.paired.length),
              self.origin ? h('span', null, t('本机地址 ', 'Origin ') + self.origin) : null,
            ),
            h('div', { className: 'ddb-actions' },
              h('button', { className: 'ddb-btn', disabled: busy, onClick: () => void toggleAttach() },
                self.attachEnabled ? t('关闭接入', 'Turn attach off') : t('允许接入', 'Turn attach on')),
              h('button', { className: 'ddb-btn primary', disabled: busy || !self.attachEnabled, onClick: () => void mintCode() },
                t('生成配对码', 'Create pairing code')),
              self.origin ? h('button', { className: 'ddb-btn', onClick: () => setAddress(self.origin) },
                t('填入本机地址', 'Use this origin')) : null,
              code ? h('span', { className: 'ddb-code' }, code.code) : null,
              code ? h('span', { className: 'ddb-meta' }, t('60 秒内有效', 'Valid for 60s')) : null,
            ),
            self.paired.length > 0
              ? h('div', { className: 'ddb-meta' },
                  h('span', null, t('已配对设备：', 'Paired peers: ')),
                  h('span', null, self.paired.map((peer) => peer.name || peer.id.slice(0, 8)).join('、')))
              : null,
          ),
        ))
      }

      if (state.tailscale) {
        const ts = state.tailscale
        children.push(h('div', { className: 'ddb-section', key: 'tailscale' },
          h('h2', { className: 'ddb-h2' }, 'Tailscale'),
          h('div', { className: 'ddb-card' },
            h('div', { className: 'ddb-row' },
              h(Dot, { online: Boolean(ts.installed && ts.running && ts.reachable) }),
              h('span', { className: 'ddb-name' }, ts.installed ? (ts.reachable ? t('已就绪', 'Ready') : t('已安装，尚未暴露', 'Installed, not exposed')) : t('未安装', 'Not installed')),
              ts.self?.login ? h(Badge, null, ts.self.login) : null,
            ),
            h('div', { className: 'ddb-meta' },
              ts.origin ? h('span', null, ts.origin) : null,
              h('span', null, ts.installed ? t('同 tailnet 设备 ', 'Tailnet peers ') + ts.peers : ts.error),
            ),
            ts.installed && !ts.reachable
              ? h('div', { className: 'ddb-form' },
                  h('code', { className: 'ddb-code', style: { fontSize: 12, letterSpacing: 0 } }, ts.command),
                  h('button', { className: 'ddb-btn primary', onClick: () => void configureServe() },
                    t('运行 serve', 'Run serve')),
                )
              : null,
            !ts.installed && ts.installable
              ? h('div', { className: 'ddb-actions' },
                  h('button', {
                    className: 'ddb-btn primary',
                    disabled: install && install.status === 'running',
                    onClick: () => void installTailscale(),
                  }, t('安装 Tailscale（需系统密码）', 'Install Tailscale (asks for your password)')),
                )
              : null,
            install
              ? h('div', { className: 'ddb-meta' },
                  t('安装进度：', 'Install: ') + install.step + (install.error ? ' · ' + install.error : ''))
              : null,
            install && install.log && install.log.length > 0
              ? h('div', { className: 'ddb-meta', style: { display: 'block', whiteSpace: 'pre-wrap' } },
                  install.log.slice(-3).map((line) => line.replace(/^\S+ /, '')).join('\n'))
              : null,
            !ts.installed && !ts.installable
              ? h('div', { className: 'ddb-meta' }, t('此平台不自动安装；请在终端执行上面打印的命令。', 'No automatic install on this platform; run the printed command in a terminal.'))
              : null,
          ),
        ))
      }

      children.push(h('div', { className: 'ddb-section', key: 'add' },
        h('h2', { className: 'ddb-h2' }, t('添加设备', 'Add a device')),
        h('div', { className: 'ddb-form' },
          h('input', {
            className: 'ddb-input', value: address, placeholder: t('对方地址，如 https://peer.tailnet.ts.net', 'Peer origin, e.g. https://peer.tailnet.ts.net'),
            onChange: (event) => setAddress(event.target.value),
          }),
          h('input', {
            className: 'ddb-input', value: pairCode, placeholder: t('6 位配对码', '6-digit code'), maxLength: 6,
            onChange: (event) => setPairCode(event.target.value.replace(/\D/g, '')),
          }),
          h('button', { className: 'ddb-btn primary', disabled: busy || !address.trim() || pairCode.length !== 6, onClick: () => void addDevice() },
            t('接入', 'Attach')),
        ),
        state.discovery?.error
          ? h('div', { className: 'ddb-meta' }, t(
              '自动发现不可用：', 'Automatic discovery unavailable: ') + state.discovery.error + t(
              '（M0 需要 Tailscale；可先用上面的地址手动添加）', ' (M0 needs Tailscale; add by origin above)'))
          : null,
      ))

      const others = state.devices.filter((device) => !device.current)
      children.push(h('div', { className: 'ddb-section', key: 'others' },
        h('h2', { className: 'ddb-h2' }, t('其他设备', 'Other devices')),
        others.length === 0 ? h(Empty, null) : h('div', { className: 'ddb-grid' },
          others.map((device) => h(Card, { key: device.id, device, onRemove: remove })),
        ),
      ))
      if (state.mirrors.length > 0) {
        const label = (status) => status === 'connected'
          ? t('已连接', 'Connected')
          : status === 'retrying' ? t('重连中', 'Retrying') : t('降级', 'Degraded')
        children.push(h('div', { className: 'ddb-section', key: 'mirrors' },
          h('h2', { className: 'ddb-h2' }, t('远程会话连接', 'Remote session links')),
          h('div', { className: 'ddb-card' },
            state.mirrors.map((mirror) => h('div', { className: 'ddb-row', key: mirror.localSessionId },
              h(Dot, { online: mirror.status === 'connected' }),
              h('span', null, (mirror.deviceName || mirror.deviceId || '').slice(0, 18)),
              h('span', { className: 'ddb-meta' }, `${mirror.remoteSessionId.slice(0, 8)} · ${label(mirror.status)}`),
              mirror.lastError ? h('span', { className: 'ddb-meta' }, '· ' + mirror.lastError) : null,
            )),
          ),
        ))
      }

      return h('div', { className: 'ddb-page' }, children)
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

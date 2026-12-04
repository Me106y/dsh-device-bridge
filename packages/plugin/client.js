/**
 * Browser half of dsh-device-bridge.
 *
 * Registered as a lazy factory through the Client module table. The page is a
 * read-only device list for M0: discovery, pairing and the mirrored conversation
 * arrive in later milestones.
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
      .ddb-page { display: flex; flex-direction: column; gap: 16px; padding: 24px 28px; height: 100%; overflow: auto; color: var(--dsw-alias-text-primary, inherit); }
      .ddb-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
      .ddb-title { margin: 0; font-size: 20px; font-weight: 600; line-height: 1.3; }
      .ddb-sub { margin: 4px 0 0; font-size: 13px; opacity: .65; }
      .ddb-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; }
      .ddb-card { border: 1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,.24)); border-radius: 12px; padding: 14px 16px; background: var(--dsw-alias-bg-elevated, transparent); display: flex; flex-direction: column; gap: 10px; }
      .ddb-row { display: flex; align-items: center; gap: 8px; }
      .ddb-name { font-size: 15px; font-weight: 600; }
      .ddb-meta { font-size: 12px; opacity: .62; display: flex; gap: 10px; flex-wrap: wrap; }
      .ddb-dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
      .ddb-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 2px; }
      .ddb-btn { font: inherit; font-size: 13px; line-height: 1.2; padding: 6px 12px; border-radius: 8px; cursor: pointer; border: 1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,.28)); background: transparent; color: inherit; }
      .ddb-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-hover, rgba(127,127,127,.08)); }
      .ddb-btn:disabled { opacity: .45; cursor: default; }
      .ddb-btn.primary { background: var(--dsw-alias-accent-primary, #247bbf); border-color: transparent; color: #fff; }
      .ddb-empty { border: 1px dashed var(--dsw-alias-border-secondary, rgba(127,127,127,.3)); border-radius: 12px; padding: 36px 24px; text-align: center; }
      .ddb-empty h3 { margin: 0 0 6px; font-size: 15px; }
      .ddb-empty p { margin: 0; font-size: 13px; opacity: .65; line-height: 1.6; }
      .ddb-alert { border-radius: 10px; padding: 10px 14px; font-size: 13px; background: var(--dsw-alias-bg-warning, rgba(200,140,40,.14)); }
      .ddb-badge { font-size: 11px; padding: 2px 7px; border-radius: 999px; background: var(--dsw-alias-bg-secondary, rgba(127,127,127,.14)); opacity: .85; }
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

    function Card({ device, onOpen, onRemove }) {
      const online = device.online === true
      return h('div', { className: 'ddb-card' },
        h('div', { className: 'ddb-row' },
          h(Dot, { online }),
          h('span', { className: 'ddb-name' }, device.name || device.id),
          device.current ? h('span', { className: 'ddb-badge' }, t('当前设备', 'This device')) : null,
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
        h('div', { className: 'ddb-actions' },
          h('button', {
            className: 'ddb-btn primary',
            disabled: true,
            title: t('M1 提供远程会话', 'Remote sessions arrive in M1'),
            onClick: () => onOpen(device),
          }, t('开始对话', 'Start conversation')),
          h('button', {
            className: 'ddb-btn',
            onClick: () => onRemove(device),
          }, t('删除', 'Remove')),
        ),
      )
    }

    function Empty() {
      return h('div', { className: 'ddb-empty' },
        h('h3', null, t('还没有接入设备', 'No devices yet')),
        h('p', null, t(
          '在同一 Tailscale 网络、登录同一 DeepSeek 账号的设备会自动出现在这里。M0 只做发现与列表，远程会话在 M1 开放。',
          'Devices on the same Tailscale network and DeepSeek account appear here automatically. M0 ships discovery and the list; remote sessions arrive in M1.',
        )),
      )
    }

    function Page() {
      const [state, setState] = React.useState({ loading: true, devices: [], error: null })
      const [probe, setProbe] = React.useState(null)

      const load = React.useCallback(async () => {
        try {
          const response = await fetch(`${API}/devices`, { headers: { accept: 'application/json' } })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const body = await response.json()
          setState({ loading: false, devices: Array.isArray(body.devices) ? body.devices : [], error: null })
        } catch (error) {
          setState((prev) => ({ ...prev, loading: false, error: String(error && error.message ? error.message : error) }))
        }
      }, [])

      React.useEffect(() => {
        let alive = true
        const tick = () => { if (alive) void load() }
        tick()
        const timer = setInterval(tick, POLL_MS)
        return () => { alive = false; clearInterval(timer) }
      }, [load])

      const runProbe = React.useCallback(async () => {
        if (!pluginCtx) return
        setProbe(t('正在创建镜像会话…', 'Creating a mirrored session…'))
        try {
          const response = await fetch(`${BASE}/probe/mirror`, { method: 'POST' })
          const created = await response.json()
          if (!response.ok) throw new Error(created?.error?.message || `HTTP ${response.status}`)
          pluginCtx.layout.selectPanel(null)
          pluginCtx.uiWorkspace.openSession(created.sessionId)
          setTimeout(() => {
            void fetch(`${BASE}/probe/mirror/${encodeURIComponent(created.sessionId)}/stream`, { method: 'POST' })
          }, 900)
          setProbe(t('已创建镜像会话，正在推送流式帧…', 'Mirror created; streaming frames…'))
        } catch (error) {
          setProbe(t('实验失败：', 'Probe failed: ') + String(error?.message ?? error))
        }
      }, [])

      const remove = React.useCallback(async (device) => {
        try {
          await fetch(`${API}/devices/${encodeURIComponent(device.id)}/revoke`, { method: 'POST' })
        } finally {
          void load()
        }
      }, [load])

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
      if (probe) children.push(h('div', { className: 'ddb-alert', key: 'probe' }, probe))
      if (state.error) children.push(h('div', { className: 'ddb-alert', key: 'err' }, t('读取设备失败：', 'Failed to load devices: ') + state.error))
      if (!state.loading && state.devices.length === 0) {
        children.push(h(Empty, { key: 'empty' }))
      } else if (state.devices.length > 0) {
        children.push(h('div', { className: 'ddb-grid', key: 'grid' },
          state.devices.map((device) => h(Card, {
            key: device.id,
            device,
            onOpen: () => {},
            onRemove: remove,
          })),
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

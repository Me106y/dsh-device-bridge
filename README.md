# dsh-device-bridge

> 用这台设备的 DSH 原生对话界面，接入并驱动另一台设备上正在运行的 DSH。会话、模型、工具、技能和工作区都在另一台设备，操作和观看都在这一台。

**English:** Drive DeepSeek Harness sessions running on another device from your native DSH chat surface, over Tailscale — with an optional personal WeChat gateway.

自用 PoC，已在 macOS（控制端）↔ Linux（被控端）双机跑通。适合一个人拥有多台设备、又不想在机器之间来回切窗口的场景。

---

## 能做什么

### 1. 自动发现并接入另一台设备

- 同一 **Tailscale 账号**（同一 tailnet）下的设备会自动出现在侧边栏的 **设备** 页。
- 在线状态用绿点/红点表示；同一账号的设备点「接入」即可，不需要配对码。
- 设备卡显示名称、Tailscale 账号、插件版本和最后在线时间，可随时移除。
- Tailscale 状态单独一行：未安装、未启动、未暴露、已就绪一眼可见。

### 2. 在这台设备的原生界面里使用远程会话

- 选择对方的工作区和最近会话，或直接在所选工作区新建会话。
- 打开后会话进入本机的原生会话树，标题带设备/工作区信息；历史、流式回答、工具调用卡和普通的本地会话看起来一样。
- 输入会转发到对方执行；「停止」会取消对方当前轮次。
- 对方触发的审批请求会转发到本机的原生审批界面，回答后回传；180 秒无人处理按取消处理（fail-closed）。
- 镜像连接断线后指数退避重连，并从对方补齐历史；对方离线时拒绝输入并提示。
- 工具结果里引用、且位于工作区内的文件会被预取到本机占位目录，图片、PDF、Office 等可按原生方式预览；只读，不改对方文件。

### 3. 把微信接进来（可选）

- 微信通道已内置在设备桥 bundle 里，安装设备桥就够了，不需要再单独安装 `dsh-wechat-channel`。
- 在 **设备** 页扫码绑定个人微信，之后不用再打开额外的微信页面。
- 微信里选择工作区（在线设备的会话会以「设备 · 工作区」的形式出现）和最近会话，或新建会话，直接发文字；执行仍发生在被选中的设备上。
- 在线设备最近的会话会被轻量索引到本机，微信里可以直接选到。
- 支持上游微信通道的常用命令：`/switch`、`/status`、`/history`、`/rename`、`/stop`、`/approve`、`/deny`、`/answer`、`/help`。

### 4. 安装辅助与安全设计

- macOS 上可一键安装 Tailscale：下载官方包，校验 sha256 和 Apple 开发者签名，再走系统管理员授权；不做静默提权。Linux 上给出安装命令。
- 启动时自动校准 `tailscale serve`，把 `/dsh-device-bridge` 指到插件自己的 loopback 桥接端口。
- 只暴露 `/dsh-device-bridge/*`；除握手和配对请求外，所有远程请求都要求已配对设备的 Bearer token。
- 设备身份、token 等保存在 `$DSH_HOME/device-bridge/state.json`（0600）。

---

## 怎么用

### 环境要求

| 项 | 要求 |
|---|---|
| 网络 | 两台设备登录**同一个 Tailscale 账号**；tailnet 已开启 MagicDNS 和 HTTPS Certificates |
| DSH | `>= 0.2.2-rc.1 < 0.4.0`（实测 `0.2.2-rc.5`、`0.3.0-rc.1`）；两端**协议版本**需一致，插件版本会显示在设备卡上 |
| Node.js | `>= 22.19.0`（Linux 实测 Node 24.9+） |
| 平台 | macOS 控制端 + Linux 被控端已验收；Windows 暂未验收 |
| 被控端 | 可以是无图形界面的 `dsh --profile web`，能常驻即可 |

> 插件依赖 Tailscale 做设备发现和加密传输，不支持没有 Tailscale 的直连、内建中继或 NAT 打洞。

### 第 1 步：在两端安装插件

两端都要装 `packages/plugin` 这个 bundle（已包含微信通道）。

> 安装或更新 bundle 后请重启 DSH，而不只是刷新页面：设备桥路由和内置微信通道都在 host 半，只有重启才会加载新代码。

**桌面端（推荐）**

打开 DSH 的 **插件 → 添加插件**，选择本仓库的 `packages/plugin` 目录，然后重启 DSH / 刷新页面。

**命令行**

```sh
dsh plugin --profile <你的 profile> add /绝对路径/dsh-device-bridge/packages/plugin
```

并确认该 profile 的 `dsh.profile.bundles` 里包含 `dsh-device-bridge`，然后重启 DSH。

**Linux 被控端（一条命令）**

```sh
./scripts/install-agent.sh /绝对路径/dsh-device-bridge/packages/plugin web 3081
```

脚本会检查 Node 版本、把 bundle 装进 `web` profile、写入并启动 systemd 用户服务（`--no-open`）。卸载：

```sh
./scripts/uninstall-agent.sh web                 # 保留本机设备状态
./scripts/uninstall-agent.sh web --purge-state   # 连状态一起删除
```

更细的 Linux 步骤见 [docs/INSTALL-LINUX.md](docs/INSTALL-LINUX.md)。

### 第 2 步：准备 Tailscale

两台设备都安装 Tailscale，并登录同一个账号：

- macOS：在 **设备** 页点「安装 Tailscale」，按提示完成管理员授权。
- Linux：按 [docs/INSTALL-LINUX.md](docs/INSTALL-LINUX.md) 安装并执行 `tailscale up`。

插件启动时会自动执行并校准：

```sh
tailscale serve --bg --set-path /dsh-device-bridge http://127.0.0.1:41309
```

如果设备页显示「未启动」，点「启动 Tailscale」（macOS）；显示「尚未暴露」时点「启用服务」。当前命令也会显示在 Tailscale 那一行。

### 第 3 步：接入并使用

1. 两台设备的 DSH 都保持运行。
2. 在控制端的 **设备** 页等待对方出现（发现轮询约每 10 秒一次，页面每 5 秒刷新）。
3. 点对方卡片上的「接入」。
4. 选择工作区 → 选择最近会话，或选「＋ 新会话」；点「在本地打开」/「新建并打开」。
5. 会话会在本机原生对话页打开。正常发消息、停止、处理审批即可。

对方离线时，卡片会变红，已有镜像保留只读窗口缓存；恢复在线后会自动重连并补齐历史。

### 第 4 步：接入微信（内置，可选）

微信通道随设备桥一起加载，不需要单独安装。只需要在**控制端**（你平时打开 DSH 界面的那台机器）做微信绑定；被控端不用扫码。

1. 打开 **设备** 页，找到「微信」一行，点「扫码连接」。
2. 用手机微信扫码并在手机上确认；页面会自动更新为已连接。
3. 在微信里给 Bot 发任意一句话，按提示回复序号选择工作区/会话（也可以选新建）。
4. 选择完成后直接发文字即可；远程会话目前只转发文本，图片/文件等跨设备内容尚未接通。

> 如果你之前把 `dsh-wechat-channel` 作为独立 bundle 安装过，请从 profile 的 `dsh.profile.bundles` 中移除它（或停用），再重启 DSH。两个宿主会争抢同一个本地锁；移除后由设备桥内置的通道接管，原有微信绑定与数据仍在 `$DSH_HOME/plugins/wechat-channel`。

微信端常用命令：

| 命令 | 作用 |
|---|---|
| `/switch` | 重新选择工作区/会话 |
| `/status` | 查看连接、当前工作区/会话和等待状态 |
| `/history [n]` | 查看当前会话最近 n 轮对话 |
| `/rename 新标题` | 重命名当前会话 |
| `/stop` | 停止当前会话中微信发起的任务 |
| `/approve <id>` / `/deny <id>` | 同意 / 拒绝审批 |
| `/answer <id> 回答` | 回答提问 |
| `/help` | 命令速查 |

> 微信绑定后，拿到你微信的人就相当于拿到了控制端的执行权限（当前没有工作区白名单）。请保护好自己的微信账号。

---

## 工作原理

```
┌──────────── 控制端 A ────────────┐          ┌──────────── 被控端 B ────────────┐
│ DSH Web / 原生对话界面            │          │ DSH Web（可无 GUI）               │
│ ├ 设备页：发现、接入、状态         │ Tailscale │ ├ /dsh-device-bridge/v1/* 路由     │
│ ├ 镜像会话：桩会话 + 事件注入      │◀─HTTPS──▶│ ├ 设备 token 校验                  │
│ ├ 输入/停止/审批转发              │  + SSE    │ ├ 会话列表/历史/流/输入/停止       │
│ └ 文件预取与预览                  │          │ └ 工作区文件字节（限制在会话 cwd） │
│ 微信通道（可选）                  │          │                                   │
└──────────────────────────────────┘          └───────────────────────────────────┘
```

- A 在本地创建一条「桩会话」，并预注册一个不调用模型的 RemoteAgent，挡住本地 agent loop。
- B 的执行事件通过桥接流回 A，按原生 `SessionEvent` 追加，所以原生聊天栈能正常渲染历史和流式输出。
- A 的输入、停止、审批回答通过桥接回传到 B；B 的模型、工具、skill、工作区全程不离开 B。
- A 侧保留一条桩会话（含镜像事件和有界窗口缓存）用于原生渲染；长期内容仍以 B 的会话日志为准。

---

## 安全边界

- 只服务同一个人的设备：**同一 Tailscale 账号**，不做多人共享、只读档位或团队协作。
- 只暴露 `/dsh-device-bridge/*` 前缀；其余 DSH 路径不会通过 `tailscale serve` 暴露。
- 除 `/handshake` 和 `/pair/request` 外，所有远程路由都要求已配对设备的 Bearer token；校验失败统一 401。
- 审批超时按取消处理（fail-closed）；流断开或设备离线时不会被当作成功放行。
- 微信网关没有工作区白名单，绑定即拥有控制端的执行能力；这是有意的取舍，请自行评估风险。
- 插件状态文件 `state.json` 权限为 0600，不会离开本机。

---

## 已验证与已知限制

**已验证**

- macOS ↔ Linux 真实双设备：自动发现、同账号接入、互相列出已配对设备。
- 远程会话只读镜像、发送、停止、流式输出、历史补齐。
- 文件字节代理（sha256 一致、越权路径 403）和引用文件预取。
- Linux systemd 用户服务常驻、`pnpm pack` 打包、安装/卸载脚本。
- 单个设备桥 bundle 能同时注册设备桥和内置微信宿主（集成测试覆盖路由与 `wechat_send_attachment` 工具）。
- 内置微信宿主在 DSH `0.3.0-rc.1` 上完成兼容适配，扫码接口、状态与目录接口已实测。
- 微信扫码绑定；微信端可看到并选择在线设备的近期会话（M3.1）。

**限制**

- 真实审批的端到端 UI 仍未完整验收（转发逻辑和单测已通过）。
- 微信端跨设备审批、图片/文件和产物回传尚未完整接通；上游微信通道的本地能力以其文档为准。
- 不支持远程文件写入、远程终端、对方文件树、设置页/插件管理、会话跨设备迁移。
- 不支持离线队列：断线时拒绝输入，恢复后重连补齐。
- 协议版本不匹配的设备会被发现阶段过滤，不做降级兼容；插件版本只展示、不强制。
- Windows 未验证。
- 两侧都需要安装本插件；不安装的 DSH 不会出现在设备列表。

更多排障记录见 [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)。

---

## 打包与开发

```sh
pnpm install                   # 安装插件依赖（qrcode、json-bigint）
node scripts/check.mjs          # 静态检查：manifest、locale、常量同步
node --test test/*.mjs          # 单元测试
pnpm --dir packages/plugin pack # 生成可安装的 tgz
```

目录：

```
packages/plugin/               设备桥 bundle（host + browser 两半）
  index.js                     host 入口
  client.js                    浏览器端：设备页
  src/host/                    发现、配对、桥接、镜像、文件代理
  src/protocol.js              协议常量
  docs/DETAIL.md               插件详情页
  vendor/wechat/               内置个人微信通道 host（上游构建产物，MIT）
vendor/dsh-wechat-channel/     微信通道上游快照（供对照/升级，不再安装）
scripts/                       Linux 安装、服务、静态检查
docs/                          Linux 安装与排障
PRD.md                         需求、决策与阶段验收记录
```

---

## 文档

- [Linux 安装](docs/INSTALL-LINUX.md)
- [排障](docs/TROUBLESHOOTING.md)
- [插件详情](packages/plugin/docs/DETAIL.md)
- [产品需求与验证记录](PRD.md)
- [微信通道上游说明](vendor/dsh-wechat-channel/README.md)

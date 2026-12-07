# dsh-device-bridge — 产品需求文档（PRD）

| 项 | 内容 |
|---|---|
| 版本 | v0.1（决策定稿，待评审） |
| 日期 | 2026-12-04 |
| 目标版本 | M1（自用 PoC） |
| 基于 | DeepSeek Harness 0.2.2-rc.5（Desktop 发行版） |
| 包名 / 目录 | `dsh-device-bridge` / `~/Desktop/dsh-device-bridge` |
| UI 名称 | 设备（Devices） |

> 本文的每条产品决策都有编号（Q1–Q45），来自需求访谈。技术结论标注了核查依据；未验证的部分在「风险」与「开放问题」中显式列出，不作为已实现能力承诺。

---

## 1. 背景与问题

DSH 的 Web 客户端在代码层面被设计为**只连接一个 Host**：`connection` 服务是单例，每个页面只有一份 `__DSH_TRANSPORT__`，Desktop 只给它自己 spawn 的 Host 注入凭据，跨 origin 请求会被 Origin/Host 栅栏拒绝。所以今天想"在 A 上继续在 B 上工作"，只有三种间接方式：

1. 浏览器直接打开 B 的 DSH Web UI（需要 B 可被访问，且是"另一个窗口"，不是 A 的工作台）；
2. SSH 隧道 + 端口转发（同上，运维成本高）；
3. 官方实验性 LiveShare（有档位限制、依赖独立部署的 Relay 服务端、观看者用的是 B 的壳）。

社区已有 `dsh-remote`（SSH 远程工作区，A 的 agent 操作 B 的文件）与 `ds-harness-remote`（P2P 远程访问，客户端接管 B 的界面），但都不是本产品要的形态：**A 用原生对话界面，接入 B 正在运行的 DSH 会话，执行发生在 B，观感与本地一致。**

---

## 2. 目标与非目标

### 2.1 目标（M1）

1. A 的侧边栏有独立的「DSH设备」页面：已接入设备以卡片呈现，显示在线状态，支持新增/删除。
2. 点卡片上的「开始对话」可以在 A 的**原生对话页**打开一条 B 上的会话：流式输出、工具调用、审批、提问、临时产物预览都与本地一致。
3. 会话在 B 上执行：B 的模型、B 的凭据、B 的 skill、B 的工作区；A 不参与推理与工具执行。
4. 卡片可选择 B 的工作区与会话（最近 50 条），也可直接新开一条。
5. 零自建服务端：用 Tailscale 承担"发现 + 传输"，安装与配置尽可能自动化（三击以内完成接入）。
6. 验收平台：**macOS（A）↔ Linux（B）**；Windows 只要求编译通过，不验收。

### 2.2 非目标（M1 明确不做）

- 不给 A 的模型增加 `remote_*` 工具，不做 A 的 agent 指挥 B 的 agent（agent 间编排是另一个产品）。
- 不做多用户分享、只读/受限写档位（留给 LiveShare）。
- 不做远程文件树编辑、远程终端、B 的设置页/插件管理、会话跨设备迁移。
- 不做内建中继、NAT 打洞、WebRTC；不承诺"没有 Tailscale 也能用"。
- 不做离线队列：断线时拒绝输入。
- 不把 B 的聊天内容写入 A 的标准会话日志（M1 意图；见 R2 的退让方案）。
- 不做"远程优先"的审批抑制（M1 接受双弹）。

---

## 3. 术语

| 术语 | 含义 |
|---|---|
| 设备 / Device | 一台运行着 DSH 且安装了本插件的机器，有一个稳定 deviceId 与一对设备密钥 |
| A / 控制端 | 用户当前操作的设备，运行 client 半 + host 半 |
| B / 被控端 | 会话实际执行的设备，运行 host 半（可无图形界面） |
| 镜像会话 | A 侧的一条本地会话对象，事件由 B 注入，用 A 的原生聊天栈渲染 |
| RemoteAgent | A 侧注册的自制 Agent 实现，挡住本地 agent loop 并接管 prompt/steer/stop |
| 桥 / Bridge | A 的 host 半与 B 的 host 半之间的 HTTPS + WebSocket 通道 |
| 尾网 / Tailnet | Tailscale 虚拟网络；同时提供节点发现、地址与加密传输 |

---

## 4. 用户与场景

**用户**：同一个人拥有的多台设备（Q1）。不做他人设备、不做团队共享。

- **S1 主场景**：A 是 MacBook，B 是一台 Linux 工作站。B 上 DSH 常驻并挂了长任务；A 打开「设备」页，看到 B 在线，选择 B 的某个工作区 → 打开最近的会话，继续追问、停止任务、处理审批；B 产生的临时 png/docx 在 A 上直接预览。
- **S2 临时互连**：两台 Mac 都在同一 tailnet，B 只是临时在家开着；A 自动发现、首次确认后接入，用完在 B 上撤销。
- **S3 只观察**：B 在跑长任务，A 只打开会话看进度、等审批；不输入。

---

## 5. 已定决策

| ID | 决策 |
|---|---|
| Q1 | 只服务同一人拥有的多台设备；配对即全权，不做档位 |
| Q2 | 遥控器语义：执行、日志、skill、工作区都在 B；A 断线时 B 继续 |
| Q3 → Q9 | 用户自备可达路径；M1 不做内建中继、不做打洞 |
| Q4 | 两侧都装插件（A 同时是 host + client） |
| Q5 | M1 范围：设备页、远程会话（含审批/提问）、B 会话列表、B 工作区、B skill、临时产物只读预览 |
| Q10 | 多设备在线，前台一次一条远程会话 |
| Q11 | 不做 agent 跨设备编排 |
| Q12 | 一次性配对码/确认 → 长期设备 token；不保存 B 的 launch token |
| Q13 | 不内嵌 B 的网页；用 A 的原生对话界面渲染（事件镜像） |
| Q14 | 复用 DSH 现有 web 端口挂路由，不另开监听 |
| Q15 | B 侧有设置页：接入开关、配对、已配对设备、撤销、当前连接数 |
| Q16 | 严格同版本（插件版本 + 协议版本），不匹配即拒绝 |
| Q17 | 首次确认一次；之后静默重连，可随时撤销 |
| Q18 | 卡片上有「工作区」「会话」两个下拉；可打开所选或新开 |
| Q19 | 零自建服务端；自动发现借 Tailscale |
| Q20 | A 只存指针 + 有界窗口缓存；内容不落 A 的会话日志 |
| Q21 | 远程会话进 A 的会话树，归到「设备」分组、带设备徽标 |
| Q22 | 临时产物经 A→B 只读代理预览（png/word/pdf 等），不做写入 |
| Q23 | M1 允许：发送、停止、重命名、删除条目（只删 A 记录）；禁：重试/分支/压缩/导出 |
| Q24 | B 本地与 A 可同时打开同一会话，A 不独占 |
| Q25 | 发现与传输只走 Tailscale（`status` 发现 + `serve` 暴露）；不做 mDNS；手动添加仅作排障 |
| Q26 | 首次连接在 B 弹一次确认；"同 tailnet 用户自动允许"开关默认关 |
| Q27 | DeepSeek 账号只用于过滤/展示，不参与加密授权 |
| Q28 | 已并入 Q25/Q39：不再保留"没有 Tailscale"的路径 |
| Q29 | 自动配置 = 引导式向导（三击以内），不静默安装、不自带 overlay |
| Q30 | Tailscale 登录与 tailnet HTTPS 证书在向导内联引导并轮询 |
| Q31 | B 的暴露面收窄为 `/dsh-device-bridge/*` 前缀，其余 404 |
| Q32 | 卡片只显示：在线、设备名、账号、版本（不显示运行中/审批计数） |
| Q33 | 审批/提问强通知 + 角标；完成通知可关 |
| Q34 | B 独有的插件工具在 A 用通用卡片降级，并提示"仅在 B 有专用视图" |
| Q35 | M1 = 自用 PoC；可分发版本是 M2 |
| Q36 | monorepo：`packages/protocol` + `packages/host` + `packages/client`，TypeScript |
| Q37 → Q39 | 跨平台，但只验收 macOS ↔ Linux；Windows 只编译 |
| Q38 | B 端可以是无图形界面的 `dsh --profile web` |
| Q40 | 对称：每台设备既是 host 又是 client |
| Q41 | 命名为 `dsh-device-bridge`，UI 名称「设备」 |
| Q42 | A 存桩（指针/标题/占位 cwd），内容只进内存 + 有界缓存 |
| Q43 | A 可看到 B 的全部会话（默认最近 50，可搜索） |
| Q44 | M1 接受审批双弹；远程优先在 M2 |
| Q45 | 断线时拒绝输入并提示，不做离线队列 |
| Q47 | 远端面走专用 loopback 桥接监听：`tailscale serve --set-path` 会剥掉前缀，且经 serve 的请求源地址是 127.0.0.1；桥接器只暴露本插件端点，除 handshake 与带码的 pair/request 外一律要求设备 Bearer token |
| Q46 | Tailscale 安装允许“一键”：插件下载官方 pkg、校验 sha256 与 Apple 签名、拉起 macOS 管理员授权后安装并检测；不做静默提权，Linux 只打印安装命令 |

---

## 6. 产品行为

### 6.1 侧边栏「设备」页

**卡片字段**：设备名、在线指示点、账号标签、插件/DSH 版本、最后在线时间。

**操作**：

- 「工作区」下拉：来自 B 的 workspace 注册表 + B 上最近使用过的目录。
- 「会话」下拉：B 的会话列表（最近 50，按最近活动排序，可搜索标题）。
- 「开始对话」：有选中会话则打开该会话；选择「新会话」时用所选工作区在 B 上新建，再在 A 打开。
- 「断开」：关闭当前桥接，卡片保留。
- 「删除」：从 A 移除设备记录（不撤销 B 的授权）；删除时提供「同时请求 B 撤销授权」的复选框，默认勾选。
- 「新增设备」：列出**同 tailnet、同 DeepSeek 账号、尚未接入**的设备，点「接入」发起首次确认。

**状态**：在线 / 连接中 / 离线 / 版本不匹配（卡片标红并禁止连接） / 等待 B 确认。

### 6.2 会话树

远程会话进入 A 的会话树，归入「设备」分组，条目带设备徽标；标题显示 B 的会话标题（必要时前缀设备名）。这是"看起来像本地"的关键。

> 实现风险：A 的会话树分组目前由 workspace 决定，插件能否插入自定义分组未验证（R6）。降级方案：远程会话以徽标形式混排，并在「设备」页提供同一列表。

### 6.3 对话页

原生对话页，能力边界：

- 支持：流式输出、工具调用卡片（未知工具通用降级）、审批、提问、停止、`present`、临时产物预览、断线离线横幅。
- 禁用（隐藏而非报错）：重试/重新生成、分支、压缩、导出。
- 输入：远端执行，A 不显示模型选择器（模型属于 B）。

### 6.4 通知

- 审批请求、提问请求：系统通知 + 侧栏角标（跨设备，未打开该会话时也通知）。
- 轮次完成：可关开关，默认开。
- 权限与声音走 A 的系统设置，插件不越权。

### 6.5 配对

1. A 发现设备 → 点「接入」→ 生成一次性配对请求（含 A 的设备名、指纹、公钥）。
2. B 设置页弹确认（显示 A 的名称/指纹，60 秒过期）。
3. 允许后 B 签发设备 token（绑定 A 的公钥），A 保存到本地凭据。
4. 之后重连静默；B 可随时撤销。

### 6.6 删除与撤销

- A 删除 = 删除本地记录 + 请求 B 撤销（默认勾选）。
- B 设置页可单独撤销任一设备；撤销后 A 卡片变灰并提示重新配对。

### 6.7 断线

断线时拒绝输入并显示「设备离线」，保留只读窗口缓存；后台指数退避重连；重连成功后从 B 冷读补齐历史。

---

## 7. 架构

### 7.1 组件

```
┌─ 设备 A ────────────────────────────────┐        ┌─ 设备 B ──────────────────────────────┐
│ client 半（浏览器）                      │        │ host 半（DSH 插件）                    │
│  ├ 设备页（sidebar.panellist + main）    │        │  ├ /dsh-device-bridge/v1/* 路由        │
│  └ 原生对话页（会话树 / 聊天 / 审批）     │        │  ├ 设备注册表 / token 校验 / 审计       │
│ host 半（DSH 插件）                      │  HTTPS │  ├ 会话桥：列表/创建/历史/流/输入/停止   │
│  ├ 发现（tailscale status）              │◀──────▶│  ├ 审批与提问转发                      │
│  ├ 设备注册表 / 配对 / token             │   WS   │  ├ 文件字节读取（按会话 cwd confine）    │
│  ├ 桥客户端（到 B）                      │        │  └ 设置页（接入开关/配对/撤销）         │
│  ├ 镜像会话（桩 + RemoteAgent + 注入）   │        └────────────────────────────────────────┘
│  └ ctx.fs 代理（按前缀转 B）             │                    Tailscale serve
└──────────────────────────────────────────┘
```

### 7.2 发现与连接

1. A 调 `tailscale status --json` 取同 tailnet 节点，过滤同 owner；对每个候选探测 `https://<peer>/dsh-device-bridge/v1/handshake`。
2. 握手返回：协议版本、插件版本、DSH 版本、deviceId、账号哈希、设备名、能力位。
3. 账号哈希不同 → 不展示；版本不匹配 → 展示但标红。
4. 已配对设备直接建立 WS；未配对走 B 的确认流程。
5. 数据面走 `tailscale serve` 暴露的 tailnet HTTPS；B 只挂 `/dsh-device-bridge/*`，其余路径 404。

### 7.3 远程会话镜像（核心，也是最大风险）

A 侧一条会话要能被原生 UI 渲染，靠三个接缝组合：

1. **造桩**：`ctx.sessions.create` / `sessionPersistence` 在 A 建一条会话，`cwd` 指向占位目录（A 上必须真实存在，见 R3），标题与设备/工作区来自 B。
2. **抢 Agent**：客户端打开会话时**恒带 `activate:true`** 并会 `resume()` 本地 Agent。插件必须在打开之前用 `ctx.agents.register(remoteAgent)` 注册自制 Agent（`resolve()` 先查注册表，命中就不 resume），由 `RemoteAgent` 接管 `prompt/steer/stop`，把输入转到 B；自身不调用 LLM、不执行工具。
3. **补实时面**：把 B 的 durable 事件按原样追加进 A 的会话（原生 UI 据此渲染历史与工具卡）；另外补发 `agent/assistant-stream`（流式增量）、`approval/request`、`user-questions/request`、`agent/inbox/*`（否则排队/停止按钮态缺失）。

**硬约束**（写进实现 checklist）：

- 注册顺序：必须先注册 RemoteAgent，再让客户端 follow/activate。
- `cwd` 必须真实存在：占位目录放 `$DSH_HOME/device-bridge/placeholders/<deviceId>/<hash>`。
- `setFactory` 是单槽且已被 agent-loop 占用：我们只能用 `register`，不能加第二个 agent 工厂。
- 内容与持久化：M1 意图是"事件只进内存 + 有限缓存"；若 `Session.append` 强制写透持久化，按 R2 的退让方案执行。

### 7.4 审批与提问

`approval/request` 与 `user-questions/request` 是 live waterfall，不是会话事件。A 侧插件用 RemoteAgent 作为可路由的 Agent 补发同名请求，原生审批 UI 正常工作；用户回答后经桥回传 B，B 把结果交给它自己的 approval/user-questions 服务。B 本地同时弹出（Q44）。

### 7.5 文件与临时产物

- 工具结果里的路径属于 B。A 的文件预览走 `ctx.fs`；插件把 `ctx.fs` 换成代理 provider：命中"远程会话 cwd 前缀"的读请求转 B 取字节，其余原样透传。
- 支持：文本、图片、PDF、Office（A 的 officeKit 渲染 B 的字节）。
- 不支持：写回、编辑、open-in-app。

### 7.6 安全模型

- **信任锚**：Tailscale 节点身份（tailnet 内）+ 首次确认后绑定的设备公钥；DeepSeek 账号只做过滤。
- **凭据**：B 签发设备 token（绑定 A 公钥），A 存本地凭据；不保存 B 的 launch token。
- **暴露面**：只挂 `/dsh-device-bridge/*`；token 校验失败一律 401，不泄露设备信息。
- **撤销**：B 侧立即生效；已建立的 WS 被断开。
- **审计**：B 记录 接入/撤销/会话创建/输入 四类事件（本地文件，不上传）。

### 7.7 版本与兼容

握手同时校验 `protocolVersion` 与 `pluginVersion`；不一致时拒绝并提示升级，不做降级兼容。

---

## 8. 协议草案（v1）

- 基址：`https://<peer>/dsh-device-bridge/v1`
- 传输：HTTPS（Tailscale 证书）；事件流用 WebSocket `/stream`
- 鉴权：`Authorization: Bearer <device-token>`；配对接口用一次性 `pairing-code`

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/handshake` | 无需 token；返回版本、deviceId、账号哈希、能力位 |
| POST | `/pair/request` | A 发起配对（名称、指纹、公钥） |
| POST | `/pair/confirm` | B 侧确认（本地 UI 调用，非远程） |
| GET | `/devices` | B 侧已配对设备列表 |
| POST | `/devices/:id/revoke` | 撤销 |
| GET | `/workspaces` | B 的工作区列表 |
| GET | `/sessions?limit=50&q=` | B 的会话列表 |
| POST | `/sessions` | 在指定工作区新建会话 |
| GET | `/sessions/:id/history?cursor=` | 冷读分页 |
| GET | `/sessions/:id/stream` | WS：事件、流式、审批、提问、状态 |
| POST | `/sessions/:id/prompt` | 提交输入（含排队/打断语义） |
| POST | `/sessions/:id/stop` | 停止当前轮次 |
| POST | `/sessions/:id/approval` | 回答审批 |
| POST | `/sessions/:id/question` | 回答提问 |
| GET | `/files?session=&path=` | 只读取字节（按 cwd confine） |

事件 envelope 直接复用 DSH 的 `SessionEvent` 结构；桥只做路由与鉴权，不做语义转换。错误码至少覆盖：`version-mismatch`、`unauthorized`、`device-revoked`、`session-gone`、`offline`、`path-denied`。

---

## 9. 数据与存储

**A 侧**

- 设备注册表：deviceId、名称、地址、公钥、token 引用、最后在线（`ctx.storage` 域）。
- 桩会话：header + 指针 + 标题；占位 cwd。
- 窗口缓存：每会话上限 200 事件 / 2 MB，超出滚动丢弃。
- 不保存 B 的会话内容到 A 的会话日志（M1 意图）。

**B 侧**

- 配对记录与 token 哈希、审计日志、接入开关。
- 不复制 A 的任何数据。

---

## 10. 里程碑与验收

| 里程碑 | 范围 | 出口标准 |
|---|---|---|
| **M0 连通骨架** | monorepo、handshake、Tailscale 发现、配对、设备页（只读卡片）、三击向导 | 两台机器能互相发现并完成配对；卡片正确显示在线/版本 |
| **M1 远程会话** | 桩会话、RemoteAgent、事件注入、SSE 流式、发送/停止、审批转发、文件预取、镜像连接状态 | **核心完成**：只读镜像、发送/停止、逐帧流、文件字节与预取已验证；审批 UI 端到端待实际使用验证 |
| **M1.5 选择与产物** | B 会话列表、工作区下拉、新开会话、文件只读代理、会话树分组/徽标 | B 上的临时 png/docx 在 A 可预览；可新开并选工作区 |
| **M2 发行** | Windows 验收、可分发向导、远程优先审批、文档、打包 | 第三台机器按文档可在 10 分钟内接入 |
| M2 已落地 | Linux systemd 用户服务（`--no-open`、开机/登出常驻）、`pnpm pack` 打包、安装脚本 | 模板与脚本在 `packaging/`、`scripts/`；在 rog 上实测 active 且桥接/ serve 正常 |
| M2 未完成 | Windows 编译验证、向导细化、卸载流程、完整文档、真实审批 E2E | — |

**M1 验收清单（macOS A ↔ Linux B）**

1. 全新机器按向导三击内完成 Tailscale 与插件接入。
2. A 自动发现 B，卡片显示在线与版本；版本不一致时标红且拒绝连接。
3. 打开 B 最近会话，历史、工具卡、流式输出与 B 本地一致。
4. A 发送 prompt，B 执行，A 实时看到；A 点停止有效。
5. B 触发审批/提问，A 收到系统通知；在 A 回答后 B 继续。
6. B 运行中产生的临时 png 与 docx 在 A 可预览。
7. B 本地同时打开同一会话，双方输入按 B 的规则排队。
8. 拔网线：A 立即拒绝输入并显示离线；恢复后自动重连并补齐历史。
9. A 重启：设备与桩会话仍在，打开后从 B 冷读恢复。
10. B 撤销授权：A 的桥立即断开，卡片变灰，重连被拒。

---

## 11. 风险登记

| ID | 风险 | 影响 | 缓解 / 退让 |
|---|---|---|---|
| R1 | 客户端打开会话恒 `activate:true`，可能抢在我们注册前启动本地 agent | 高 | 打开前预注册 RemoteAgent；若仍被抢先，本地 agent 无输入不会跑轮次，立即接管并告警 |
| R2 | `Session.append` 可能强制写透持久化，导致内容落盘 | 中 | 退让方案：允许落盘但加"远程会话日志封顶 + 关闭即清理"（需在 M1 内选定并记录） |
| R3 | 会话必须有 A 上真实存在的 cwd | 中 | 占位目录 + UI 显示 B 的真实路径；占位目录不承载任何文件 |
| R4 | 自造 `agent/assistant-stream` 是否被客户端认可未验证 | 高 | M0 用最小实验验证；失败则退化为"整段刷新"（无逐字流式） |
| R5 | 全局替换 `ctx.fs` 影响所有会话 | 中 | 只按远程前缀路由，其余透传；加开关，出错可一键禁用代理 |
| R6 | 会话树自定义分组可能无插槽 | 低 | 降级为徽标混排 + 设备页内同列表 |
| R7 | Tailscale 安装/登录/证书无法全自动 | 中 | 引导式向导 + 轮询；PRD 验收写成"三击以内"而非零点击 |
| R8 | 审批双弹可能造成重复回答 | 低 | 先到先得，第二个回答返回 `already-answered`；M2 做远程优先 |
| R9 | 严格同版本，升级不同步 | 中 | 卡片标红 + 明确升级指引；M2 再谈兼容窗口 |
| R10 | B 独有插件工具在 A 无法渲染 | 低 | 通用卡片降级 + 提示 |
| R11 | Linux B 的 `tailscale serve` 需 sudo/自启 | 中 | 向导给命令 + 检测；M2 做服务化 |
| R12 | tailnet 内暴露前缀端点 | 中 | 只挂前缀 + token + tailnet ACL 文档；不接受陌生握手 |

---

## 12. 开放问题与假设

1. **删除语义**：访谈中未单列。本文采用「A 删除 = 删记录 + 默认请求 B 撤销」，若需改成"只删记录"需在评审时确认。
2. **会话树分组**：R6 的插槽能力未验证，M0 顺手验证。
3. **内容持久化**：R2 的退让方案需在 M1 开工前定，不要在实现中途改。
4. **Windows**：只保证编译；其 Tailscale 向导、通知、路径处理在 M2 验收。
5. **mTLS / token 轮换**：M1 用 Bearer + TLS；是否升级 mTLS 留 M2。

---

## 13. 附录：核查依据（0.2.2-rc.5）

- 客户端单 Host：`dsh-client-connection` 中 `connection` 为单例、单 generation；Desktop 只向自有 Host 注入凭据。
- Host 网关与 Peer：`dsh-api-gateway`、`dsh-api-remote-access`；非 owner 认证不存在于网络侧。
- 冷会话与写 API：`docs/subsystems/session.md:598`（`Session.append`）、`:1133`/`:1164`（prepare/enter/announce）、`:994`/`:1008`（冷读）。
- 打开即激活：`dsh-api-session-controller/src/client/transport.ts:181`、`src/web/controller.ts:62-71`。
- Agent 接管：`dsh-agent/src/index.ts:455`（register）、`:377-386`（setFactory 单槽）；`dsh-api-session-controller/src/agent.ts:168-169`（先查注册表）。
- 实时面：`dsh-api-session-controller/src/history/assistant-stream.ts:17`；审批/提问经 `dsh-api-remotes/src/remote-events.ts:29,50`。
- 文件解析：`dsh-api-workspace-files/src/index.ts:231,282,329`（按 `header.cwd` confine）；`ctx.fs` 单 provider。
- 先例：`dsh-deepseek-chat-import` 用 `sessionPersistence` 写入外来会话并被原生 UI 渲染（静态、无实时）。
- 官方多 Host 能力：本版本不存在（CLI 无 connect 命令；Desktop 只连自 spawn 的 Host）。

---

## 13.1 验证记录

| 日期 | 实验 | 结果 |
|---|---|---|
| 2026-12-04 | R1：预注册 RemoteAgent 挡住客户端 `activate:true` | **通过**。探针会话打开后没有模型请求/工具调用，桩 Agent 接管。 |
| 2026-12-04 | R4：自造 `agent/assistant-stream` 被原生聊天栈接受 | **通过**。先写入 `turn/start` + 用户消息 + `step/start`，再逐帧推送，聊天区逐字出现回答。 |
| 2026-12-04 | R4 的持久化面 | 同时落 `assistant/message` + `step/end` + `turn/end`，整段回答可回看。 |
| 2026-12-04 | Tailscale 暴露与鉴权 | `https://weimacbook-air.tailc92fe1.ts.net/dsh-device-bridge/v1/handshake` 返回 200；`/v1/self`、`/probe` 无 token 返回 401；经 tailnet 的实际配对成功（paired 1）。 |
| 2026-12-04 | 一键安装 | 已实现下载 + sha256 + Apple 签名校验 + 管理员授权；本机由用户手动完成安装，自动安装路径未在本会话点击验证。 |
| 2026-12-05 | 真实双设备发现 | **通过**：Mac 通过 `tailscale status` 发现同账号在线的 `rog`，握手校验协议通过，设备列表显示 `ROG online=True`。 |
| 2026-12-05 | 跨 tailnet 配对 | **通过**：rog 生成 6 位码，Mac 经 `https://rog.tailc92fe1.ts.net` 完成配对；双方 `paired` 列表各自可见。 |
| 2026-12-05 | 审批转发（方案 A） | 代码与 3 条单测通过（转发、答复生效、非法值不放行、超时 fail-closed）；**真实审批的端到端 UI 未验证**，等实际使用中遇到 `ask` 策略的会话再验。 |
| 2026-12-05 | 远端文件字节 | 通过：A 经 tailnet 取 B 文件，sha256 一致；越权路径 403。 |
| 2026-12-05 | B 端部署（Linux） | 通过：Node 24.23（镜像安装）、DSH 0.2.2-rc.5、pnpm 11、插件加入 `web` profile 的 bundles，`dsh --profile web --port 3081` 启动成功。 |

结论：Q13 的“A 原生渲染 B 的执行”在 0.2.2-rc.5 上成立；R2（内容是否落 A 的磁盘）仍待定。

## 13.0 阶段验收（2026-12-07）

用户验收通过 M1/M2 的核心能力（设备发现、接入、镜像会话、发送/停止、流式、文件代理、服务化）。遗留项不阻塞：真实审批 UI 端到端、图片附件代理、Windows 验收。下一阶段目标转入 Phase 3：微信网关。

## 13.2 M1 实施状态（2026-12-05）

- M1a 只读镜像：通过（ROG 会话历史在 A 原生会话渲染）。
- M1b 交互：通过（prompt 经 `sessionController` 转发，冷会话可 resume；SSE 逐帧；停止映射 `cancel`）。
- M1c 审批：代码与单测通过，真实 UI 端到端待验证。
- M1c 文件：字节代理与占位工作区预取通过（sha256 一致）；原生预览待视觉确认。
- 失败态：镜像连接状态（connected / retrying / degraded + lastError）在设备页展示；对话页内横幅与“发送被拒”的提示尚未做。

## 14. 下一步（M0 开工清单）

> Phase 3 见第 15 节（微信网关）。

## 15. Phase 3：微信网关（2026-12-07 决策）

### 15.1 目标

手机微信绑定 A（网关），在微信里选择**在线设备 B** 的工作区与会话，和 B 的 DSH 对话；支持审批/提问、新建会话，以及把 B 产生的图片/文件发回微信。

### 15.2 已定决策

| ID | 决策 |
|---|---|
| W1 | 角色：A 是网关（微信绑定、常驻），B 是工作机；微信只展示在线设备（离线设备不可选） |
| W2 | 范围：文本对话 + 设备/工作区/会话选择 + 审批/提问 + 新建会话 + B 的图片/文件回传 |
| W3 | 会话目录：设备上线时枚举最近 30 条会话建轻量桩，标题取 B 的 `session/title`，历史按需拉取 |
| W4 | 单一 bundle，**不加角色开关**：B 上也会出现微信页，未扫码时通道不启动 |
| W5 | 产物回传：B 侧注册 `wechat_send_attachment` 工具经桥送到 A 发送；微信 `/send <路径>` 作为兜底 |
| W6 | 上游维护：vendor 上游快照（commit `7b7666d`，MIT），改动记录在 `vendor/dsh-wechat-channel/UPSTREAM.md` |
| W7 | 安全：**不加工作区白名单**（用户明确选择）。风险：微信账号被盗/被他人使用 = 可在 B 上执行命令、读写工作区 |
| W8 | 里程碑：M3.0 合并与兼容 → M3.1 设备维度 → M3.2 审批与产物 |
| W9 | 微信不再有独立标签页：设备页内只保留「扫码连接 + 连接状态」一行，其余微信 Web UI 移除（审批走微信命令） |

### 15.3 架构

- A 运行合并后的 bundle：设备桥 + 微信通道（vendored）；
- 微信侧的目录从"本机工作区"扩展为"在线设备 → 工作区 → 最近 30 会话"；远程会话通过设备桥的镜像/转发链路执行；
- B 只运行设备桥；B 的 agent 没有微信工具，产物由 B 侧工具代理回 A 发送；
- 会话标题、审批、附件都复用 DSH 原生语义。

### 15.4 里程碑

| 里程碑 | 范围 | 出口标准 |
|---|---|---|
| **M3.0 合并与兼容** | vendor 源码并入仓库、适配 0.2.2-rc.5、A 上扫码与本地文本对话 | 扫码成功；发一条消息得到回复；网页微信页正常 |
| **M3.1 设备维度** | 微信目录加入在线设备；工作区/最近 30 会话；新建会话落 B | 微信里选 B 的工作区与会话并发消息，B 上执行 |
| **M3.2 审批与产物** | 审批/提问在微信可答；`wechat_send_attachment` 经桥回传 | B 产出 png/docx 能在微信收到；审批可同意/拒绝 |

### 15.5 风险

- 个人微信（iLink）自动化存在封号与合规风险；
- 微信账号被他人使用等同于 B 的远程代码执行（无白名单，已接受）；
- 上游面向 0.2.1-rc.2，移植到 0.2.2-rc.5 需要逐项适配 `sessionController`、附件、工具注册；
- 合并 TS(上游) 与 JS(本插件) 需要一次构建管线整合。


1. 建 monorepo 与三个包骨架，复用官方 bundle 模板，确认 Desktop 能加载 host + client 两半。
2. 验证 R4（自造 assistant-stream 是否被认可）与 R1（注册顺序）——两个最小实验，决定 M1 是否成立。
3. 实现 handshake + Tailscale 发现 + 设备页只读卡片。
4. 配对流程与 token 存储、撤销。
5. 通过后进入 M1 会话镜像。

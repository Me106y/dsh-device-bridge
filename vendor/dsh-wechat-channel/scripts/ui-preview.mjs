// Isolated, explicitly labelled browser fixture. Never registers in the DSH plugin.
import { build } from "esbuild";
import http from "node:http";
import QRCode from "qrcode";
const port = Number(process.env.UI_PREVIEW_PORT || 4398);
const { outputFiles } = await build({
  stdin: {
    contents: `import React from 'react'; import { createRoot } from 'react-dom/client'; import {WechatPage} from './src/client/index.tsx'; createRoot(document.getElementById('root')).render(React.createElement(WechatPage, {openSession: (id) => console.log('open', id)}));`,
    resolveDir: process.cwd(),
    loader: "tsx",
  },
  bundle: true,
  write: false,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
});
const now = Date.now();
const qrDataUrl = await QRCode.toDataURL("https://example.com/wechat-login", {
  margin: 1,
  width: 440,
});
const demoShot = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300">
<rect width="480" height="300" rx="18" fill="#f3f5f4"/>
<rect x="20" y="20" width="440" height="260" rx="14" fill="#ffffff" stroke="#dde3e0"/>
<rect x="44" y="44" width="120" height="14" rx="7" fill="#167956" opacity=".85"/>
<rect x="44" y="72" width="240" height="9" rx="4.5" fill="#d8dedb"/>
<rect x="44" y="88" width="190" height="9" rx="4.5" fill="#e4e9e6"/>
<rect x="44" y="122" width="170" height="118" rx="10" fill="#e9f4ee"/>
<rect x="228" y="122" width="188" height="54" rx="10" fill="#f2f4f3"/>
<rect x="228" y="186" width="188" height="54" rx="10" fill="#f2f4f3"/>
<circle cx="398" cy="58" r="6" fill="#07c160"/>
<text x="44" y="266" fill="#8a9691" font-family="system-ui" font-size="12">mock screenshot · isolated fixture</text>
</svg>`;

const catalog = {
  workspaces: [
    {
      workspaceId: "w1",
      title: "dsh-wechat-channel",
      path: "/Users/you/Desktop/dsh-wechat-channel",
      available: true,
      total: 3,
      sessions: [
        {
          sessionId: "demo-session",
          title: "微信通道独立页面",
          cwd: "/Users/you/Desktop/dsh-wechat-channel",
          updatedAt: now - 12 * 60000,
          running: false,
          blank: false,
          current: true,
        },
        {
          sessionId: "demo-session-2",
          title: "修复登录态过期判断",
          cwd: "/Users/you/Desktop/dsh-wechat-channel",
          updatedAt: now - 3 * 3600000,
          running: false,
          blank: false,
          current: false,
        },
        {
          sessionId: "demo-session-3",
          title: "消息队列重试策略",
          cwd: "/Users/you/Desktop/dsh-wechat-channel",
          updatedAt: now - 26 * 3600000,
          running: true,
          blank: false,
          current: false,
        },
      ],
    },
    {
      workspaceId: "w2",
      title: "dsh-job-ledger",
      path: "/Users/you/Desktop/dsh-job-ledger",
      available: true,
      total: 1,
      sessions: [
        {
          sessionId: "demo-session-4",
          title: "周报整理",
          cwd: "/Users/you/Desktop/dsh-job-ledger",
          updatedAt: now - 2 * 86400000,
          running: false,
          blank: false,
          current: false,
        },
      ],
    },
  ],
  other: {
    workspaceId: null,
    title: "其他会话",
    available: false,
    total: 1,
    sessions: [
      {
        sessionId: "demo-session-5",
        title: "临时排查",
        cwd: "/tmp",
        updatedAt: now - 5 * 86400000,
        running: false,
        blank: false,
        current: false,
      },
    ],
  },
  selection: {
    workspaceId: "w1",
    sessionId: "demo-session",
    cwd: "/Users/you/Desktop/dsh-wechat-channel",
    revision: 3,
    updatedAt: now - 12 * 60000,
    source: "wechat",
  },
  waiting: 0,
  updatedAt: now,
};
const messages = [
  {
    id: "demo-1",
    direction: "in",
    text: "请看一下这张图片和需求文件，帮我整理实现方案。",
    state: "completed",
    createdAt: now - 60000,
    sessionId: "demo-session",
    sessionTitle: "微信通道独立页面",
    attachments: [
      {
        id: "demo-image",
        name: "界面截图.svg",
        mime: "image/svg+xml",
        size: 4120,
      },
      { id: "demo-file", name: "需求说明.txt", mime: "text/plain", size: 2080 },
    ],
  },
  {
    id: "demo-2",
    direction: "out",
    text: "已完成分析，设计方案已保存。\n我建议先打通文本链路，再验证附件传输与断线恢复。",
    state: "sent",
    createdAt: now - 55000,
    sessionId: "demo-session",
    sessionTitle: "微信通道独立页面",
    attachments: [],
  },
  {
    id: "demo-3",
    direction: "out",
    text: "仍在处理，已进行 3 分钟…\n当前：正在读文件 service.ts",
    state: "sent",
    createdAt: now - 40000,
    sessionId: "demo-session",
    sessionTitle: "微信通道独立页面",
    source: "progress:demo:demo-3:1",
    attachments: [],
  },
  {
    id: "demo-4",
    direction: "out",
    text: "这是投递状态不确定的测试消息。",
    state: "uncertain",
    error: "DELIVERY_UNCERTAIN",
    createdAt: now - 30000,
    sessionId: "demo-session",
    sessionTitle: "微信通道独立页面",
    attachments: [],
  },
  {
    id: "demo-5",
    direction: "in",
    text: "这是附件准备失败的测试消息。",
    state: "failed",
    error: "ATTACHMENT_DOWNLOAD_FAILED",
    createdAt: now - 20000,
    sessionId: "demo-session-2",
    sessionTitle: "修复登录态过期判断",
    attachments: [],
  },
  {
    id: "demo-6",
    direction: "in",
    text: "这条消息还在等待选择工作区。",
    state: "waiting_selection",
    createdAt: now - 10000,
    attachments: [],
  },
];
const interactions = [
  {
    id: "approval-1",
    kind: "approval",
    description: "测试审批：允许更新项目内的 README.md？",
    state: "pending",
    sessionId: "demo-session",
    sessionTitle: "微信通道独立页面",
    expiresAt: now + 4 * 60000,
  },
  {
    id: "question-1",
    kind: "question",
    description: "这份报告使用中文还是英文？",
    state: "pending",
    sessionId: "demo-session-2",
    sessionTitle: "修复登录态过期判断",
    expiresAt: now + 3600000,
  },
];
let bound = true;
let connection = "connected";
let autoStart = true;
http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    res.setHeader("Cache-Control", "no-store");
    const json = (value) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(value));
    };
    if (url.pathname === "/") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(
        '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>微信通道 · 隔离测试数据</title><style>html,body,#root{height:100%;margin:0}body{background:#fbfbfa;color:#242424;--dsw-font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;--dsw-font-family-code:ui-monospace,SFMono-Regular,Menlo,monospace;--dsw-alias-bg-base:#fbfbfa;--dsw-alias-bg-layer-1:#fff;--dsw-alias-label-primary:#242424;--dsw-alias-label-secondary:#555;--dsw-alias-label-tertiary:#777;--dsw-alias-label-caption:#999;--dsw-alias-label-primary-inverted:#fff;--dsw-alias-border-l3:rgba(0,0,0,.12);--dsw-alias-interactive-bg-hover:rgba(0,0,0,.05);--dsw-alias-state-business-primary:#167956;--dsw-alias-state-error-primary:#c74539;--dsw-alias-state-warning-primary:#b58215;--dsw-focus-ring-color:#167956}@media (prefers-color-scheme:dark){body{background:#191919;color:#eee;--dsw-alias-bg-base:#191919;--dsw-alias-bg-layer-1:#1f1f1f;--dsw-alias-label-primary:#eee;--dsw-alias-label-secondary:#bbb;--dsw-alias-label-tertiary:#999;--dsw-alias-label-caption:#777;--dsw-alias-border-l3:rgba(255,255,255,.16);--dsw-alias-interactive-bg-hover:rgba(255,255,255,.08)}}#fixture{position:fixed;right:12px;bottom:12px;z-index:99;background:#f6df9d;color:#5a4615;border-radius:8px;padding:6px 10px;font:12px system-ui}</style><body><div id="root"></div><div id="fixture">隔离测试数据 · 未连接微信或 DSH</div><script src="/client.js"></script></body></html>',
      );
    }
    if (url.pathname === "/client.js") {
      res.setHeader("Content-Type", "text/javascript");
      return res.end(outputFiles[0].text);
    }
    const path = url.pathname.replace("/dsh-wechat-channel/api", "");
    if (req.method === "POST") {
      let raw = "";
      for await (const part of req) raw += part;
      const body = raw ? JSON.parse(raw) : {};
      if (path === "/unbind") bound = false;
      if (path === "/pairing/start") bound = false;
      if (path === "/pairing/confirm") bound = true;
      if (path === "/selection/reset") {
        catalog.selection = null;
        catalog.waiting = 0;
        messages.forEach((m) => {
          if (m.state === "waiting_selection") m.state = "cancelled";
        });
      }
      if (path === "/settings/autoStart") autoStart = body.autoStart === true;
      if (path.startsWith("/connection/"))
        connection = path.endsWith("/stop") ? "stopped" : "connected";
      if (path.startsWith("/interactions/")) {
        const item = interactions.find((i) => path.includes(i.id));
        if (item) item.state = "resolved";
      }
      if (path.startsWith("/deliveries/")) {
        const item = messages.find((i) => path.includes(i.id));
        if (item) {
          item.state = "sent";
          delete item.error;
        }
      }
      if (path.startsWith("/messages/")) {
        const item = messages.find((i) => path.includes(i.id));
        if (item) {
          item.state = path.endsWith("/cancel") ? "cancelled" : "queued";
          delete item.error;
        }
      }
      console.log("Fixture command", path, body);
      return json({ ok: true });
    }
    if (path === "/status")
      return json({
        connection,
        ownerId: bound ? "demo-owner-1a2b3c4d" : undefined,
        dataDir: "/Users/you/.dsh/plugins/wechat-channel",
        autoStart,
        pairing: bound
          ? undefined
          : {
              status: "scanned",
              ownerId: "demo-owner-1a2b3c4d",
              qrDataUrl,
            },
        selection: catalog.selection,
        binding: catalog.selection
          ? {
              sessionId: catalog.selection.sessionId,
              revision: catalog.selection.revision,
            }
          : undefined,
        waiting: catalog.waiting,
        running: 1,
        counts: { completed: 2, sent: 3, failed: 1, uncertain: 1 },
      });
    if (path === "/catalog") return json(catalog);
    if (path === "/sessions")
      return json({
        items: catalog.workspaces.flatMap((workspace) => workspace.sessions),
      });
    if (path === "/messages") {
      const sessionId = url.searchParams.get("sessionId");
      const problem = url.searchParams.get("problem") === "1";
      return json({
        items: messages.filter(
          (message) =>
            (!sessionId || message.sessionId === sessionId) &&
            (!problem ||
              ["failed", "uncertain", "retry_wait", "waiting_context"].includes(
                message.state,
              )),
        ),
      });
    }
    if (path === "/interactions")
      return json({ items: interactions.filter((i) => i.state === "pending") });
    if (path === "/attachments/demo-image") {
      res.setHeader("Content-Type", "image/svg+xml");
      return res.end(demoShot);
    }
    if (path === "/attachments/demo-file") {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      return res.end("这是用于界面测试的附件，不包含真实项目数据。");
    }
    res.statusCode = 404;
    json({ error: { code: "NOT_FOUND", message: "未知测试接口" } });
  })
  .listen(port, "127.0.0.1", () =>
    console.log(`Isolated fixture: http://127.0.0.1:${port}`),
  );

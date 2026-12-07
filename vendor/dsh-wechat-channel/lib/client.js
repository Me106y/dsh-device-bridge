window.__ModuleLoader__.load({id:"dsh-wechat-channel",factory:function(require){var module={exports:{}};var exports=module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.tsx
var index_exports = {};
__export(index_exports, {
  WechatPage: () => WechatPage,
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var import_react = require("react");

// src/client/api.ts
var API_BASE = "/dsh-wechat-channel/api";
async function request(path, body) {
  const signal = AbortSignal.timeout(
    path === "/pairing/start" && body !== void 0 ? 65e3 : 15e3
  );
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      signal,
      method: body === void 0 ? "GET" : "POST",
      credentials: "same-origin",
      headers: body === void 0 ? { Accept: "application/json" } : {
        Accept: "application/json",
        "Content-Type": "application/json",
        "x-dsh-wechat-channel": "1"
      },
      ...body === void 0 ? {} : { body: JSON.stringify(body) }
    });
    if (response.status === 401)
      throw new Error(
        "DSH \u767B\u5F55\u5DF2\u5931\u6548\uFF0C\u8BF7\u4F7F\u7528\u672C\u6B21\u542F\u52A8\u65F6\u63D0\u4F9B\u7684\u94FE\u63A5\u91CD\u65B0\u6253\u5F00 DSH\u3002"
      );
    const result = await response.json();
    if (!response.ok)
      throw new Error(
        result?.error?.message ?? result?.error ?? `\u8BF7\u6C42\u5931\u8D25 (${response.status})`
      );
    return result;
  } catch (error) {
    if (signal.aborted || error instanceof Error && error.name === "TimeoutError")
      throw new Error(
        body === void 0 ? "\u8BFB\u53D6 DSH \u901A\u9053\u8BB0\u5F55\u8D85\u65F6\uFF0C\u8BF7\u68C0\u67E5 DSH \u662F\u5426\u4ECD\u5728\u8FD0\u884C\u3002" : "\u7B49\u5F85 DSH \u64CD\u4F5C\u7ED3\u679C\u8D85\u65F6\uFF0C\u64CD\u4F5C\u53EF\u80FD\u4ECD\u5728\u5904\u7406\u4E2D\uFF0C\u8BF7\u5148\u5237\u65B0\u72B6\u6001\u518D\u51B3\u5B9A\u662F\u5426\u91CD\u8BD5\u3002"
      );
    if (error instanceof TypeError)
      throw new Error(
        "\u65E0\u6CD5\u8FDE\u63A5 DSH\uFF0C\u8BF7\u68C0\u67E5 DSH \u662F\u5426\u4ECD\u5728\u8FD0\u884C\uFF0C\u4EE5\u53CA\u6D4F\u89C8\u5668\u662F\u5426\u62E6\u622A\u4E86\u672C\u673A\u8BF7\u6C42\u3002"
      );
    if (error instanceof SyntaxError)
      throw new Error("DSH \u8FD4\u56DE\u4E86\u65E0\u6CD5\u8BFB\u53D6\u7684\u54CD\u5E94\uFF0C\u8BF7\u5237\u65B0\u72B6\u6001\u540E\u91CD\u8BD5\u3002");
    throw error;
  }
}
var attachmentUrl = (id) => `${API_BASE}/attachments/${encodeURIComponent(id)}`;
function formatSize(bytes) {
  if (bytes === void 0) return "";
  return bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
}
function relativeTime(at) {
  if (!at) return "\u2014";
  const diff = Math.max(0, Date.now() - at);
  if (diff < 6e4) return "\u521A\u521A";
  if (diff < 36e5) return `${Math.floor(diff / 6e4)} \u5206\u949F\u524D`;
  if (diff < 864e5) return `${Math.floor(diff / 36e5)} \u5C0F\u65F6\u524D`;
  if (diff < 1728e5) return "\u6628\u5929";
  if (diff < 7 * 864e5) return `${Math.floor(diff / 864e5)} \u5929\u524D`;
  return new Date(at).toLocaleDateString("zh-CN");
}
var labels = {
  reconnecting: "\u6B63\u5728\u91CD\u65B0\u8FDE\u63A5",
  auth_required: "\u767B\u5F55\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u626B\u7801",
  unbound: "\u5C1A\u672A\u7ED1\u5B9A",
  wait: "\u7B49\u5F85\u626B\u7801",
  scaned: "\u5DF2\u626B\u7801\uFF0C\u7B49\u5F85\u624B\u673A\u786E\u8BA4",
  confirmed: "\u5FAE\u4FE1\u767B\u5F55\u5DF2\u786E\u8BA4",
  need_verifycode: "\u9700\u8981\u5FAE\u4FE1\u9A8C\u8BC1",
  verify_code_blocked: "\u5FAE\u4FE1\u9A8C\u8BC1\u6682\u4E0D\u53EF\u7528",
  connected: "\u5DF2\u8FDE\u63A5",
  online: "\u5728\u7EBF",
  idle: "\u672A\u542F\u52A8",
  stopped: "\u5DF2\u505C\u6B62",
  connecting: "\u8FDE\u63A5\u4E2D",
  disconnected: "\u5DF2\u65AD\u5F00",
  pairing: "\u7B49\u5F85\u626B\u7801",
  expired: "\u5DF2\u8FC7\u671F",
  pending: "\u5F85\u5904\u7406",
  preparing: "\u5904\u7406\u9644\u4EF6\u4E2D",
  ready: "\u51C6\u5907\u63D0\u4EA4",
  accepted: "\u5DF2\u63A5\u53D7",
  cancelled: "\u5DF2\u53D6\u6D88",
  sending: "\u53D1\u9001\u4E2D",
  retry_wait: "\u7B49\u5F85\u91CD\u8BD5",
  waiting_context: "\u7B49\u5F85\u65B0\u7684\u5FAE\u4FE1\u6D88\u606F",
  waiting_selection: "\u7B49\u5F85\u9009\u62E9\u4F1A\u8BDD",
  received: "\u5DF2\u63A5\u6536",
  queued: "\u5DF2\u6392\u961F",
  submitted: "\u5DF2\u63D0\u4EA4",
  running: "\u6267\u884C\u4E2D",
  completed: "\u6267\u884C\u5B8C\u6210",
  sent: "\u5FAE\u4FE1\u63A5\u53E3\u5DF2\u63A5\u53D7",
  failed: "\u5931\u8D25",
  uncertain: "\u5F85\u6838\u5BF9",
  awaiting_context: "\u7B49\u5F85\u65B0\u7684\u5FAE\u4FE1\u6D88\u606F",
  rejected: "\u5DF2\u62D2\u7EDD",
  resolved: "\u5DF2\u5904\u7406"
};
var statusLabel = (value) => labels[value] ?? value;
var errors = {
  DELIVERY_UNCERTAIN: "\u53D1\u9001\u7ED3\u679C\u5F85\u6838\u5BF9\uFF0C\u8BF7\u5148\u786E\u8BA4\u5FAE\u4FE1\u662F\u5426\u6536\u5230",
  SUBMISSION_UNCERTAIN: "\u6267\u884C\u72B6\u6001\u5F85\u6838\u5BF9\uFF0C\u8BF7\u5148\u5728 DSH \u67E5\u770B",
  DSH_EXECUTION_FAILED: "\u4EFB\u52A1\u6267\u884C\u5931\u8D25",
  ATTACHMENT_DOWNLOAD_FAILED: "\u9644\u4EF6\u4E0B\u8F7D\u5931\u8D25\uFF0C\u53EF\u91CD\u8BD5\u6216\u53D6\u6D88",
  ATTACHMENT_CORRUPT: "\u9644\u4EF6\u5DF2\u635F\u574F\uFF0C\u65E0\u6CD5\u8BFB\u53D6",
  SESSION_UNAVAILABLE: "\u4F1A\u8BDD\u4E0D\u53EF\u7528\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9",
  UNSTABLE_MESSAGE_ID: "\u5FAE\u4FE1\u6D88\u606F ID \u4E0D\u7A33\u5B9A\uFF0C\u672A\u6267\u884C",
  UNSUPPORTED_MESSAGE: "\u4E0D\u652F\u6301\u7684\u6D88\u606F\u7C7B\u578B",
  EMPTY_MESSAGE: "\u6D88\u606F\u4E3A\u7A7A",
  INTERACTION_EXPIRED: "\u786E\u8BA4\u8BF7\u6C42\u5DF2\u5931\u6548",
  ANSWER_IN_DSH_REQUIRED: "\u6B64\u95EE\u9898\u5305\u542B\u591A\u4E2A\u5B57\u6BB5\uFF0C\u8BF7\u5728 DSH \u56DE\u7B54",
  DSH_INCOMPATIBLE: "\u5F53\u524D DSH \u7248\u672C\u4E0D\u517C\u5BB9",
  DSH_RENAME_UNAVAILABLE: "\u5F53\u524D DSH \u4E0D\u652F\u6301\u91CD\u547D\u540D",
  DSH_HISTORY_UNAVAILABLE: "\u5F53\u524D DSH \u4E0D\u652F\u6301\u8BFB\u53D6\u5386\u53F2",
  DSH_CREATE_UNAVAILABLE: "\u5F53\u524D DSH \u4E0D\u652F\u6301\u65B0\u5EFA\u4F1A\u8BDD"
};
var errorLabel = (value) => value ? errors[value] ?? labels[value] ?? value : "";

// src/client/index.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var inject = ["slots", "sessions", "layout"];
function apply(ctx, config = {}) {
  const openPage = () => {
    ctx.layout?.selectPanel("wechat");
  };
  const openSession = (id) => {
    ctx.sessions.open(id);
    ctx.layout?.selectPanel(null);
  };
  const Page = () => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(WechatPage, { openSession });
  const Settings = ({ close }) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    SettingsCard,
    {
      onOpen: () => {
        openPage();
        close?.();
      }
    }
  );
  ctx.slots.inject(
    "main",
    () => ctx.slots.register({ name: "main", key: "wechat" }, Page)
  );
  if (!config.embedInWorkbench) {
    ctx.slots.inject(
      "sidebar.panellist",
      () => ctx.slots.register(
        {
          name: "sidebar.panellist",
          id: "wechat",
          order: 20,
          label: () => "\u5FAE\u4FE1"
        },
        ChatGlyph
      )
    );
  }
  ctx.slots.inject(
    "settings.section",
    () => ctx.slots.register(
      {
        name: "settings.section",
        id: "wechat",
        order: 80,
        label: () => "\u5FAE\u4FE1"
      },
      Settings
    )
  );
}
var ChatGlyph = () => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
  "svg",
  {
    width: "18",
    height: "18",
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": "true",
    children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "path",
        {
          d: "M5.5 5.5h10.2a2.3 2.3 0 0 1 2.3 2.3v6.5a2.3 2.3 0 0 1-2.3 2.3h-4.1l-4.2 3v-3H5.5a2.3 2.3 0 0 1-2.3-2.3v-4.2",
          stroke: "currentColor",
          strokeWidth: "1.5",
          strokeLinecap: "round",
          strokeLinejoin: "round"
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "8.2", cy: "10.6", r: "1", fill: "currentColor" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "12", cy: "10.6", r: "1", fill: "currentColor" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: "15.8", cy: "10.6", r: "1", fill: "currentColor" })
    ]
  }
);
var ArrowIn = () => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
  "svg",
  {
    width: "14",
    height: "14",
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": "true",
    children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "path",
      {
        d: "M19 12H5m5-5-5 5 5 5",
        stroke: "currentColor",
        strokeWidth: "1.6",
        strokeLinecap: "round",
        strokeLinejoin: "round"
      }
    )
  }
);
var ArrowOut = () => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
  "svg",
  {
    width: "14",
    height: "14",
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": "true",
    children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "path",
      {
        d: "M5 12h14m-5-5 5 5-5 5",
        stroke: "currentColor",
        strokeWidth: "1.6",
        strokeLinecap: "round",
        strokeLinejoin: "round"
      }
    )
  }
);
var ShieldGlyph = () => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
  "svg",
  {
    width: "16",
    height: "16",
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": "true",
    children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "path",
        {
          d: "M12 3.5 5 6v5.3c0 4.2 2.8 7.4 7 9.2 4.2-1.8 7-5 7-9.2V6l-7-2.5Z",
          stroke: "currentColor",
          strokeWidth: "1.5",
          strokeLinejoin: "round"
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "path",
        {
          d: "m9 12 2 2 4-4",
          stroke: "currentColor",
          strokeWidth: "1.5",
          strokeLinecap: "round",
          strokeLinejoin: "round"
        }
      )
    ]
  }
);
var LinkGlyph = () => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
  "svg",
  {
    width: "14",
    height: "14",
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": "true",
    children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "path",
      {
        d: "M10.5 13.5 13.5 10.5M8.8 16.2l-1 1a3.5 3.5 0 0 1-5-5l3-3a3.5 3.5 0 0 1 5 0M15.2 7.8l1-1a3.5 3.5 0 0 1 5 5l-3 3a3.5 3.5 0 0 1-5 0",
        stroke: "currentColor",
        strokeWidth: "1.6",
        strokeLinecap: "round"
      }
    )
  }
);
var CopyGlyph = () => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
  "svg",
  {
    width: "14",
    height: "14",
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": "true",
    children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "rect",
        {
          x: "8",
          y: "8",
          width: "11",
          height: "11",
          rx: "2",
          stroke: "currentColor",
          strokeWidth: "1.5"
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "path",
        {
          d: "M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2",
          stroke: "currentColor",
          strokeWidth: "1.5"
        }
      )
    ]
  }
);
var chipTone = (state) => {
  if (["failed", "uncertain", "retry_wait"].includes(state)) return "bad";
  if (["accepted", "running", "preparing", "sending"].includes(state))
    return "busy";
  if (["completed", "sent", "ready"].includes(state)) return "ok";
  if (state === "waiting_selection") return "warn";
  return "muted";
};
var maskId = (value) => {
  if (!value) return "\u5FAE\u4FE1\u7528\u6237";
  if (value.length <= 8) return value;
  return `${value.slice(0, 4)}\u2026${value.slice(-4)}`;
};
var statusTone = (status) => {
  if (!status?.ownerId) return "muted";
  if (status.connection === "connected") return "ok";
  if (status.connection === "reconnecting") return "warn";
  if (status.connection === "auth_required") return "bad";
  return "muted";
};
var connectionText = (status) => {
  if (!status) return "\u8BFB\u53D6\u72B6\u6001\u4E2D";
  if (!status.ownerId) return status.pairing ? "\u7B49\u5F85\u626B\u7801" : "\u672A\u8FDE\u63A5";
  return statusLabel(status.connection);
};
var findSelection = (catalog, selection) => {
  if (!catalog || !selection) return null;
  const groups = [
    ...catalog.workspaces,
    ...catalog.other ? [catalog.other] : []
  ];
  for (const group of groups) {
    const session = group.sessions.find(
      (item) => item.sessionId === selection.sessionId
    );
    if (session) return { group, session };
  }
  return null;
};
var groupByDay = (items) => {
  const groups = [];
  const today = (/* @__PURE__ */ new Date()).toDateString();
  const yesterday = new Date(Date.now() - 864e5).toDateString();
  for (const item of items) {
    const date = new Date(item.createdAt);
    const key = date.toDateString();
    let group = groups.find((entry) => entry.key === key);
    if (!group) {
      group = {
        key,
        label: key === today ? "\u4ECA\u5929" : key === yesterday ? "\u6628\u5929" : date.toLocaleDateString("zh-CN", {
          month: "long",
          day: "numeric"
        }),
        items: []
      };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
};
function useChannelStatus(interval = 5e3) {
  const [status, setStatus] = (0, import_react.useState)();
  const [catalog, setCatalog] = (0, import_react.useState)();
  const [error, setError] = (0, import_react.useState)("");
  (0, import_react.useEffect)(() => {
    let alive = true;
    let timer;
    const poll = async () => {
      try {
        const [nextStatus, nextCatalog] = await Promise.all([
          request("/status"),
          request("/catalog")
        ]);
        if (!alive) return;
        setStatus(nextStatus);
        setCatalog(nextCatalog);
        setError("");
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      }
      if (alive) timer = setTimeout(() => void poll(), interval);
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [interval]);
  return { status, catalog, error };
}
function SettingsCard({ onOpen }) {
  const { status, catalog } = useChannelStatus(5e3);
  const found = findSelection(catalog, status?.selection);
  const detail = !status?.ownerId ? "\u5C1A\u672A\u8FDE\u63A5\u5FAE\u4FE1" : found ? `${found.group.title} \u203A ${found.session.title}` : "\u5DF2\u8FDE\u63A5 \xB7 \u7B49\u5F85\u5FAE\u4FE1\u7AEF\u9009\u62E9\u4F1A\u8BDD";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-settings-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("style", { children: css }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-settings-mark", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ChatGlyph, {}) }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-settings-text", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u5FAE\u4FE1" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: detail })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "span",
      {
        className: `wcp-dot wcp-dot-${statusTone(status)}`,
        "aria-hidden": "true"
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "wcp-btn wcp-btn-small", onClick: onOpen, children: "\u6253\u5F00\u5FAE\u4FE1\u901A\u9053" })
  ] });
}
function WechatPage({
  openSession
}) {
  const [status, setStatus] = (0, import_react.useState)();
  const [catalog, setCatalog] = (0, import_react.useState)();
  const [page, setPage] = (0, import_react.useState)({ items: [] });
  const [interactions, setInteractions] = (0, import_react.useState)([]);
  const [filter, setFilter] = (0, import_react.useState)("all");
  const [busy, setBusy] = (0, import_react.useState)(false);
  const [error, setError] = (0, import_react.useState)("");
  const [notice, setNotice] = (0, import_react.useState)("");
  const [expanded, setExpanded] = (0, import_react.useState)({});
  const [answers, setAnswers] = (0, import_react.useState)({});
  const [confirm, setConfirm] = (0, import_react.useState)();
  const loadedMore = (0, import_react.useRef)(false);
  const alive = (0, import_react.useRef)(true);
  const selectionId = status?.selection?.sessionId;
  const messagePath = (0, import_react.useCallback)(
    (before) => {
      const query = new URLSearchParams();
      if (filter === "current" && selectionId)
        query.set("sessionId", selectionId);
      if (filter === "problem") query.set("problem", "1");
      if (before) query.set("before", String(before));
      return `/messages?${query.toString()}`;
    },
    [filter, selectionId]
  );
  const refresh = (0, import_react.useCallback)(async () => {
    try {
      const [nextStatus, nextCatalog, nextInteractions, nextPage] = await Promise.all([
        request("/status"),
        request("/catalog"),
        request("/interactions"),
        filter === "current" && !selectionId ? Promise.resolve({ items: [] }) : request(messagePath())
      ]);
      if (!alive.current) return;
      setStatus(nextStatus);
      setCatalog(nextCatalog);
      setInteractions(nextInteractions.items);
      setPage((previous) => {
        if (!loadedMore.current) return nextPage;
        const merged = [
          ...nextPage.items,
          ...previous.items.filter(
            (item) => !nextPage.items.some((next) => next.id === item.id)
          )
        ];
        return { items: merged, nextCursor: previous.nextCursor };
      });
      setError("");
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, [filter, messagePath, selectionId]);
  (0, import_react.useEffect)(() => {
    alive.current = true;
    loadedMore.current = false;
    setPage({ items: [] });
    let timer;
    let disposed = false;
    const poll = async () => {
      if (disposed) return;
      await refresh();
      if (!disposed) timer = setTimeout(() => void poll(), 3e3);
    };
    void poll();
    return () => {
      disposed = true;
      alive.current = false;
      clearTimeout(timer);
    };
  }, [refresh]);
  const act = async (path, body = {}, success = "\u64CD\u4F5C\u5DF2\u63D0\u4EA4") => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await request(path, body);
      setNotice(success);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  const loadMore = async () => {
    if (!page.nextCursor) return;
    setBusy(true);
    try {
      const next = await request(messagePath(page.nextCursor));
      if (!alive.current) return;
      loadedMore.current = true;
      setPage((previous) => ({
        items: [
          ...previous.items,
          ...next.items.filter(
            (item) => !previous.items.some((old) => old.id === item.id)
          )
        ],
        nextCursor: next.nextCursor
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };
  (0, import_react.useEffect)(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5e3);
    return () => clearTimeout(timer);
  }, [notice]);
  const found = findSelection(catalog, status?.selection);
  const selection = status?.selection;
  const groups = (0, import_react.useMemo)(() => groupByDay(page.items), [page.items]);
  const pendingCount = interactions.length;
  const waiting = status?.waiting ?? 0;
  const primary = () => {
    if (!status) return null;
    if (!status.ownerId) {
      return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          className: "wcp-btn wcp-btn-primary",
          disabled: busy,
          onClick: () => void act("/pairing/start", {}, "\u5DF2\u751F\u6210\u4E8C\u7EF4\u7801"),
          children: "\u626B\u7801\u8FDE\u63A5\u5FAE\u4FE1"
        }
      );
    }
    if (status.connection === "connected" || status.connection === "reconnecting" || status.connection === "connecting") {
      return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          className: "wcp-btn",
          disabled: busy,
          onClick: () => void act("/connection/stop", {}, "\u5DF2\u65AD\u5F00\u8FDE\u63A5"),
          children: "\u65AD\u5F00\u8FDE\u63A5"
        }
      );
    }
    if (status.connection === "auth_required") {
      return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          className: "wcp-btn wcp-btn-primary",
          disabled: busy,
          onClick: () => void act("/pairing/start", {}, "\u5DF2\u751F\u6210\u4E8C\u7EF4\u7801"),
          children: "\u91CD\u65B0\u626B\u7801"
        }
      );
    }
    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "button",
      {
        className: "wcp-btn wcp-btn-primary",
        disabled: busy,
        onClick: () => void act("/connection/start", {}, "\u6B63\u5728\u8FDE\u63A5"),
        children: "\u91CD\u65B0\u8FDE\u63A5"
      }
    );
  };
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "wcp-page", "aria-label": "\u5FAE\u4FE1\u901A\u9053", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("style", { children: css }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", { className: "wcp-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", { children: "\u5FAE\u4FE1\u901A\u9053" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: "\u7528\u4E2A\u4EBA\u5FAE\u4FE1\u7EE7\u7EED\u4F7F\u7528\u8FD9\u53F0\u7535\u8111\u4E0A\u7684 DSH" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-head-actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: `wcp-pill wcp-pill-${statusTone(status)}`, children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("i", { className: "wcp-dot", "aria-hidden": "true" }),
          connectionText(status)
        ] }),
        primary()
      ] })
    ] }),
    (error || notice) && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "div",
      {
        className: error ? "wcp-banner wcp-banner-error" : "wcp-banner",
        role: error ? "alert" : "status",
        children: error || notice
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      ConnectionCard,
      {
        status,
        busy,
        act,
        onUnbind: () => setConfirm({ kind: "unbind" })
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      TargetCard,
      {
        status,
        catalog,
        found,
        busy,
        onOpen: () => selection && openSession?.(selection.sessionId),
        onReset: () => setConfirm({ kind: "reset", waiting }),
        onCopy: (value) => {
          void navigator.clipboard.writeText(value).then(() => setNotice("\u5DF2\u590D\u5236")).catch(() => setError("\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u9009\u62E9\u6587\u672C"));
        }
      }
    ),
    pendingCount > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "wcp-section", "aria-label": "\u5F85\u786E\u8BA4", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-section-title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: "\u5F85\u786E\u8BA4" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-count", children: pendingCount })
      ] }),
      interactions.map((item) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        InteractionCard,
        {
          interaction: item,
          busy,
          answer: answers[item.id] ?? "",
          onAnswer: (value) => setAnswers((previous) => ({ ...previous, [item.id]: value })),
          onResolve: (decision, text) => {
            void act(
              `/interactions/${encodeURIComponent(item.id)}/resolve`,
              { decision, ...text ? { text } : {} },
              "\u7B54\u590D\u5DF2\u63D0\u4EA4"
            );
          },
          onOpen: () => item.sessionId && openSession?.(item.sessionId)
        },
        item.id
      ))
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "wcp-section", "aria-label": "\u52A8\u6001", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-section-title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: "\u52A8\u6001" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-segmented", role: "group", "aria-label": "\u6D88\u606F\u7B5B\u9009", children: [
          ["all", "\u5168\u90E8\u4F1A\u8BDD"],
          ["current", "\u5F53\u524D\u4F1A\u8BDD"],
          ["problem", "\u4EC5\u5F02\u5E38"]
        ].map(([id, label]) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            className: filter === id ? "wcp-seg wcp-seg-active" : "wcp-seg",
            "aria-pressed": filter === id,
            onClick: () => setFilter(id),
            children: label
          },
          id
        )) })
      ] }),
      !status && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-empty", children: "\u6B63\u5728\u8BFB\u53D6\u672C\u5730\u901A\u9053\u72B6\u6001\u2026" }),
      status && !page.items.length && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-empty", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-empty-glyph", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ChatGlyph, {}) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u8FD8\u6CA1\u6709\u6D88\u606F" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: filter === "current" ? "\u5F53\u524D\u4F1A\u8BDD\u8FD8\u6CA1\u6709\u5FAE\u4FE1\u6D88\u606F\u3002" : "\u5728\u5FAE\u4FE1\u7ED9 Bot \u53D1\u7B2C\u4E00\u53E5\u8BDD\uFF1B\u53D1 /switch \u9009\u5DE5\u4F5C\u533A\uFF0C/help \u770B\u547D\u4EE4\u3002" })
      ] }),
      groups.map((group) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-day", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-day-label", children: group.label }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-rows", children: group.items.map((message) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          MessageRow,
          {
            message,
            expanded: !!expanded[message.id],
            busy,
            onToggle: () => setExpanded((previous) => ({
              ...previous,
              [message.id]: !previous[message.id]
            })),
            onStop: () => message.sessionId && void act(
              `/sessions/${encodeURIComponent(message.sessionId)}/stop`,
              {},
              "\u5DF2\u8BF7\u6C42\u505C\u6B62"
            ),
            onRetry: () => {
              if (message.direction === "out") {
                if (message.state === "uncertain")
                  setConfirm({ kind: "retry", id: message.id });
                else
                  void act(
                    `/deliveries/${encodeURIComponent(message.id)}/retry`,
                    {},
                    "\u5DF2\u91CD\u65B0\u6392\u961F"
                  );
              } else {
                void act(
                  `/messages/${encodeURIComponent(message.id)}/retry`,
                  {},
                  "\u5DF2\u91CD\u65B0\u6392\u961F"
                );
              }
            },
            onCancel: () => void act(
              `/messages/${encodeURIComponent(message.id)}/cancel`,
              {},
              "\u5DF2\u53D6\u6D88"
            )
          },
          message.id
        )) })
      ] }, group.key)),
      page.nextCursor && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          className: "wcp-btn wcp-more",
          disabled: busy,
          onClick: () => void loadMore(),
          children: "\u52A0\u8F7D\u66F4\u65E9\u8BB0\u5F55"
        }
      )
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "wcp-section wcp-settings", "aria-label": "\u901A\u9053\u8BBE\u7F6E", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-section-title", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: "\u8BBE\u7F6E" }) }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-setting-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u542F\u52A8\u65F6\u81EA\u52A8\u8FDE\u63A5" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: "DSH Host \u91CD\u542F\u540E\u81EA\u52A8\u6062\u590D\u5FAE\u4FE1\u901A\u9053\uFF0C\u4FDD\u7559\u65AD\u5F00\u4E0E\u89E3\u7ED1\u5165\u53E3\u3002" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            className: "wcp-switch",
            role: "switch",
            "aria-checked": status?.autoStart !== false,
            "aria-label": "\u542F\u52A8\u65F6\u81EA\u52A8\u8FDE\u63A5",
            disabled: busy,
            onClick: () => void act(
              "/settings/autoStart",
              { autoStart: status?.autoStart === false },
              status?.autoStart === false ? "\u5DF2\u5F00\u542F\u81EA\u52A8\u8FDE\u63A5" : "\u5DF2\u5173\u95ED\u81EA\u52A8\u8FDE\u63A5"
            ),
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {})
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-setting-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "\u6570\u636E\u76EE\u5F55" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "wcp-mono", children: status?.dataDir ?? "\u8BFB\u53D6\u4E2D\u2026" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            className: "wcp-icon-btn",
            title: "\u590D\u5236\u6570\u636E\u76EE\u5F55",
            "aria-label": "\u590D\u5236\u6570\u636E\u76EE\u5F55",
            disabled: !status?.dataDir,
            onClick: () => {
              if (!status?.dataDir) return;
              void navigator.clipboard.writeText(status.dataDir).then(() => setNotice("\u5DF2\u590D\u5236\u6570\u636E\u76EE\u5F55")).catch(() => setError("\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u624B\u52A8\u9009\u62E9\u6587\u672C"));
            },
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CopyGlyph, {})
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", { className: "wcp-help", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("summary", { children: "\u5FAE\u4FE1\u547D\u4EE4\u901F\u67E5" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", { children: HELP })
      ] })
    ] }),
    confirm && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      ConfirmDialog,
      {
        confirm,
        busy,
        onClose: () => setConfirm(void 0),
        onConfirm: () => {
          const current = confirm;
          setConfirm(void 0);
          if (current.kind === "unbind")
            void act("/unbind", {}, "\u5DF2\u89E3\u7ED1\u5FAE\u4FE1");
          else if (current.kind === "reset")
            void act(
              "/selection/reset",
              { cancelWaiting: true },
              "\u5DF2\u91CD\u7F6E\u5FAE\u4FE1\u7AEF\u9009\u62E9"
            );
          else
            void act(
              `/deliveries/${encodeURIComponent(current.id)}/retry`,
              { allowDuplicate: true },
              "\u5DF2\u91CD\u65B0\u53D1\u9001"
            );
        }
      }
    )
  ] });
}
function ConnectionCard({
  status,
  busy,
  act,
  onUnbind
}) {
  if (!status) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-skeleton wcp-skeleton-line" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-skeleton wcp-skeleton-line short" })
    ] });
  }
  const qr = status.pairing?.qrDataUrl;
  if (!status.ownerId || qr) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-card wcp-connect", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-connect-copy", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: qr ? "\u7528\u5FAE\u4FE1\u626B\u4E00\u626B" : "\u8FDE\u63A5\u4F60\u7684\u5FAE\u4FE1" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: "\u8FDE\u63A5\u540E\u5C31\u80FD\u5728\u624B\u673A\u4E0A\u7EE7\u7EED DSH\u3002\u626B\u7801\u786E\u8BA4\u5373\u81EA\u52A8\u8FDE\u63A5\uFF0C\u4E0D\u9700\u8981\u518D\u9009\u4F1A\u8BDD\u3002" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("ol", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "\u6253\u5F00\u5FAE\u4FE1\uFF0C\u626B\u63CF\u53F3\u4FA7\u4E8C\u7EF4\u7801" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "\u5728\u624B\u673A\u786E\u8BA4\u767B\u5F55" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "\u9875\u9762\u81EA\u52A8\u8FDE\u63A5\uFF0C\u53BB\u5FAE\u4FE1\u53D1\u6D88\u606F\u9009\u62E9\u5DE5\u4F5C\u533A" })
        ] }),
        status.pairing?.status && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { className: "wcp-muted", children: [
          "\u914D\u5BF9\u72B6\u6001\uFF1A",
          statusLabel(status.pairing.status)
        ] }),
        status.candidateOwnerId && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
          "button",
          {
            className: "wcp-btn wcp-btn-primary",
            disabled: busy,
            onClick: () => void act("/pairing/confirm", {}, "\u5DF2\u786E\u8BA4\u672C\u4EBA"),
            children: [
              "\u786E\u8BA4\u662F\u672C\u4EBA\uFF08",
              maskId(status.candidateOwnerId),
              "\uFF09"
            ]
          }
        ),
        !qr && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            className: "wcp-btn wcp-btn-primary",
            disabled: busy,
            onClick: () => void act("/pairing/start", {}, "\u5DF2\u751F\u6210\u4E8C\u7EF4\u7801"),
            children: "\u751F\u6210\u4E8C\u7EF4\u7801"
          }
        ),
        qr && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            className: "wcp-btn",
            disabled: busy,
            onClick: () => void act("/pairing/start", {}, "\u5DF2\u5237\u65B0\u4E8C\u7EF4\u7801"),
            children: "\u5237\u65B0\u4E8C\u7EF4\u7801"
          }
        )
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-qr-wrap", children: qr && /^data:image\/(png|svg\+xml|jpeg);base64,/.test(qr) ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "img",
        {
          className: "wcp-qr",
          src: qr,
          alt: "\u5FAE\u4FE1\u8FDE\u63A5\u4E8C\u7EF4\u7801\uFF0C\u8BF7\u4F7F\u7528\u672C\u4EBA\u7684\u5FAE\u4FE1\u626B\u63CF"
        }
      ) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-qr wcp-qr-empty", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ChatGlyph, {}),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: qr ? "\u4E8C\u7EF4\u7801\u683C\u5F0F\u4E0D\u53EF\u7528" : "\u70B9\u51FB\u751F\u6210\u4E8C\u7EF4\u7801" })
      ] }) })
    ] });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-card wcp-account", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-account-main", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `wcp-avatar wcp-avatar-${statusTone(status)}`, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ChatGlyph, {}) }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-account-line", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: connectionText(status) }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "wcp-muted", children: [
            "\xB7 ",
            maskId(status.ownerId)
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", { className: "wcp-muted", children: [
          status.lastPollAt ? `\u6700\u8FD1\u8F6E\u8BE2 ${relativeTime(status.lastPollAt)}` : "\u5C1A\u672A\u6536\u5230\u8F6E\u8BE2",
          status.autoStart === false ? " \xB7 \u81EA\u52A8\u6062\u590D\u5DF2\u5173\u95ED" : " \xB7 \u81EA\u52A8\u6062\u590D\u5DF2\u5F00\u542F",
          status.running ? ` \xB7 ${status.running} \u6761\u8FD0\u884C\u4E2D` : ""
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-account-actions", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "button",
      {
        className: "wcp-btn wcp-btn-danger",
        disabled: busy,
        onClick: onUnbind,
        children: "\u89E3\u7ED1"
      }
    ) }),
    status.connection === "auth_required" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "wcp-inline-warn", children: "\u5FAE\u4FE1\u767B\u5F55\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u626B\u7801\u3002\u5386\u53F2\u6D88\u606F\u548C\u9009\u62E9\u4F1A\u4FDD\u7559\u3002" }),
    status.connection === "stopped" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "wcp-muted", children: "\u5DF2\u65AD\u5F00\u3002\u8FD0\u884C\u4E2D\u7684 DSH \u4EFB\u52A1\u4E0D\u53D7\u5F71\u54CD\uFF1B\u91CD\u8FDE\u540E\u6309 Outbox \u89C4\u5219\u8865\u53D1\u7ED3\u679C\u3002" })
  ] });
}
function TargetCard({
  status,
  catalog,
  found,
  busy,
  onOpen,
  onReset,
  onCopy
}) {
  const selection = status?.selection;
  const waiting = status?.waiting ?? 0;
  if (!catalog) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-card", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-skeleton wcp-skeleton-line short" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-skeleton wcp-skeleton-line" })
    ] });
  }
  if (!selection) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-card wcp-target-empty", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-eyebrow", children: "\u5F53\u524D\u4F1A\u8BDD" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: "\u7B49\u5F85\u5FAE\u4FE1\u7AEF\u9009\u62E9" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: "\u53BB\u5FAE\u4FE1\u7ED9 Bot \u53D1\u4E00\u53E5\u8BDD\uFF0C\u6309\u63D0\u793A\u9009\u62E9\u5DE5\u4F5C\u533A\uFF1B\u9009\u597D\u540E\u7B49\u5F85\u4E2D\u7684\u6D88\u606F\u4F1A\u81EA\u52A8\u53D1\u9001\u3002" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-target-side", children: [
        waiting > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "wcp-chip wcp-chip-warn", children: [
          waiting,
          " \u6761\u7B49\u5F85\u9009\u62E9"
        ] }),
        status?.picker ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "wcp-muted", children: [
          "\u5FAE\u4FE1\u7AEF\u6B63\u5728\u9009\u62E9",
          status?.picker?.expiresAt ? ` \xB7 ${Math.max(
            1,
            Math.ceil((status.picker.expiresAt - Date.now()) / 6e4)
          )} \u5206\u949F\u540E\u8FC7\u671F` : ""
        ] }) : null
      ] })
    ] });
  }
  if (!found) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-card wcp-target-empty", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-eyebrow", children: "\u5F53\u524D\u4F1A\u8BDD" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: "\u4F1A\u8BDD\u4E0D\u53EF\u7528" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: "\u5FAE\u4FE1\u7AEF\u9009\u4E2D\u7684\u4F1A\u8BDD\u5DF2\u4E0D\u5B58\u5728\u6216\u65E0\u6CD5\u8BFB\u53D6\u3002\u91CD\u7F6E\u540E\uFF0C\u4E0B\u4E00\u6761\u5FAE\u4FE1\u6D88\u606F\u4F1A\u91CD\u65B0\u8BA9\u4F60\u9009\u62E9\u3002" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("code", { className: "wcp-mono", children: selection.sessionId })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "wcp-btn", disabled: busy, onClick: onReset, children: "\u91CD\u7F6E\u5FAE\u4FE1\u7AEF\u9009\u62E9" })
    ] });
  }
  const session = found.session;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-card wcp-target", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-target-main", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-eyebrow", children: "\u5F53\u524D\u4F1A\u8BDD" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-target-title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-muted", children: found.group.title }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-slash", children: "/" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { children: session.title })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-target-meta", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "span",
          {
            className: session.running ? "wcp-chip wcp-chip-busy" : "wcp-chip",
            children: session.running ? "\u6267\u884C\u4E2D" : "\u7A7A\u95F2"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "wcp-muted", children: [
          "\u6700\u8FD1 ",
          relativeTime(session.updatedAt)
        ] }),
        waiting > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "wcp-chip wcp-chip-warn", children: [
          waiting,
          " \u6761\u7B49\u5F85\u9009\u62E9"
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-target-actions", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", { className: "wcp-btn wcp-btn-primary", onClick: onOpen, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(LinkGlyph, {}),
        " \u5728 DSH \u6253\u5F00"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "wcp-btn", disabled: busy, onClick: onReset, children: "\u91CD\u7F6E\u9009\u62E9" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          className: "wcp-icon-btn",
          title: "\u590D\u5236\u4F1A\u8BDD ID",
          "aria-label": "\u590D\u5236\u4F1A\u8BDD ID",
          onClick: () => onCopy(session.sessionId),
          children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CopyGlyph, {})
        }
      )
    ] })
  ] });
}
function InteractionCard({
  interaction,
  busy,
  answer,
  onAnswer,
  onResolve,
  onOpen
}) {
  const minutes = interaction.expiresAt ? Math.max(0, Math.ceil((interaction.expiresAt - Date.now()) / 6e4)) : null;
  const isQuestion = interaction.kind === "question";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-confirm-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-confirm-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-confirm-icon", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ShieldGlyph, {}) }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-confirm-meta", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: isQuestion ? "DSH \u9700\u8981\u8865\u5145\u4FE1\u606F" : "DSH \u8BF7\u6C42\u786E\u8BA4" }),
          interaction.sessionTitle && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "wcp-muted", children: [
            "\xB7 ",
            interaction.sessionTitle
          ] }),
          minutes !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "span",
            {
              className: minutes <= 1 ? "wcp-chip wcp-chip-bad" : "wcp-chip",
              children: minutes ? `${minutes} \u5206\u949F\u540E\u8FC7\u671F` : "\u5373\u5C06\u8FC7\u671F"
            }
          )
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "wcp-confirm-desc", children: interaction.description })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-confirm-actions", children: isQuestion ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "input",
        {
          className: "wcp-input",
          value: answer,
          placeholder: "\u8F93\u5165\u56DE\u7B54",
          onChange: (event) => onAnswer(event.target.value)
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          className: "wcp-btn wcp-btn-primary",
          disabled: busy || !answer.trim(),
          onClick: () => onResolve("answer", answer.trim()),
          children: "\u63D0\u4EA4\u56DE\u7B54"
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "wcp-btn", disabled: busy, onClick: onOpen, children: "\u5230 DSH \u56DE\u7B54" })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          className: "wcp-btn wcp-btn-primary",
          disabled: busy,
          onClick: () => onResolve("approve"),
          children: "\u540C\u610F"
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "button",
        {
          className: "wcp-btn wcp-btn-danger",
          disabled: busy,
          onClick: () => onResolve("deny"),
          children: "\u62D2\u7EDD"
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "wcp-btn", disabled: busy, onClick: onOpen, children: "\u5728 DSH \u67E5\u770B" })
    ] }) })
  ] });
}
function MessageRow({
  message,
  expanded,
  busy,
  onToggle,
  onStop,
  onRetry,
  onCancel
}) {
  const progress = message.source?.startsWith("progress:") ?? false;
  const outbound = message.direction === "out";
  const commandLike = !outbound && (/^\//.test(message.text.trim()) || /^\d+$/.test(message.text.trim()));
  const actions = message.state === "failed" || message.state === "uncertain" || message.state === "retry_wait" || message.state === "waiting_context";
  const running = message.state === "running" || message.state === "accepted";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "article",
    {
      className: [
        "wcp-row",
        outbound ? "wcp-row-out" : "wcp-row-in",
        progress ? "wcp-row-progress" : ""
      ].filter(Boolean).join(" "),
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-row-glyph", "aria-label": outbound ? "\u53D1\u51FA" : "\u6536\u5230", children: outbound ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ArrowOut, {}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ArrowIn, {}) }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-row-body", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-row-meta", children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "wcp-row-who", children: [
              outbound ? "DSH" : "\u5FAE\u4FE1",
              message.sessionTitle ? ` \xB7 ${message.sessionTitle}` : ""
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-muted", children: relativeTime(message.createdAt) }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `wcp-chip wcp-chip-${chipTone(message.state)}`, children: commandLike && message.state === "completed" ? "\u5DF2\u5904\u7406" : statusLabel(message.state) }),
            progress && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-chip", children: "\u8FDB\u5EA6" })
          ] }),
          message.text && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: expanded ? "wcp-row-text open" : "wcp-row-text", children: message.text }),
          message.text.length > 160 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "wcp-link-btn", onClick: onToggle, children: expanded ? "\u6536\u8D77" : "\u5C55\u5F00" }),
          !!message.attachments?.length && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-media", children: message.attachments.map((attachment) => {
            const url = attachment.url ? attachment.url.startsWith("http") ? attachment.url : attachmentUrl(attachment.id) : attachmentUrl(attachment.id);
            const image = attachment.mime?.startsWith("image/") || attachment.kind === "image";
            return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "a",
              {
                className: "wcp-attachment",
                href: url,
                target: "_blank",
                rel: "noreferrer",
                children: image ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("img", { src: url, alt: attachment.name }) : /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { className: "wcp-file", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { children: attachment.name }),
                  /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "wcp-muted", children: formatSize(attachment.size) })
                ] })
              },
              attachment.id
            );
          }) }),
          message.error && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { className: "wcp-row-error", children: errorLabel(message.error) }),
          (actions || running || message.state === "waiting_selection") && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-row-actions", children: [
            actions && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                className: "wcp-link-btn",
                disabled: busy,
                onClick: onRetry,
                children: "\u91CD\u8BD5"
              }
            ),
            actions && message.direction === "in" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                className: "wcp-link-btn",
                disabled: busy,
                onClick: onCancel,
                children: "\u53D6\u6D88"
              }
            ),
            running && message.sessionId && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "wcp-link-btn", disabled: busy, onClick: onStop, children: "\u505C\u6B62" }),
            message.state === "waiting_selection" && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
              "button",
              {
                className: "wcp-link-btn",
                disabled: busy,
                onClick: onCancel,
                children: "\u53D6\u6D88"
              }
            )
          ] })
        ] })
      ]
    }
  );
}
function ConfirmDialog({
  confirm,
  busy,
  onClose,
  onConfirm
}) {
  const copy = confirm.kind === "unbind" ? "\u89E3\u7ED1\u4F1A\u5220\u9664\u672C\u673A\u4FDD\u5B58\u7684\u5FAE\u4FE1\u8D26\u53F7\u548C\u56DE\u590D\u4E0A\u4E0B\u6587\u3002\u4E4B\u540E\u9700\u8981\u91CD\u65B0\u626B\u7801\u624D\u80FD\u4F7F\u7528\u3002" : confirm.kind === "reset" ? `\u5C06\u6E05\u9664\u5F53\u524D\u5DE5\u4F5C\u533A\u548C\u4F1A\u8BDD\u9009\u62E9\uFF0C\u5E76\u53D6\u6D88 ${confirm.waiting} \u6761\u7B49\u5F85\u4E2D\u7684\u6D88\u606F\u3002\u8FD0\u884C\u4E2D\u7684\u4EFB\u52A1\u4E0D\u4F1A\u88AB\u505C\u6B62\u3002` : "\u5FAE\u4FE1\u63A5\u53E3\u53EF\u80FD\u5DF2\u63A5\u53D7\u8FD9\u6761\u6D88\u606F\u3002\u518D\u6B21\u53D1\u9001\u53EF\u80FD\u8BA9\u5FAE\u4FE1\u6536\u5230\u91CD\u590D\u6D88\u606F\uFF0C\u662F\u5426\u4ECD\u7136\u53D1\u9001\uFF1F";
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "wcp-dialog-backdrop", role: "presentation", onClick: onClose, children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      className: "wcp-dialog",
      role: "alertdialog",
      "aria-modal": "true",
      "aria-label": "\u786E\u8BA4\u64CD\u4F5C",
      onClick: (event) => event.stopPropagation(),
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: copy }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "wcp-dialog-actions", children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { className: "wcp-btn", onClick: onClose, children: "\u53D6\u6D88" }),
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
            "button",
            {
              className: confirm.kind === "retry" ? "wcp-btn wcp-btn-primary" : "wcp-btn wcp-btn-danger",
              disabled: busy,
              onClick: onConfirm,
              children: confirm.kind === "unbind" ? "\u786E\u8BA4\u89E3\u7ED1" : confirm.kind === "reset" ? "\u786E\u8BA4\u91CD\u7F6E" : "\u4ECD\u7136\u53D1\u9001"
            }
          )
        ] })
      ]
    }
  ) });
}
var HELP = [
  "/switch          \u9009\u62E9\u5DE5\u4F5C\u533A/\u4F1A\u8BDD",
  "/more            \u4F1A\u8BDD\u5217\u8868\u4E0B\u4E00\u9875",
  "/back            \u8FD4\u56DE\u5DE5\u4F5C\u533A\u83DC\u5355",
  "/cancel          \u53D6\u6D88\u9009\u62E9\u5E76\u6E05\u7A7A\u7B49\u5F85\u6D88\u606F",
  "/history [n]     \u6700\u8FD1 n \u8F6E\u5BF9\u8BDD\uFF08\u9ED8\u8BA4 5\uFF0C\u6700\u591A 20\uFF09",
  "/rename \u65B0\u6807\u9898    \u91CD\u547D\u540D\u5F53\u524D\u4F1A\u8BDD",
  "/status          \u8FDE\u63A5\u4E0E\u5F53\u524D\u72B6\u6001",
  "/stop            \u505C\u6B62\u5F53\u524D\u4F1A\u8BDD\u7684\u5FAE\u4FE1\u4EFB\u52A1",
  "/approve <id>    \u540C\u610F\u786E\u8BA4",
  "/deny <id>       \u62D2\u7EDD\u786E\u8BA4",
  "/answer <id> \u56DE\u7B54 \u56DE\u7B54\u5355\u5B57\u6BB5\u95EE\u9898",
  "/help            \u547D\u4EE4\u901F\u67E5"
].join("\n");
var css = `
.wcp-page{--wcp-accent:#07c160;--wcp-hair:var(--dsw-alias-border-l3,rgba(127,127,127,.28));--wcp-card:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.06));--wcp-hover:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));height:100%;overflow:auto;scrollbar-gutter:stable;color:var(--dsw-alias-label-primary,inherit);background:var(--dsw-alias-bg-base,transparent);font:14px/1.6 var(--dsw-font-family,system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif);box-sizing:border-box;padding:0 clamp(20px,4vw,48px) 56px}
.wcp-page *{box-sizing:border-box}
.wcp-page h1,.wcp-page h2,.wcp-page p{margin:0}
.wcp-page h1{font-size:20px;font-weight:500;line-height:28px}
.wcp-page h2{font-size:15px;font-weight:500;line-height:24px}
.wcp-page button,.wcp-page input{font:inherit;color:inherit}
.wcp-head{max-width:960px;margin:0 auto;padding:28px 0 18px;display:flex;justify-content:space-between;align-items:flex-start;gap:18px;flex-wrap:wrap}
[data-platform=darwin] .wcp-head{padding-top:calc(28px + var(--dsh-frame-top-clearance,0px))}
.wcp-head p{color:var(--dsw-alias-label-tertiary,#777);font-size:13px;line-height:20px;margin-top:4px}
.wcp-head-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.wcp-pill{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:999px;border:.5px solid var(--wcp-hair);color:var(--dsw-alias-label-secondary,#555);font-size:12px;white-space:nowrap}
.wcp-pill .wcp-dot{width:6px;height:6px;border-radius:99px;background:currentColor;display:inline-block}
.wcp-pill-ok{color:var(--wcp-accent)}
.wcp-pill-warn{color:var(--dsw-alias-state-warning-primary,#b58215)}
.wcp-pill-bad{color:var(--dsw-alias-state-error-primary,#c74539)}
.wcp-dot-ok{background:var(--wcp-accent)}
.wcp-dot-warn{background:var(--dsw-alias-state-warning-primary,#b58215)}
.wcp-dot-bad{background:var(--dsw-alias-state-error-primary,#c74539)}
.wcp-dot-muted{background:var(--dsw-alias-label-caption,#999)}
.wcp-page>.wcp-card,.wcp-section{max-width:960px;margin-left:auto;margin-right:auto}
.wcp-card{border:.5px solid var(--wcp-hair);border-radius:12px;padding:18px;margin:0 0 12px;background:var(--wcp-card)}
.wcp-btn{height:32px;padding:0 12px;border-radius:8px;border:.5px solid var(--wcp-hair);background:transparent;color:var(--dsw-alias-label-primary,inherit);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;font-size:13px;line-height:20px;white-space:nowrap}
.wcp-btn:hover:not(:disabled){background:var(--wcp-hover)}
.wcp-btn:disabled{opacity:.45;cursor:default}
.wcp-btn-primary{background:var(--dsw-alias-state-business-primary,#167956);border-color:transparent;color:var(--dsw-alias-label-primary-inverted,#fff)}
.wcp-btn-primary:hover:not(:disabled){background:var(--dsw-alias-state-business-primary,#167956);filter:brightness(1.06)}
.wcp-btn-danger{color:var(--dsw-alias-state-error-primary,#c74539)}
.wcp-btn-small{height:28px;font-size:12px;padding:0 10px}
.wcp-icon-btn{width:28px;height:28px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-tertiary,#777);cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.wcp-icon-btn:hover:not(:disabled){background:var(--wcp-hover);color:var(--dsw-alias-label-primary,inherit)}
.wcp-icon-btn:disabled{opacity:.4;cursor:default}
.wcp-page button:focus-visible,.wcp-page input:focus-visible,.wcp-page a:focus-visible,.wcp-page summary:focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#167956));outline-offset:2px}
.wcp-banner{max-width:960px;margin:0 auto 12px;border-radius:10px;padding:10px 12px;font-size:13px;background:var(--wcp-card);border:.5px solid var(--wcp-hair)}
.wcp-banner-error{color:var(--dsw-alias-state-error-primary,#c74539)}
.wcp-muted{color:var(--dsw-alias-label-tertiary,#777)}
.wcp-mono{font-family:var(--dsw-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:12px;word-break:break-all}
.wcp-connect{display:flex;gap:24px;justify-content:space-between;align-items:center;flex-wrap:wrap}
.wcp-connect-copy{flex:1 1 380px;min-width:260px}
.wcp-connect h2{font-size:18px;line-height:26px;margin-bottom:6px}
.wcp-connect p{color:var(--dsw-alias-label-secondary,#555);font-size:13px;line-height:22px;max-width:52ch}
.wcp-connect ol{color:var(--dsw-alias-label-tertiary,#777);font-size:13px;line-height:24px;margin:12px 0;padding-left:20px}
.wcp-connect .wcp-btn{margin-top:6px;margin-right:8px}
.wcp-qr-wrap{flex:none}
.wcp-qr{width:220px;height:220px;border-radius:12px;background:#fff;padding:10px;display:block;object-fit:contain;border:.5px solid var(--wcp-hair)}
.wcp-qr-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:#888;font-size:12px;text-align:center}
.wcp-account{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.wcp-account-main{display:flex;align-items:center;gap:12px;min-width:0}
.wcp-avatar{width:40px;height:40px;border-radius:12px;display:inline-flex;align-items:center;justify-content:center;background:var(--wcp-hover);color:var(--dsw-alias-label-secondary,#555);flex:none}
.wcp-avatar-ok{color:var(--wcp-accent);background:color-mix(in srgb,var(--wcp-accent) 12%,transparent)}
.wcp-account-line{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap}
.wcp-account-line strong{font-size:15px;font-weight:500}
.wcp-account p{font-size:12px;line-height:20px;margin-top:2px}
.wcp-account-actions{display:flex;gap:8px;flex-wrap:wrap}
.wcp-inline-warn{width:100%;margin-top:8px;color:var(--dsw-alias-state-warning-primary,#b58215);font-size:12px}
.wcp-eyebrow{display:block;color:var(--dsw-alias-label-tertiary,#777);font-size:12px;line-height:18px;margin-bottom:4px}
.wcp-target{display:flex;justify-content:space-between;gap:18px;align-items:flex-end;flex-wrap:wrap}
.wcp-target-main{min-width:0;flex:1 1 320px}
.wcp-target-title{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0}
.wcp-target-title h2{font-size:18px;line-height:26px;overflow-wrap:anywhere}
.wcp-slash{color:var(--dsw-alias-label-caption,#aaa)}
.wcp-target-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px;font-size:12px}
.wcp-target-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.wcp-target-empty{display:flex;justify-content:space-between;align-items:center;gap:18px;flex-wrap:wrap}
.wcp-target-empty h2{margin-bottom:4px}
.wcp-target-empty p{color:var(--dsw-alias-label-tertiary,#777);font-size:13px;line-height:22px;max-width:60ch}
.wcp-target-empty code{display:inline-block;margin-top:8px;color:var(--dsw-alias-label-tertiary,#777)}
.wcp-target-side{display:flex;flex-direction:column;align-items:flex-end;gap:6px;font-size:12px}
.wcp-section{margin-top:24px}
.wcp-section-title{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px;flex-wrap:wrap}
.wcp-section-title h2{font-size:15px}
.wcp-count{min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:var(--wcp-card);color:var(--dsw-alias-label-secondary,#555);font-size:11px;display:inline-flex;align-items:center;justify-content:center}
.wcp-segmented{display:flex;gap:2px;border:.5px solid var(--wcp-hair);border-radius:9px;padding:2px}
.wcp-seg{height:26px;padding:0 10px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-tertiary,#777);cursor:pointer;font-size:12px}
.wcp-seg:hover{color:var(--dsw-alias-label-primary,inherit)}
.wcp-seg-active{background:var(--wcp-hover);color:var(--dsw-alias-label-primary,inherit)}
.wcp-day{margin-top:14px}
.wcp-day-label{color:var(--dsw-alias-label-tertiary,#777);font-size:12px;line-height:20px;padding:6px 2px;position:sticky;top:0;background:var(--dsw-alias-bg-base,transparent);z-index:1}
.wcp-rows{border:.5px solid var(--wcp-hair);border-radius:12px;overflow:hidden;background:var(--wcp-card)}
.wcp-row{display:flex;gap:10px;padding:12px 14px;border-bottom:.5px solid var(--wcp-hair);align-items:flex-start}
.wcp-row:last-child{border-bottom:0}
.wcp-row-glyph{width:20px;height:22px;flex:none;display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-tertiary,#777);margin-top:1px}
.wcp-row-out .wcp-row-glyph{color:var(--wcp-accent)}
.wcp-row-body{min-width:0;flex:1}
.wcp-row-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;line-height:20px}
.wcp-row-who{font-weight:500}
.wcp-row-text{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px;font-size:13px;line-height:22px;display:-webkit-box;-webkit-line-clamp:3;line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.wcp-row-text.open{display:block;-webkit-line-clamp:unset;line-clamp:unset}
.wcp-row-progress{opacity:.72}
.wcp-row-progress .wcp-row-text{font-size:12px}
.wcp-row-error{color:var(--dsw-alias-state-error-primary,#c74539);font-size:12px;line-height:20px;margin-top:4px}
.wcp-row-actions{display:flex;gap:12px;margin-top:6px}
.wcp-link-btn{border:0;background:transparent;color:var(--dsw-alias-state-business-primary,#167956);cursor:pointer;font-size:12px;padding:0}
.wcp-link-btn:disabled{opacity:.45;cursor:default}
.wcp-media{display:flex;gap:10px;flex-wrap:wrap;margin-top:8px}
.wcp-attachment{display:inline-flex;text-decoration:none;color:inherit}
.wcp-attachment img{max-width:200px;max-height:140px;border-radius:8px;object-fit:contain;background:#fff;border:.5px solid var(--wcp-hair)}
.wcp-file{display:flex;flex-direction:column;gap:2px;padding:8px 10px;border:.5px solid var(--wcp-hair);border-radius:8px;font-size:12px;max-width:240px;overflow-wrap:anywhere}
.wcp-chip{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:999px;background:var(--wcp-hover);color:var(--dsw-alias-label-secondary,#555);font-size:11px;line-height:20px;white-space:nowrap}
.wcp-chip-ok{color:var(--dsw-alias-state-business-primary,#167956)}
.wcp-chip-busy{color:var(--dsw-alias-state-business-primary,#167956);background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#167956) 10%,transparent)}
.wcp-chip-warn{color:var(--dsw-alias-state-warning-primary,#b58215)}
.wcp-chip-bad{color:var(--dsw-alias-state-error-primary,#c74539)}
.wcp-confirm-card{border:.5px solid var(--wcp-hair);border-radius:12px;padding:14px;margin-bottom:10px;background:var(--wcp-card)}
.wcp-confirm-head{display:flex;gap:10px;align-items:flex-start}
.wcp-confirm-icon{width:28px;height:28px;border-radius:8px;background:var(--wcp-hover);color:var(--dsw-alias-label-secondary,#555);display:inline-flex;align-items:center;justify-content:center;flex:none}
.wcp-confirm-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13px}
.wcp-confirm-desc{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary,#555);font-size:13px;line-height:22px;margin-top:4px}
.wcp-confirm-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px;padding-left:38px}
.wcp-input{flex:1 1 220px;min-width:0;height:32px;border:.5px solid var(--wcp-hair);border-radius:8px;padding:0 10px;background:var(--dsw-alias-bg-base,transparent)}
.wcp-empty{text-align:center;color:var(--dsw-alias-label-tertiary,#777);padding:44px 16px;font-size:13px;border:.5px dashed var(--wcp-hair);border-radius:12px}
.wcp-empty-glyph{display:inline-flex;width:34px;height:34px;align-items:center;justify-content:center;border-radius:10px;background:var(--wcp-hover);margin-bottom:10px}
.wcp-empty strong{display:block;color:var(--dsw-alias-label-secondary,#555);font-weight:500;margin-bottom:4px}
.wcp-empty p{max-width:52ch;margin:0 auto;line-height:22px}
.wcp-more{width:100%;margin-top:12px}
.wcp-more:disabled{opacity:.5}
.wcp-day+.wcp-more{margin-top:12px}
.wcp-settings{border-top:.5px solid var(--wcp-hair);padding-top:20px;padding-bottom:8px}
.wcp-setting-row{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:12px 0;border-bottom:.5px solid var(--wcp-hair);flex-wrap:wrap}
.wcp-setting-row:last-of-type{border-bottom:0}
.wcp-setting-row strong{font-weight:500;font-size:13px}
.wcp-setting-row p{color:var(--dsw-alias-label-tertiary,#777);font-size:12px;line-height:20px;margin-top:2px;max-width:62ch}
.wcp-switch{width:38px;height:22px;border-radius:999px;border:.5px solid var(--wcp-hair);background:var(--wcp-hover);padding:2px;cursor:pointer;flex:none;transition:background .15s}
.wcp-switch span{display:block;width:16px;height:16px;border-radius:999px;background:var(--dsw-alias-label-primary,#333);transition:transform .15s}
.wcp-switch[aria-checked=true]{background:var(--dsw-alias-state-business-primary,#167956);border-color:transparent}
.wcp-switch[aria-checked=true] span{transform:translateX(16px);background:#fff}
.wcp-help{margin-top:12px;color:var(--dsw-alias-label-tertiary,#777);font-size:12px}
.wcp-help summary{cursor:pointer;padding:4px 0}
.wcp-help pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--wcp-card);border:.5px solid var(--wcp-hair);border-radius:10px;padding:12px;color:var(--dsw-alias-label-secondary,#555);font-family:var(--dsw-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:11px;line-height:20px;margin:8px 0 0}
.wcp-settings-card{display:flex;align-items:center;gap:10px;padding:10px 12px;border:.5px solid var(--wcp-hair);border-radius:10px;background:var(--wcp-card);flex-wrap:wrap}
.wcp-settings-mark{width:28px;height:28px;border-radius:8px;background:var(--wcp-hover);color:var(--wcp-accent);display:inline-flex;align-items:center;justify-content:center;flex:none}
.wcp-settings-text{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1 1 180px}
.wcp-settings-text strong{font-size:13px;font-weight:500}
.wcp-settings-text span{font-size:12px;color:var(--dsw-alias-label-tertiary,#777);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.wcp-skeleton{background:var(--wcp-hover);border-radius:6px;height:14px;margin:8px 0;animation:wcp-pulse 1.6s ease-in-out infinite}
.wcp-skeleton.short{width:42%}
@keyframes wcp-pulse{0%,100%{opacity:.45}50%{opacity:.8}}
.wcp-dialog-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.32);display:flex;align-items:center;justify-content:center;padding:20px;z-index:50}
.wcp-dialog{width:min(420px,100%);background:var(--dsw-alias-bg-layer-1,#fff);border:.5px solid var(--wcp-hair);border-radius:14px;padding:18px;box-shadow:0 20px 60px rgba(0,0,0,.18);color:var(--dsw-alias-label-primary,inherit)}
.wcp-dialog p{font-size:13px;line-height:22px;color:var(--dsw-alias-label-secondary,#555)}
.wcp-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
@media (max-width:760px){
  .wcp-page{padding:0 16px 40px}
  .wcp-head{padding-top:20px;align-items:flex-start}
  .wcp-head h1{font-size:18px}
  .wcp-connect{gap:16px}
  .wcp-qr{width:190px;height:190px}
  .wcp-target{align-items:flex-start}
  .wcp-target-actions{width:100%}
  .wcp-target-actions .wcp-btn{flex:1}
  .wcp-setting-row{align-items:flex-start}
  .wcp-dialog{max-height:80vh;overflow:auto}
}
@media (prefers-reduced-motion:reduce){
  .wcp-switch,.wcp-switch span,.wcp-skeleton{transition:none;animation:none}
}
`;

return module.exports;}});

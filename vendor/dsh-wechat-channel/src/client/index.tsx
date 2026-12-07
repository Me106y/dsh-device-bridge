import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  attachmentUrl,
  errorLabel,
  formatDate,
  formatSize,
  relativeTime,
  request,
  statusLabel,
} from "./api.js";
import type {
  Catalog,
  ChannelMessage,
  ChannelStatus,
  Interaction,
  Page,
  Selection,
  SessionView,
  WorkspaceView,
} from "./api.js";

export const inject = ["slots", "sessions", "layout"];
interface ClientContext {
  sessions: { open(sessionId: string): void };
  layout?: { selectPanel(id: string | null): void };
  slots: {
    inject(name: string, factory: () => unknown): unknown;
    register(
      options: {
        name: string;
        key?: string;
        id?: string;
        order?: number;
        label?: () => string;
      },
      component: React.ComponentType<any>,
    ): unknown;
  };
}

export function apply(ctx: ClientContext, config: { embedInWorkbench?: boolean } = {}): void {
  const openPage = (): void => {
    ctx.layout?.selectPanel("wechat");
  };
  const openSession = (id: string): void => {
    ctx.sessions.open(id);
    ctx.layout?.selectPanel(null);
  };
  const Page = (): React.ReactElement => (
    <WechatPage openSession={openSession} />
  );
  const Settings = ({ close }: { close?: () => void }): React.ReactElement => (
    <SettingsCard
      onOpen={() => {
        openPage();
        close?.();
      }}
    />
  );
  ctx.slots.inject("main", () =>
    ctx.slots.register({ name: "main", key: "wechat" }, Page),
  );
  if (!config.embedInWorkbench) {
    ctx.slots.inject("sidebar.panellist", () =>
      ctx.slots.register(
        {
          name: "sidebar.panellist",
          id: "wechat",
          order: 20,
          label: () => "微信",
        },
        ChatGlyph,
      ),
    );
  }
  ctx.slots.inject("settings.section", () =>
    ctx.slots.register(
      {
        name: "settings.section",
        id: "wechat",
        order: 80,
        label: () => "微信",
      },
      Settings,
    ),
  );
}

/* ------------------------------------------------------------------ */
/* Small primitives                                                    */
/* ------------------------------------------------------------------ */

const ChatGlyph = (): React.ReactElement => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M5.5 5.5h10.2a2.3 2.3 0 0 1 2.3 2.3v6.5a2.3 2.3 0 0 1-2.3 2.3h-4.1l-4.2 3v-3H5.5a2.3 2.3 0 0 1-2.3-2.3v-4.2"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="8.2" cy="10.6" r="1" fill="currentColor" />
    <circle cx="12" cy="10.6" r="1" fill="currentColor" />
    <circle cx="15.8" cy="10.6" r="1" fill="currentColor" />
  </svg>
);

const ArrowIn = (): React.ReactElement => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M19 12H5m5-5-5 5 5 5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const ArrowOut = (): React.ReactElement => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M5 12h14m-5-5 5 5-5 5"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const ShieldGlyph = (): React.ReactElement => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M12 3.5 5 6v5.3c0 4.2 2.8 7.4 7 9.2 4.2-1.8 7-5 7-9.2V6l-7-2.5Z"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path
      d="m9 12 2 2 4-4"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const LinkGlyph = (): React.ReactElement => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <path
      d="M10.5 13.5 13.5 10.5M8.8 16.2l-1 1a3.5 3.5 0 0 1-5-5l3-3a3.5 3.5 0 0 1 5 0M15.2 7.8l1-1a3.5 3.5 0 0 1 5 5l-3 3a3.5 3.5 0 0 1-5 0"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
  </svg>
);
const CopyGlyph = (): React.ReactElement => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <rect
      x="8"
      y="8"
      width="11"
      height="11"
      rx="2"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    <path
      d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"
      stroke="currentColor"
      strokeWidth="1.5"
    />
  </svg>
);

const chipTone = (state: string): string => {
  if (["failed", "uncertain", "retry_wait"].includes(state)) return "bad";
  if (["accepted", "running", "preparing", "sending"].includes(state))
    return "busy";
  if (["completed", "sent", "ready"].includes(state)) return "ok";
  if (state === "waiting_selection") return "warn";
  return "muted";
};

const maskId = (value?: string): string => {
  if (!value) return "微信用户";
  if (value.length <= 8) return value;
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
};

const statusTone = (status?: ChannelStatus): string => {
  if (!status?.ownerId) return "muted";
  if (status.connection === "connected") return "ok";
  if (status.connection === "reconnecting") return "warn";
  if (status.connection === "auth_required") return "bad";
  return "muted";
};

const connectionText = (status?: ChannelStatus): string => {
  if (!status) return "读取状态中";
  if (!status.ownerId) return status.pairing ? "等待扫码" : "未连接";
  return statusLabel(status.connection);
};

const findSelection = (
  catalog: Catalog | undefined,
  selection: Selection | null | undefined,
): { group: WorkspaceView; session: SessionView } | null => {
  if (!catalog || !selection) return null;
  const groups = [
    ...catalog.workspaces,
    ...(catalog.other ? [catalog.other] : []),
  ];
  for (const group of groups) {
    const session = group.sessions.find(
      (item) => item.sessionId === selection.sessionId,
    );
    if (session) return { group, session };
  }
  return null;
};

const groupByDay = (
  items: ChannelMessage[],
): { key: string; label: string; items: ChannelMessage[] }[] => {
  const groups: { key: string; label: string; items: ChannelMessage[] }[] = [];
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86_400_000).toDateString();
  for (const item of items) {
    const date = new Date(item.createdAt);
    const key = date.toDateString();
    let group = groups.find((entry) => entry.key === key);
    if (!group) {
      group = {
        key,
        label:
          key === today
            ? "今天"
            : key === yesterday
              ? "昨天"
              : date.toLocaleDateString("zh-CN", {
                  month: "long",
                  day: "numeric",
                }),
        items: [],
      };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
};

/* ------------------------------------------------------------------ */
/* Settings card                                                       */
/* ------------------------------------------------------------------ */

function useChannelStatus(interval = 5000) {
  const [status, setStatus] = useState<ChannelStatus>();
  const [catalog, setCatalog] = useState<Catalog>();
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async (): Promise<void> => {
      try {
        const [nextStatus, nextCatalog] = await Promise.all([
          request<ChannelStatus>("/status"),
          request<Catalog>("/catalog"),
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

function SettingsCard({ onOpen }: { onOpen: () => void }): React.ReactElement {
  const { status, catalog } = useChannelStatus(5000);
  const found = findSelection(catalog, status?.selection);
  const detail = !status?.ownerId
    ? "尚未连接微信"
    : found
      ? `${found.group.title} › ${found.session.title}`
      : "已连接 · 等待微信端选择会话";
  return (
    <div className="wcp-settings-card">
      <style>{css}</style>
      <span className="wcp-settings-mark" aria-hidden="true">
        <ChatGlyph />
      </span>
      <div className="wcp-settings-text">
        <strong>微信</strong>
        <span>{detail}</span>
      </div>
      <span
        className={`wcp-dot wcp-dot-${statusTone(status)}`}
        aria-hidden="true"
      />
      <button className="wcp-btn wcp-btn-small" onClick={onOpen}>
        打开微信通道
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export function WechatPage({
  openSession,
}: {
  openSession?: (id: string) => void;
}): React.ReactElement {
  const [status, setStatus] = useState<ChannelStatus>();
  const [catalog, setCatalog] = useState<Catalog>();
  const [page, setPage] = useState<Page>({ items: [] });
  const [interactions, setInteractions] = useState<Interaction[]>([]);
  const [filter, setFilter] = useState<"all" | "current" | "problem">("all");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<
    | { kind: "unbind" }
    | { kind: "reset"; waiting: number }
    | { kind: "retry"; id: string }
  >();
  const loadedMore = useRef(false);
  const alive = useRef(true);
  const selectionId = status?.selection?.sessionId;

  const messagePath = useCallback(
    (before?: number) => {
      const query = new URLSearchParams();
      if (filter === "current" && selectionId)
        query.set("sessionId", selectionId);
      if (filter === "problem") query.set("problem", "1");
      if (before) query.set("before", String(before));
      return `/messages?${query.toString()}`;
    },
    [filter, selectionId],
  );

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const [nextStatus, nextCatalog, nextInteractions, nextPage] =
        await Promise.all([
          request<ChannelStatus>("/status"),
          request<Catalog>("/catalog"),
          request<{ items: Interaction[] }>("/interactions"),
          filter === "current" && !selectionId
            ? Promise.resolve<Page>({ items: [] })
            : request<Page>(messagePath()),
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
            (item) => !nextPage.items.some((next) => next.id === item.id),
          ),
        ];
        return { items: merged, nextCursor: previous.nextCursor };
      });
      setError("");
    } catch (e) {
      if (alive.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, [filter, messagePath, selectionId]);

  useEffect(() => {
    alive.current = true;
    loadedMore.current = false;
    setPage({ items: [] });
    let timer: ReturnType<typeof setTimeout>;
    let disposed = false;
    const poll = async (): Promise<void> => {
      if (disposed) return;
      await refresh();
      if (!disposed) timer = setTimeout(() => void poll(), 3000);
    };
    void poll();
    return () => {
      disposed = true;
      alive.current = false;
      clearTimeout(timer);
    };
  }, [refresh]);

  const act = async (
    path: string,
    body: unknown = {},
    success = "操作已提交",
  ): Promise<void> => {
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

  const loadMore = async (): Promise<void> => {
    if (!page.nextCursor) return;
    setBusy(true);
    try {
      const next = await request<Page>(messagePath(page.nextCursor));
      if (!alive.current) return;
      loadedMore.current = true;
      setPage((previous) => ({
        items: [
          ...previous.items,
          ...next.items.filter(
            (item) => !previous.items.some((old) => old.id === item.id),
          ),
        ],
        nextCursor: next.nextCursor,
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const found = findSelection(catalog, status?.selection);
  const selection = status?.selection;
  const groups = useMemo(() => groupByDay(page.items), [page.items]);
  const pendingCount = interactions.length;
  const waiting = status?.waiting ?? 0;

  const primary = (): React.ReactElement | null => {
    if (!status) return null;
    if (!status.ownerId) {
      return (
        <button
          className="wcp-btn wcp-btn-primary"
          disabled={busy}
          onClick={() => void act("/pairing/start", {}, "已生成二维码")}
        >
          扫码连接微信
        </button>
      );
    }
    if (
      status.connection === "connected" ||
      status.connection === "reconnecting" ||
      status.connection === "connecting"
    ) {
      return (
        <button
          className="wcp-btn"
          disabled={busy}
          onClick={() => void act("/connection/stop", {}, "已断开连接")}
        >
          断开连接
        </button>
      );
    }
    if (status.connection === "auth_required") {
      return (
        <button
          className="wcp-btn wcp-btn-primary"
          disabled={busy}
          onClick={() => void act("/pairing/start", {}, "已生成二维码")}
        >
          重新扫码
        </button>
      );
    }
    return (
      <button
        className="wcp-btn wcp-btn-primary"
        disabled={busy}
        onClick={() => void act("/connection/start", {}, "正在连接")}
      >
        重新连接
      </button>
    );
  };

  return (
    <section className="wcp-page" aria-label="微信通道">
      <style>{css}</style>
      <header className="wcp-head">
        <div>
          <h1>微信通道</h1>
          <p>用个人微信继续使用这台电脑上的 DSH</p>
        </div>
        <div className="wcp-head-actions">
          <span className={`wcp-pill wcp-pill-${statusTone(status)}`}>
            <i className="wcp-dot" aria-hidden="true" />
            {connectionText(status)}
          </span>
          {primary()}
        </div>
      </header>

      {(error || notice) && (
        <div
          className={error ? "wcp-banner wcp-banner-error" : "wcp-banner"}
          role={error ? "alert" : "status"}
        >
          {error || notice}
        </div>
      )}

      <ConnectionCard
        status={status}
        busy={busy}
        act={act}
        onUnbind={() => setConfirm({ kind: "unbind" })}
      />

      <TargetCard
        status={status}
        catalog={catalog}
        found={found}
        busy={busy}
        onOpen={() => selection && openSession?.(selection.sessionId)}
        onReset={() => setConfirm({ kind: "reset", waiting })}
        onCopy={(value) => {
          void navigator.clipboard
            .writeText(value)
            .then(() => setNotice("已复制"))
            .catch(() => setError("复制失败，请手动选择文本"));
        }}
      />

      {pendingCount > 0 && (
        <section className="wcp-section" aria-label="待确认">
          <div className="wcp-section-title">
            <h2>待确认</h2>
            <span className="wcp-count">{pendingCount}</span>
          </div>
          {interactions.map((item) => (
            <InteractionCard
              key={item.id}
              interaction={item}
              busy={busy}
              answer={answers[item.id] ?? ""}
              onAnswer={(value) =>
                setAnswers((previous) => ({ ...previous, [item.id]: value }))
              }
              onResolve={(decision, text) => {
                void act(
                  `/interactions/${encodeURIComponent(item.id)}/resolve`,
                  { decision, ...(text ? { text } : {}) },
                  "答复已提交",
                );
              }}
              onOpen={() => item.sessionId && openSession?.(item.sessionId)}
            />
          ))}
        </section>
      )}

      <section className="wcp-section" aria-label="动态">
        <div className="wcp-section-title">
          <h2>动态</h2>
          <div className="wcp-segmented" role="group" aria-label="消息筛选">
            {(
              [
                ["all", "全部会话"],
                ["current", "当前会话"],
                ["problem", "仅异常"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                className={filter === id ? "wcp-seg wcp-seg-active" : "wcp-seg"}
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {!status && <div className="wcp-empty">正在读取本地通道状态…</div>}
        {status && !page.items.length && (
          <div className="wcp-empty">
            <span className="wcp-empty-glyph" aria-hidden="true">
              <ChatGlyph />
            </span>
            <strong>还没有消息</strong>
            <p>
              {filter === "current"
                ? "当前会话还没有微信消息。"
                : "在微信给 Bot 发第一句话；发 /switch 选工作区，/help 看命令。"}
            </p>
          </div>
        )}
        {groups.map((group) => (
          <div key={group.key} className="wcp-day">
            <div className="wcp-day-label">{group.label}</div>
            <div className="wcp-rows">
              {group.items.map((message) => (
                <MessageRow
                  key={message.id}
                  message={message}
                  expanded={!!expanded[message.id]}
                  busy={busy}
                  onToggle={() =>
                    setExpanded((previous) => ({
                      ...previous,
                      [message.id]: !previous[message.id],
                    }))
                  }
                  onStop={() =>
                    message.sessionId &&
                    void act(
                      `/sessions/${encodeURIComponent(message.sessionId)}/stop`,
                      {},
                      "已请求停止",
                    )
                  }
                  onRetry={() => {
                    if (message.direction === "out") {
                      if (message.state === "uncertain")
                        setConfirm({ kind: "retry", id: message.id });
                      else
                        void act(
                          `/deliveries/${encodeURIComponent(message.id)}/retry`,
                          {},
                          "已重新排队",
                        );
                    } else {
                      void act(
                        `/messages/${encodeURIComponent(message.id)}/retry`,
                        {},
                        "已重新排队",
                      );
                    }
                  }}
                  onCancel={() =>
                    void act(
                      `/messages/${encodeURIComponent(message.id)}/cancel`,
                      {},
                      "已取消",
                    )
                  }
                />
              ))}
            </div>
          </div>
        ))}
        {page.nextCursor && (
          <button
            className="wcp-btn wcp-more"
            disabled={busy}
            onClick={() => void loadMore()}
          >
            加载更早记录
          </button>
        )}
      </section>

      <section className="wcp-section wcp-settings" aria-label="通道设置">
        <div className="wcp-section-title">
          <h2>设置</h2>
        </div>
        <div className="wcp-setting-row">
          <div>
            <strong>启动时自动连接</strong>
            <p>DSH Host 重启后自动恢复微信通道，保留断开与解绑入口。</p>
          </div>
          <button
            className="wcp-switch"
            role="switch"
            aria-checked={status?.autoStart !== false}
            aria-label="启动时自动连接"
            disabled={busy}
            onClick={() =>
              void act(
                "/settings/autoStart",
                { autoStart: status?.autoStart === false },
                status?.autoStart === false
                  ? "已开启自动连接"
                  : "已关闭自动连接",
              )
            }
          >
            <span />
          </button>
        </div>
        <div className="wcp-setting-row">
          <div>
            <strong>数据目录</strong>
            <p className="wcp-mono">{status?.dataDir ?? "读取中…"}</p>
          </div>
          <button
            className="wcp-icon-btn"
            title="复制数据目录"
            aria-label="复制数据目录"
            disabled={!status?.dataDir}
            onClick={() => {
              if (!status?.dataDir) return;
              void navigator.clipboard
                .writeText(status.dataDir)
                .then(() => setNotice("已复制数据目录"))
                .catch(() => setError("复制失败，请手动选择文本"));
            }}
          >
            <CopyGlyph />
          </button>
        </div>
        <details className="wcp-help">
          <summary>微信命令速查</summary>
          <pre>{HELP}</pre>
        </details>
      </section>

      {confirm && (
        <ConfirmDialog
          confirm={confirm}
          busy={busy}
          onClose={() => setConfirm(undefined)}
          onConfirm={() => {
            const current = confirm;
            setConfirm(undefined);
            if (current.kind === "unbind")
              void act("/unbind", {}, "已解绑微信");
            else if (current.kind === "reset")
              void act(
                "/selection/reset",
                { cancelWaiting: true },
                "已重置微信端选择",
              );
            else
              void act(
                `/deliveries/${encodeURIComponent(current.id)}/retry`,
                { allowDuplicate: true },
                "已重新发送",
              );
          }}
        />
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */

function ConnectionCard({
  status,
  busy,
  act,
  onUnbind,
}: {
  status?: ChannelStatus;
  busy: boolean;
  act: (path: string, body?: unknown, success?: string) => Promise<void>;
  onUnbind: () => void;
}): React.ReactElement {
  if (!status) {
    return (
      <div className="wcp-card">
        <div className="wcp-skeleton wcp-skeleton-line" />
        <div className="wcp-skeleton wcp-skeleton-line short" />
      </div>
    );
  }
  const qr = status.pairing?.qrDataUrl;
  if (!status.ownerId || qr) {
    return (
      <div className="wcp-card wcp-connect">
        <div className="wcp-connect-copy">
          <h2>{qr ? "用微信扫一扫" : "连接你的微信"}</h2>
          <p>
            连接后就能在手机上继续 DSH。扫码确认即自动连接，不需要再选会话。
          </p>
          <ol>
            <li>打开微信，扫描右侧二维码</li>
            <li>在手机确认登录</li>
            <li>页面自动连接，去微信发消息选择工作区</li>
          </ol>
          {status.pairing?.status && (
            <p className="wcp-muted">
              配对状态：{statusLabel(status.pairing.status)}
            </p>
          )}
          {status.candidateOwnerId && (
            <button
              className="wcp-btn wcp-btn-primary"
              disabled={busy}
              onClick={() => void act("/pairing/confirm", {}, "已确认本人")}
            >
              确认是本人（{maskId(status.candidateOwnerId)}）
            </button>
          )}
          {!qr && (
            <button
              className="wcp-btn wcp-btn-primary"
              disabled={busy}
              onClick={() => void act("/pairing/start", {}, "已生成二维码")}
            >
              生成二维码
            </button>
          )}
          {qr && (
            <button
              className="wcp-btn"
              disabled={busy}
              onClick={() => void act("/pairing/start", {}, "已刷新二维码")}
            >
              刷新二维码
            </button>
          )}
        </div>
        <div className="wcp-qr-wrap">
          {qr && /^data:image\/(png|svg\+xml|jpeg);base64,/.test(qr) ? (
            <img
              className="wcp-qr"
              src={qr}
              alt="微信连接二维码，请使用本人的微信扫描"
            />
          ) : (
            <div className="wcp-qr wcp-qr-empty">
              <ChatGlyph />
              <span>{qr ? "二维码格式不可用" : "点击生成二维码"}</span>
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="wcp-card wcp-account">
      <div className="wcp-account-main">
        <span className={`wcp-avatar wcp-avatar-${statusTone(status)}`}>
          <ChatGlyph />
        </span>
        <div>
          <div className="wcp-account-line">
            <strong>{connectionText(status)}</strong>
            <span className="wcp-muted">· {maskId(status.ownerId)}</span>
          </div>
          <p className="wcp-muted">
            {status.lastPollAt
              ? `最近轮询 ${relativeTime(status.lastPollAt)}`
              : "尚未收到轮询"}
            {status.autoStart === false
              ? " · 自动恢复已关闭"
              : " · 自动恢复已开启"}
            {status.running ? ` · ${status.running} 条运行中` : ""}
          </p>
        </div>
      </div>
      <div className="wcp-account-actions">
        <button
          className="wcp-btn wcp-btn-danger"
          disabled={busy}
          onClick={onUnbind}
        >
          解绑
        </button>
      </div>
      {status.connection === "auth_required" && (
        <p className="wcp-inline-warn">
          微信登录已失效，请重新扫码。历史消息和选择会保留。
        </p>
      )}
      {status.connection === "stopped" && (
        <p className="wcp-muted">
          已断开。运行中的 DSH 任务不受影响；重连后按 Outbox 规则补发结果。
        </p>
      )}
    </div>
  );
}

function TargetCard({
  status,
  catalog,
  found,
  busy,
  onOpen,
  onReset,
  onCopy,
}: {
  status?: ChannelStatus;
  catalog?: Catalog;
  found: { group: WorkspaceView; session: SessionView } | null;
  busy: boolean;
  onOpen: () => void;
  onReset: () => void;
  onCopy: (value: string) => void;
}): React.ReactElement {
  const selection = status?.selection;
  const waiting = status?.waiting ?? 0;
  if (!catalog) {
    return (
      <div className="wcp-card">
        <div className="wcp-skeleton wcp-skeleton-line short" />
        <div className="wcp-skeleton wcp-skeleton-line" />
      </div>
    );
  }
  if (!selection) {
    return (
      <div className="wcp-card wcp-target-empty">
        <div>
          <span className="wcp-eyebrow">当前会话</span>
          <h2>等待微信端选择</h2>
          <p>
            去微信给 Bot
            发一句话，按提示选择工作区；选好后等待中的消息会自动发送。
          </p>
        </div>
        <div className="wcp-target-side">
          {waiting > 0 && (
            <span className="wcp-chip wcp-chip-warn">{waiting} 条等待选择</span>
          )}
          {status?.picker ? (
            <span className="wcp-muted">
              微信端正在选择
              {status?.picker?.expiresAt
                ? ` · ${Math.max(
                    1,
                    Math.ceil((status.picker.expiresAt - Date.now()) / 60000),
                  )} 分钟后过期`
                : ""}
            </span>
          ) : null}
        </div>
      </div>
    );
  }
  if (!found) {
    return (
      <div className="wcp-card wcp-target-empty">
        <div>
          <span className="wcp-eyebrow">当前会话</span>
          <h2>会话不可用</h2>
          <p>
            微信端选中的会话已不存在或无法读取。重置后，下一条微信消息会重新让你选择。
          </p>
          <code className="wcp-mono">{selection.sessionId}</code>
        </div>
        <button className="wcp-btn" disabled={busy} onClick={onReset}>
          重置微信端选择
        </button>
      </div>
    );
  }
  const session = found.session;
  return (
    <div className="wcp-card wcp-target">
      <div className="wcp-target-main">
        <span className="wcp-eyebrow">当前会话</span>
        <div className="wcp-target-title">
          <span className="wcp-muted">{found.group.title}</span>
          <span className="wcp-slash">/</span>
          <h2>{session.title}</h2>
        </div>
        <div className="wcp-target-meta">
          <span
            className={session.running ? "wcp-chip wcp-chip-busy" : "wcp-chip"}
          >
            {session.running ? "执行中" : "空闲"}
          </span>
          <span className="wcp-muted">
            最近 {relativeTime(session.updatedAt)}
          </span>
          {waiting > 0 && (
            <span className="wcp-chip wcp-chip-warn">{waiting} 条等待选择</span>
          )}
        </div>
      </div>
      <div className="wcp-target-actions">
        <button className="wcp-btn wcp-btn-primary" onClick={onOpen}>
          <LinkGlyph /> 在 DSH 打开
        </button>
        <button className="wcp-btn" disabled={busy} onClick={onReset}>
          重置选择
        </button>
        <button
          className="wcp-icon-btn"
          title="复制会话 ID"
          aria-label="复制会话 ID"
          onClick={() => onCopy(session.sessionId)}
        >
          <CopyGlyph />
        </button>
      </div>
    </div>
  );
}

function InteractionCard({
  interaction,
  busy,
  answer,
  onAnswer,
  onResolve,
  onOpen,
}: {
  interaction: Interaction;
  busy: boolean;
  answer: string;
  onAnswer: (value: string) => void;
  onResolve: (decision: string, text?: string) => void;
  onOpen: () => void;
}): React.ReactElement {
  const minutes = interaction.expiresAt
    ? Math.max(0, Math.ceil((interaction.expiresAt - Date.now()) / 60000))
    : null;
  const isQuestion = interaction.kind === "question";
  return (
    <div className="wcp-confirm-card">
      <div className="wcp-confirm-head">
        <span className="wcp-confirm-icon">
          <ShieldGlyph />
        </span>
        <div>
          <div className="wcp-confirm-meta">
            <strong>{isQuestion ? "DSH 需要补充信息" : "DSH 请求确认"}</strong>
            {interaction.sessionTitle && (
              <span className="wcp-muted">· {interaction.sessionTitle}</span>
            )}
            {minutes !== null && (
              <span
                className={minutes <= 1 ? "wcp-chip wcp-chip-bad" : "wcp-chip"}
              >
                {minutes ? `${minutes} 分钟后过期` : "即将过期"}
              </span>
            )}
          </div>
          <p className="wcp-confirm-desc">{interaction.description}</p>
        </div>
      </div>
      <div className="wcp-confirm-actions">
        {isQuestion ? (
          <>
            <input
              className="wcp-input"
              value={answer}
              placeholder="输入回答"
              onChange={(event) => onAnswer(event.target.value)}
            />
            <button
              className="wcp-btn wcp-btn-primary"
              disabled={busy || !answer.trim()}
              onClick={() => onResolve("answer", answer.trim())}
            >
              提交回答
            </button>
            <button className="wcp-btn" disabled={busy} onClick={onOpen}>
              到 DSH 回答
            </button>
          </>
        ) : (
          <>
            <button
              className="wcp-btn wcp-btn-primary"
              disabled={busy}
              onClick={() => onResolve("approve")}
            >
              同意
            </button>
            <button
              className="wcp-btn wcp-btn-danger"
              disabled={busy}
              onClick={() => onResolve("deny")}
            >
              拒绝
            </button>
            <button className="wcp-btn" disabled={busy} onClick={onOpen}>
              在 DSH 查看
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function MessageRow({
  message,
  expanded,
  busy,
  onToggle,
  onStop,
  onRetry,
  onCancel,
}: {
  message: ChannelMessage;
  expanded: boolean;
  busy: boolean;
  onToggle: () => void;
  onStop: () => void;
  onRetry: () => void;
  onCancel: () => void;
}): React.ReactElement {
  const progress = message.source?.startsWith("progress:") ?? false;
  const outbound = message.direction === "out";
  const commandLike =
    !outbound &&
    (/^\//.test(message.text.trim()) || /^\d+$/.test(message.text.trim()));
  const actions =
    message.state === "failed" ||
    message.state === "uncertain" ||
    message.state === "retry_wait" ||
    message.state === "waiting_context";
  const running = message.state === "running" || message.state === "accepted";
  return (
    <article
      className={[
        "wcp-row",
        outbound ? "wcp-row-out" : "wcp-row-in",
        progress ? "wcp-row-progress" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span className="wcp-row-glyph" aria-label={outbound ? "发出" : "收到"}>
        {outbound ? <ArrowOut /> : <ArrowIn />}
      </span>
      <div className="wcp-row-body">
        <div className="wcp-row-meta">
          <span className="wcp-row-who">
            {outbound ? "DSH" : "微信"}
            {message.sessionTitle ? ` · ${message.sessionTitle}` : ""}
          </span>
          <span className="wcp-muted">{relativeTime(message.createdAt)}</span>
          <span className={`wcp-chip wcp-chip-${chipTone(message.state)}`}>
            {commandLike && message.state === "completed"
              ? "已处理"
              : statusLabel(message.state)}
          </span>
          {progress && <span className="wcp-chip">进度</span>}
        </div>
        {message.text && (
          <p className={expanded ? "wcp-row-text open" : "wcp-row-text"}>
            {message.text}
          </p>
        )}
        {message.text.length > 160 && (
          <button className="wcp-link-btn" onClick={onToggle}>
            {expanded ? "收起" : "展开"}
          </button>
        )}
        {!!message.attachments?.length && (
          <div className="wcp-media">
            {message.attachments.map((attachment) => {
              const url = attachment.url
                ? attachment.url.startsWith("http")
                  ? attachment.url
                  : attachmentUrl(attachment.id)
                : attachmentUrl(attachment.id);
              const image =
                attachment.mime?.startsWith("image/") ||
                attachment.kind === "image";
              return (
                <a
                  key={attachment.id}
                  className="wcp-attachment"
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {image ? (
                    <img src={url} alt={attachment.name} />
                  ) : (
                    <span className="wcp-file">
                      <span>{attachment.name}</span>
                      <span className="wcp-muted">
                        {formatSize(attachment.size)}
                      </span>
                    </span>
                  )}
                </a>
              );
            })}
          </div>
        )}
        {message.error && (
          <p className="wcp-row-error">{errorLabel(message.error)}</p>
        )}
        {(actions || running || message.state === "waiting_selection") && (
          <div className="wcp-row-actions">
            {actions && (
              <button
                className="wcp-link-btn"
                disabled={busy}
                onClick={onRetry}
              >
                重试
              </button>
            )}
            {actions && message.direction === "in" && (
              <button
                className="wcp-link-btn"
                disabled={busy}
                onClick={onCancel}
              >
                取消
              </button>
            )}
            {running && message.sessionId && (
              <button className="wcp-link-btn" disabled={busy} onClick={onStop}>
                停止
              </button>
            )}
            {message.state === "waiting_selection" && (
              <button
                className="wcp-link-btn"
                disabled={busy}
                onClick={onCancel}
              >
                取消
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function ConfirmDialog({
  confirm,
  busy,
  onClose,
  onConfirm,
}: {
  confirm:
    | { kind: "unbind" }
    | { kind: "reset"; waiting: number }
    | { kind: "retry"; id: string };
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}): React.ReactElement {
  const copy =
    confirm.kind === "unbind"
      ? "解绑会删除本机保存的微信账号和回复上下文。之后需要重新扫码才能使用。"
      : confirm.kind === "reset"
        ? `将清除当前工作区和会话选择，并取消 ${confirm.waiting} 条等待中的消息。运行中的任务不会被停止。`
        : "微信接口可能已接受这条消息。再次发送可能让微信收到重复消息，是否仍然发送？";
  return (
    <div className="wcp-dialog-backdrop" role="presentation" onClick={onClose}>
      <div
        className="wcp-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-label="确认操作"
        onClick={(event) => event.stopPropagation()}
      >
        <p>{copy}</p>
        <div className="wcp-dialog-actions">
          <button className="wcp-btn" onClick={onClose}>
            取消
          </button>
          <button
            className={
              confirm.kind === "retry"
                ? "wcp-btn wcp-btn-primary"
                : "wcp-btn wcp-btn-danger"
            }
            disabled={busy}
            onClick={onConfirm}
          >
            {confirm.kind === "unbind"
              ? "确认解绑"
              : confirm.kind === "reset"
                ? "确认重置"
                : "仍然发送"}
          </button>
        </div>
      </div>
    </div>
  );
}

const HELP = [
  "/switch          选择工作区/会话",
  "/more            会话列表下一页",
  "/back            返回工作区菜单",
  "/cancel          取消选择并清空等待消息",
  "/history [n]     最近 n 轮对话（默认 5，最多 20）",
  "/rename 新标题    重命名当前会话",
  "/status          连接与当前状态",
  "/stop            停止当前会话的微信任务",
  "/approve <id>    同意确认",
  "/deny <id>       拒绝确认",
  "/answer <id> 回答 回答单字段问题",
  "/help            命令速查",
].join("\n");

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const css = `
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

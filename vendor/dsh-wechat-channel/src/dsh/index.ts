import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import type {
  DshAgent,
  DshCatalog,
  DshContext,
  DshEvent,
  DshReconciliation,
  DshSession,
  DshSessionEvent,
  DshSessionSummary,
  DshSessionView,
  DshSubmission,
  DshFrame,
  DshBlock,
} from "./types.js";
export type * from "./types.js";
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
const messages = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.map(record) : [];
const textOf = (value: unknown): string =>
  messages(value)
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => String(block.text))
    .join("\n")
    .trim();
const truncate = (value: string, max: number): string => {
  const chars = Array.from(value);
  return chars.length <= max ? value : `${chars.slice(0, max - 1).join("")}…`;
};
const fileHint = (raw: string): string => {
  try {
    const args = record(JSON.parse(raw));
    const candidate = [
      args.path,
      args.file_path,
      args.filePath,
      args.fileName,
      args.file,
      args.target,
    ].find((value) => typeof value === "string" && value.trim());
    return typeof candidate === "string"
      ? basename(candidate.split("\\").join("/"))
      : "";
  } catch {
    return "";
  }
};
const describeToolCall = (name: string, raw: string): string => {
  const hint = fileHint(raw);
  const withHint = (verb: string, fallback: string) =>
    hint ? `${verb}${truncate(hint, 40)}` : fallback;
  const lower = name.toLowerCase();
  if (["read", "read_file", "readfile", "fs_read"].includes(lower))
    return withHint("正在读文件 ", "正在读文件");
  if (
    [
      "write",
      "write_file",
      "edit",
      "apply_patch",
      "strreplace",
      "fs_write",
    ].includes(lower)
  )
    return withHint("正在写文件 ", "正在写文件");
  if (
    ["bash", "shell", "exec", "run_terminal_cmd", "terminal", "pwsh"].includes(
      lower,
    )
  )
    return "正在跑命令";
  if (
    [
      "wechat_send_attachment",
      "wechat_send",
      "present",
      "deliverables",
    ].includes(lower)
  )
    return "正在准备交付";
  if (lower.includes("search") || lower.includes("web")) return "正在搜索";
  if (lower.includes("browser") || lower.includes("navigate"))
    return "正在浏览";
  return name ? `正在调用 ${truncate(name, 40)}` : "正在处理";
};

/** Replay the durable Inbox rather than mistaking an Agent-wide idle edge for a message result. */
export function reconcileEvents(
  sessionId: string,
  messageId: string,
  events: readonly DshSessionEvent[],
): DshReconciliation {
  const result: DshReconciliation = { sessionId, messageId, state: "absent" };
  const queues: Record<string, Record<string, unknown>[]> = {
    "next-turn": [],
    "next-step": [],
  };
  let openTurn: number | undefined;
  const replies: string[] = [];
  for (const event of events) {
    const data = record(event.data);
    if (event.type === "turn/start") openTurn = data.turn as number;
    if (event.type === "agent/inbox/spliced") {
      const queue = queues[String(data.target)];
      if (!queue || typeof data.start !== "number") continue;
      const inserted = messages(data.inserted);
      const removed = queue.splice(
        data.start,
        typeof data.removedCount === "number" ? data.removedCount : 0,
        ...inserted,
      );
      if (inserted.some((m) => m.id === messageId)) {
        result.state = "queued";
        result.seq = event.seq;
      }
      if (removed.some((m) => m.id === messageId)) {
        result.seq = event.seq;
        if (data.outcome === "canceled") result.state = "cancelled";
        else if (openTurn !== undefined) {
          result.state = "running";
          result.turn = openTurn;
        } else result.state = "unknown";
      }
    }
    if (event.type === "user/message" && data.id === messageId) {
      result.state = "running";
      result.turn = openTurn;
      result.seq = event.seq;
    }
    if (
      event.type === "assistant/message" &&
      result.turn !== undefined &&
      data.turn === result.turn
    ) {
      for (const block of messages(record(data.message).content))
        if (block.type === "text" && typeof block.text === "string")
          replies.push(block.text);
    }
    if (event.type === "turn/end") {
      if (result.turn === data.turn) {
        const reason = record(data.reason);
        result.state =
          reason.kind === "completed"
            ? "completed"
            : reason.kind === "aborted"
              ? "cancelled"
              : "failed";
        result.reason = String(reason.kind ?? "unknown");
        result.text = replies.join("\n\n");
        result.seq = event.seq;
      }
      openTurn = undefined;
    }
  }
  return result;
}

/**
 * 0.2 Gateway streams carry a Client-to-Host uplink beside the downlink. A
 * Gateway-owned endpoint such as `$events` hands the uplink back as soon as the
 * stream opens and drops its items, so an immediately half-closed iterator is
 * the correct companion for a Host-side consumer.
 */
async function* emptyUplink(): AsyncIterable<never> {}
export class DshAdapter {
  private readonly acquiring = new Map<string, Promise<DshAgent>>();
  private readonly watched = new Map<string, Set<string>>();
  private readonly listeners = new Set<(event: DshEvent) => void>();
  private readonly last = new Map<string, string>();
  private readonly pending = new Map<string, DshFrame["payload"]>();
  private readonly notifiedInteractions = new Set<string>();
  private readonly answered = new Set<string>();
  private readonly controller = new AbortController();
  private readonly unlisten: () => void;
  private closed = false;
  private clientId?: string;
  private interactionsStarted = false;
  private readonly ready: Promise<void>;
  private readyResolve!: () => void;
  private readyReject!: (error: unknown) => void;
  private readonly durableQueues = new Map<string, Promise<void>>();
  private readonly titleCache = new Map<
    string,
    { title: string; at: number }
  >();
  private readonly peer: {
    id: string;
    ctx: unknown;
    principal: { kind: "owner" };
    signal: AbortSignal;
    interactions: "answer";
    dispose(): Promise<void>;
  };
  constructor(private readonly context: DshContext) {
    if (
      !context.agents?.get ||
      !context.sessionController?.resolveAgent ||
      !context.sessions?.flush ||
      !context.attachments?.saveImages ||
      !context.attachments?.saveFileStream ||
      !context.sessionQuery?.listSessions ||
      !context.typertGateway?.wireStream ||
      !context.connection?.createSharedFetchHandler
    )
      throw new Error(
        "DSH_INCOMPATIBLE: requires DSH 0.2.1-rc.2 agents, sessions, attachments, sessionQuery, sessionController, typertGateway and connection",
      );
    this.peer = {
      id: "dsh-wechat-channel-host",
      ctx: context,
      principal: { kind: "owner" },
      signal: this.controller.signal,
      interactions: "answer",
      dispose: async () => {},
    };
    this.unlisten = context.on("session/event", (session, event) => {
      if (event.type === "tool/call") {
        this.publishTool(session, event);
        return;
      }
      const ids = this.watched.get(session.id);
      if (
        !ids ||
        ![
          "agent/inbox/spliced",
          "user/message",
          "assistant/message",
          "deliverables/presented",
          "turn/end",
        ].includes(event.type)
      )
        return;
      const history = session.snapshotEvents().some((e) => e.seq === event.seq)
        ? session.snapshotEvents()
        : [...session.snapshotEvents(), event];
      const values = [...ids].map((id) =>
        reconcileEvents(session.id, id, history),
      );
      const prior = this.durableQueues.get(session.id) ?? Promise.resolve();
      const next = prior
        .then(async () => {
          if (!(await this.context.sessions.flush(session)))
            throw new Error("DSH_DURABILITY_UNCONFIRMED");
          if (event.type === "deliverables/presented")
            this.publishPresented(session, event, history);
          for (const value of values) this.publish(value);
        })
        .catch((error) => {
          this.emit({
            type: "error",
            error: `DSH event durability failed: ${String(error)}`,
          });
        });
      this.durableQueues.set(session.id, next);
    });
    this.ready = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    void this.ready.catch(() => {});
  }
  subscribe(listener: (event: DshEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private emit(event: DshEvent): void {
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch {
        /* A UI observer cannot veto committed DSH input. */
      }
    }
  }
  private publish(value: DshReconciliation): void {
    const key = `${value.sessionId}/${value.messageId}`;
    const serialized = JSON.stringify(value);
    if (this.last.get(key) === serialized) return;
    this.last.set(key, serialized);
    this.emit({ type: "submission", ...value });
  }
  private publishPresented(
    session: DshSession,
    event: DshSessionEvent,
    history: readonly DshSessionEvent[],
  ): void {
    const data = record(event.data);
    if (
      event.type !== "deliverables/presented" ||
      typeof data.turn !== "number" ||
      !Number.isSafeInteger(data.turn) ||
      typeof data.callId !== "string" ||
      !session.header?.cwd
    )
      return;
    const files = messages(data.files).flatMap((file) => {
      if (typeof file.path !== "string" || !file.path.trim()) return [];
      return [
        {
          path: file.path,
          ...(typeof file.description === "string"
            ? { description: file.description }
            : {}),
        },
      ];
    });
    if (!files.length) return;
    const matches = [...(this.watched.get(session.id) ?? [])].filter(
      (id) => reconcileEvents(session.id, id, history).turn === data.turn,
    );
    if (matches.length !== 1) return;
    const messageId = matches[0]!;
    this.emit({
      type: "deliverables/presented",
      sessionId: session.id,
      messageId,
      turn: data.turn,
      callId: data.callId,
      cwd: session.header.cwd,
      files,
    });
  }
  async acquire(sessionId: string): Promise<DshAgent> {
    if (this.closed) throw new Error("DSH_ADAPTER_CLOSED");
    if (!sessionId) throw new Error("DSH_SESSION_REQUIRED");
    const existing = this.acquiring.get(sessionId);
    if (existing) return existing;
    // Match Web's model selection and Agent preset composition, including cold sessions.
    // The controller owns these Agents; disposing a channel must not dispose a desktop task.
    const loading = this.context.sessionController
      .resolveAgent(sessionId)
      .then((result) => {
        if (this.closed) throw new Error("DSH_ADAPTER_CLOSED");
        if ("error" in result) throw result.error;
        return result.agent;
      })
      .finally(() => this.acquiring.delete(sessionId));
    this.acquiring.set(sessionId, loading);
    return loading;
  }
  async getTargets(): Promise<
    { sessionId: string; cwd?: string; status: string }[]
  > {
    const live = this.context.agents.list().map((agent) => ({
      sessionId: agent.id,
      cwd: agent.session.header?.cwd,
      status: agent.status,
    }));
    const records = await this.context.sessionQuery.listSessions(
      this.controller.signal,
    );
    const all = new Map(
      records
        .filter((item) => item.header.origin !== "subagent")
        .map((item) => [
          item.header.id,
          { sessionId: item.header.id, cwd: item.header.cwd, status: "idle" },
        ]),
    );
    for (const item of live) all.set(item.sessionId, item);
    return [...all.values()];
  }
  private publishTool(session: DshSession, event: DshSessionEvent): void {
    const ids = this.watched.get(session.id);
    if (!ids?.size) return;
    const data = record(event.data);
    if (typeof data.turn !== "number") return;
    const history = session.snapshotEvents().some((e) => e.seq === event.seq)
      ? session.snapshotEvents()
      : [...session.snapshotEvents(), event];
    for (const id of ids) {
      const value = reconcileEvents(session.id, id, history);
      if (value.state !== "running" || value.turn !== data.turn) continue;
      this.emit({
        type: "tool",
        sessionId: session.id,
        messageId: id,
        turn: data.turn,
        name: String(data.name ?? ""),
        step: describeToolCall(
          String(data.name ?? ""),
          String(data.arguments ?? ""),
        ),
      });
      return;
    }
  }
  /** Workspaces and visible Sessions for the WeChat menu and the side page. */
  async getCatalog(currentSessionId?: string): Promise<DshCatalog> {
    const registry = this.context.workspaceRegistry;
    const workspaces = registry?.list() ?? [];
    const summaries: DshSessionSummary[] = this.context.sessionController.list
      ? await this.context.sessionController
          .list({}, this.controller.signal)
          .then((result) => result.items)
          .catch(() => [])
      : await this.context.sessionQuery
          .listSessions(this.controller.signal)
          .then((records) =>
            records.map((record) => ({
              sessionId: record.header.id,
              updatedAt: record.header.createdAt ?? 0,
              running:
                this.context.agents.get(record.header.id)?.status === "running",
              blank: false,
              ...(record.header.cwd ? { cwd: record.header.cwd } : {}),
              ...(record.header.origin === "subagent"
                ? { origin: "subagent" as const }
                : {}),
            })),
          )
          .catch(() => []);
    const archived = new Set(registry?.archivedSessionIds ?? []);
    const visible = summaries.filter(
      (item) =>
        item.origin !== "subagent" &&
        !archived.has(item.sessionId) &&
        (!item.blank || item.sessionId === currentSessionId),
    );
    const titles = new Map<string, string>();
    const titleTargets = [...visible]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 60);
    if (titleTargets.length && this.context.sessionQuery.readTitleSnapshots) {
      const observed = await this.context.sessionQuery
        .readTitleSnapshots(
          titleTargets.map((item) => item.sessionId),
          this.controller.signal,
        )
        .catch(() => []);
      for (const item of observed)
        if (item.status === "fulfilled" && item.value.title?.title)
          titles.set(item.sessionId, item.value.title.title);
    }
    const toView = (item: DshSessionSummary): DshSessionView => ({
      sessionId: item.sessionId,
      title: titles.get(item.sessionId) ?? "未命名会话",
      ...(item.cwd ? { cwd: item.cwd } : {}),
      updatedAt: item.updatedAt,
      running: item.running,
      blank: item.blank,
      current: item.sessionId === currentSessionId,
    });
    const ordered = [...visible].sort((a, b) => b.updatedAt - a.updatedAt);
    const grouped = new Map<string, DshSessionView[]>();
    const other: DshSessionView[] = [];
    for (const item of ordered) {
      const workspace = workspaces.find((w) =>
        w.sessionIds.includes(item.sessionId),
      );
      if (!workspace) {
        other.push(toView(item));
        continue;
      }
      const list = grouped.get(workspace.id) ?? [];
      list.push(toView(item));
      grouped.set(workspace.id, list);
    }
    const workspaceViews: DshCatalog["workspaces"] = [];
    for (const workspace of workspaces) {
      let available = true;
      try {
        available = (await workspace.status()) === "ok";
      } catch {
        available = false;
      }
      const sessions = grouped.get(workspace.id) ?? [];
      workspaceViews.push({
        workspaceId: workspace.id,
        title: workspace.title,
        path: workspace.path,
        available,
        sessions,
        total: sessions.length,
      });
    }
    return {
      workspaces: workspaceViews,
      other: other.length
        ? {
            workspaceId: null,
            title: "其他会话",
            available: false,
            sessions: other,
            total: other.length,
          }
        : null,
      updatedAt: Date.now(),
    };
  }
  /** Latest durable title, cheap enough to call around a terminal message. */
  async title(sessionId: string): Promise<string | undefined> {
    const cached = this.titleCache.get(sessionId);
    if (cached && Date.now() - cached.at < 60_000) return cached.title;
    if (!this.context.sessionQuery.readTitleSnapshots) return undefined;
    const observed = await this.context.sessionQuery
      .readTitleSnapshots([sessionId], this.controller.signal)
      .catch(() => []);
    const item = observed[0];
    if (item?.status === "fulfilled" && item.value.title?.title) {
      this.titleCache.set(sessionId, {
        title: item.value.title.title,
        at: Date.now(),
      });
      return item.value.title.title;
    }
    return undefined;
  }
  async workspaceForCwd(
    cwd?: string,
  ): Promise<
    { id: string; title: string; path: string; available: boolean } | undefined
  > {
    if (!cwd) return undefined;
    const workspace = this.context.workspaceRegistry
      ?.list()
      .find((item) => item.path === cwd);
    if (!workspace) return undefined;
    let available = true;
    try {
      available = (await workspace.status()) === "ok";
    } catch {
      available = false;
    }
    return {
      id: workspace.id,
      title: workspace.title,
      path: workspace.path,
      available,
    };
  }
  /** Create a Session in one workspace directory, using DSH's default preset/model. */
  async createSession(cwd: string): Promise<string> {
    if (!this.context.sessionController.create)
      throw new Error("DSH_CREATE_UNAVAILABLE");
    const workspace = this.context.workspaceRegistry
      ?.list()
      .find((item) => item.path === cwd);
    const created = await this.context.sessionController.create(
      workspace ? { workspaceId: workspace.id } : { cwd },
    );
    const sessionId = created.sessionId;
    if (workspace) {
      try {
        await workspace.attachSession(sessionId);
      } catch {
        /* The Session exists; workspace accounting is best effort. */
      }
    }
    return sessionId;
  }
  async renameSession(sessionId: string, title: string): Promise<void> {
    const service = this.context.sessionTitle;
    if (!service?.rename) throw new Error("DSH_RENAME_UNAVAILABLE");
    const agent = await this.acquire(sessionId);
    await service.rename(agent.session, title);
    this.titleCache.delete(sessionId);
  }
  /** Last `turns` completed textual turns, newest last, for `/history`. */
  async history(sessionId: string, turns: number): Promise<string> {
    if (!this.context.sessionController.inspect)
      throw new Error("DSH_HISTORY_UNAVAILABLE");
    const inspected = await this.context.sessionController.inspect(
      sessionId,
      this.controller.signal,
    );
    const byTurn = new Map<
      number,
      { user: string[]; assistant: string[]; ended: boolean }
    >();
    const at = (turn: number) => {
      let value = byTurn.get(turn);
      if (!value) {
        value = { user: [], assistant: [], ended: false };
        byTurn.set(turn, value);
      }
      return value;
    };
    let current = 0;
    for (const event of inspected.events) {
      const data = record(event.data);
      if (event.type === "turn/start" && typeof data.turn === "number")
        current = data.turn;
      if (event.type === "user/message") {
        const text = textOf(data.content);
        if (text && record(data.source).kind === "user")
          at(current).user.push(text);
      }
      if (event.type === "assistant/message" && typeof data.turn === "number") {
        const text = textOf(record(data.message).content);
        if (text) at(data.turn).assistant.push(text);
      }
      if (event.type === "turn/end" && typeof data.turn === "number")
        at(data.turn).ended = true;
    }
    return [...byTurn.entries()]
      .filter(([, value]) => value.user.length > 0 && value.ended)
      .sort((a, b) => a[0] - b[0])
      .slice(-Math.max(1, Math.min(turns, 20)))
      .map(
        ([, value]) =>
          `你：${truncate(value.user.join("\n"), 500)}\n助手：${truncate(
            value.assistant.join("\n") || "（无文本输出）",
            800,
          )}`,
      )
      .join("\n\n");
  }
  currentSubmission(agent: DshAgent): string | undefined {
    if (this.context.agents.get(agent.id) !== agent) return undefined;
    return [...(this.watched.get(agent.id) ?? [])].find(
      (id) =>
        reconcileEvents(agent.id, id, agent.session.snapshotEvents()).state ===
        "running",
    );
  }
  async watch(
    sessionId: string,
    messageId: string,
  ): Promise<DshReconciliation> {
    const ids = this.watched.get(sessionId) ?? new Set<string>();
    ids.add(messageId);
    this.watched.set(sessionId, ids);
    const agent = await this.acquire(sessionId);
    if (!this.interactionsStarted) {
      this.interactionsStarted = true;
      void this.consumeInteractions();
    }
    await this.ready;
    await this.durableQueues.get(sessionId);
    const state = await this.reconcile(sessionId, messageId);
    if (
      state.state !== "absent" &&
      !(await this.context.sessions.flush(agent.session))
    )
      throw new Error("DSH_DURABILITY_UNCONFIRMED");
    const history = agent.session.snapshotEvents();
    for (const event of history)
      if (event.type === "deliverables/presented")
        this.publishPresented(agent.session, event, history);
    this.publish(state);
    for (const [rpcId, payload] of this.pending)
      this.publishInteraction(rpcId, payload);
    return state;
  }
  async reconcile(
    sessionId: string,
    messageId: string,
  ): Promise<DshReconciliation> {
    const agent = await this.acquire(sessionId);
    const result = reconcileEvents(
      sessionId,
      messageId,
      agent.session.snapshotEvents(),
    );
    if (
      result.state !== "absent" &&
      !(await this.context.sessions.flush(agent.session))
    )
      throw new Error("DSH_DURABILITY_UNCONFIRMED");
    return result;
  }
  async submit(input: DshSubmission): Promise<DshReconciliation> {
    if (!input.messageId || !input.sessionId)
      throw new Error("DSH_INPUT_ID_REQUIRED");
    const agent = await this.acquire(input.sessionId);
    const existing = await this.watch(input.sessionId, input.messageId);
    if (existing.state !== "absent") return existing;
    const content: DshBlock[] = [];
    if (input.text?.trim()) content.push({ type: "text", text: input.text });
    for (const attachment of input.attachments ?? []) {
      if (!isAbsolute(attachment.path))
        throw new Error("DSH_ATTACHMENT_PATH_MUST_BE_ABSOLUTE");
      if (attachment.kind === "image") {
        const [ref] = await this.context.attachments.saveImages([
          {
            data: await readFile(attachment.path),
            mediaType: attachment.mediaType,
            name: attachment.name,
          },
        ]);
        if (!ref) throw new Error("DSH_ATTACHMENT_SAVE_FAILED");
        content.push({ type: "image", attachment: ref });
      } else {
        const ref = await this.context.attachments.saveFileStream({
          data: createReadStream(attachment.path),
          name: attachment.name,
          signal: this.controller.signal,
        });
        content.push({ type: "file", attachment: ref });
      }
    }
    if (!content.length) throw new Error("DSH_EMPTY_MESSAGE");
    // Recheck after attachment I/O so concurrent retries cannot enqueue this identity twice.
    const again = reconcileEvents(
      input.sessionId,
      input.messageId,
      agent.session.snapshotEvents(),
    );
    if (again.state !== "absent") return again;
    agent.followup({
      id: input.messageId,
      role: "user",
      source: { kind: "user" },
      content,
    });
    // DSH 0.2.1 may append the inbox splice asynchronously; wait briefly so the
    // submission is not misclassified as absent and left uncertain.
    for (let attempt = 0; attempt < 40; attempt++) {
      const state = await this.reconcile(input.sessionId, input.messageId);
      if (state.state !== "absent") return state;
      await delay(50);
    }
    return this.reconcile(input.sessionId, input.messageId);
  }
  async cancel(sessionId: string, messageId: string): Promise<boolean> {
    if (!this.watched.get(sessionId)?.has(messageId)) return false;
    const agent = await this.acquire(sessionId);
    if (agent.inbox.remove(messageId)) {
      if (!(await this.context.sessions.flush(agent.session)))
        throw new Error("DSH_DURABILITY_UNCONFIRMED");
      return true;
    }
    const state = reconcileEvents(
      sessionId,
      messageId,
      agent.session.snapshotEvents(),
    );
    if (state.state !== "running") return false;
    agent.cancel({ kind: "user" }, { keepInbox: true });
    return true;
  }
  private async openInteractions(): Promise<AsyncIterable<unknown>> {
    // api-remotes registers the source after the Gateway service exists. Bound the boot race.
    for (let attempt = 0; ; attempt++) {
      let iterator: AsyncIterator<unknown> | undefined;
      try {
        const stream = await this.context.typertGateway.wireStream.open(
          "$events",
          { args: {} },
          emptyUplink(),
          this.peer,
          this.controller.signal,
        );
        iterator = stream[Symbol.asyncIterator]();
        const first = await iterator.next();
        if (first.done)
          throw new Error("DSH interaction stream ended before readiness");
        const active = iterator;
        return (async function* () {
          try {
            yield first.value;
            while (true) {
              const item = await active.next();
              if (item.done) return;
              yield item.value;
            }
          } finally {
            await active.return?.();
          }
        })();
      } catch (error) {
        await iterator?.return?.();
        if (
          attempt >= 49 ||
          this.controller.signal.aborted ||
          record(error).code !== "gateway/service-unavailable"
        )
          throw error;
        await delay(100, undefined, { signal: this.controller.signal });
      }
    }
  }
  private async consumeInteractions(): Promise<void> {
    try {
      const stream = await this.openInteractions();
      for await (const raw of stream) {
        const frame = record(raw);
        if (frame.type === "ready" && typeof frame.clientId === "string") {
          this.clientId = frame.clientId;
          this.readyResolve();
          continue;
        }
        const rpcId = String(frame.eventId ?? "");
        if (frame.type === "cancel") {
          const payload = this.pending.get(rpcId);
          this.pending.delete(rpcId);
          this.notifiedInteractions.delete(rpcId);
          this.answered.delete(rpcId);
          if (payload?.sessionId)
            this.emit({
              type: "interaction-resolved",
              sessionId: payload.sessionId,
              rpcId,
              payload,
            });
          continue;
        }
        if (frame.type !== "waterfall") continue;
        const sessionId = String(frame.agentId ?? "");
        const supported =
          frame.event === "approval/request" ||
          frame.event === "user-questions/request";
        if (!supported || !this.watched.has(sessionId)) {
          await this.sendOutcome(rpcId, { kind: "next" });
          continue;
        }
        const payload: DshFrame["payload"] = {
          ...record(frame.request),
          sessionId,
          type:
            frame.event === "approval/request"
              ? "approval/requested"
              : "question/requested",
        };
        this.pending.set(rpcId, payload);
        const agent = this.context.agents.get(sessionId);
        if (agent && !(await this.context.sessions.flush(agent.session)))
          throw new Error("DSH_DURABILITY_UNCONFIRMED");
        this.publishInteraction(rpcId, payload);
        // Do not hold a desktop-originated interaction simply because its session is bound.
        if (!this.notifiedInteractions.has(rpcId)) {
          this.pending.delete(rpcId);
          await this.sendOutcome(rpcId, { kind: "next" });
        }
      }
      if (!this.closed) throw new Error("DSH interaction stream ended");
    } catch (error) {
      this.readyReject(error);
      if (!this.closed)
        this.emit({
          type: "error",
          error: `DSH interaction stream stopped: ${String(error)}`,
        });
    }
  }
  private async sendOutcome(rpcId: string, outcome: unknown): Promise<void> {
    if (!this.clientId) throw new Error("DSH_INTERACTION_STREAM_NOT_READY");
    // Official in-process carrier: same Gateway arbiter as desktop clients, no HTTP/token loopback.
    const response = await this.context.connection
      .createSharedFetchHandler("/api")
      .fetch(
        new Request("http://localhost/api/$events/result", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            type: "client-request",
            rpcId: randomUUID(),
            method: "$events/result",
            payload: {
              args: { clientId: this.clientId, eventId: rpcId, outcome },
            },
          }),
        }),
        this.peer,
      );
    const body = record(await response.json());
    if (!response.ok || record(body.result).ok !== true)
      throw new Error("DSH_INTERACTION_RESPONSE_FAILED");
  }
  private publishInteraction(
    rpcId: string,
    payload: DshFrame["payload"],
  ): void {
    const sessionId = payload.sessionId;
    if (!sessionId || this.notifiedInteractions.has(rpcId)) return;
    const agent = this.context.agents.get(sessionId);
    if (!agent) return;
    const messageId = [...(this.watched.get(sessionId) ?? [])].find(
      (id) =>
        reconcileEvents(sessionId, id, agent.session.snapshotEvents()).state ===
        "running",
    );
    if (!messageId) return;
    this.notifiedInteractions.add(rpcId);
    this.emit({
      type: "interaction",
      sessionId,
      messageId,
      rpcId,
      kind: payload.type === "approval/requested" ? "approval" : "question",
      payload,
    });
  }
  async answerApproval(
    rpcId: string,
    outcome: "allowed-once" | "rejected",
  ): Promise<boolean> {
    if (outcome !== "allowed-once" && outcome !== "rejected")
      throw new Error("INVALID_APPROVAL_OUTCOME");
    const pending = this.pending.get(rpcId);
    if (
      !this.notifiedInteractions.has(rpcId) ||
      !pending ||
      pending.type !== "approval/requested"
    )
      return false;
    return this.answer(rpcId, outcome);
  }
  async answerQuestions(rpcId: string, answer: unknown): Promise<boolean> {
    const pending = this.pending.get(rpcId);
    if (
      !this.notifiedInteractions.has(rpcId) ||
      !pending ||
      pending.type !== "question/requested"
    )
      return false;
    return this.answer(rpcId, answer);
  }
  private async answer(rpcId: string, value: unknown): Promise<boolean> {
    // Reserve before yielding, but retain pending until the shared arbiter's cancel frame.
    // An uncertain transport failure is never automatically retried.
    if (!this.pending.has(rpcId) || this.answered.has(rpcId)) return false;
    this.answered.add(rpcId);
    await this.sendOutcome(rpcId, { kind: "result", value });
    return true;
  }

  async dispose(): Promise<void> {
    this.closed = true;
    this.controller.abort();
    this.unlisten();
    await Promise.allSettled([...this.durableQueues.values()]);
    await Promise.allSettled([...this.acquiring.values()]);
    this.listeners.clear();
    this.pending.clear();
  }
}

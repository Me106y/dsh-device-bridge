// src/host/index.ts
import { join as join4, resolve as resolve2 } from "node:path";
import { homedir } from "node:os";
import {
  mkdirSync as mkdirSync3,
  openSync,
  closeSync,
  readFileSync as readFileSync2,
  writeFileSync as writeFileSync2,
  unlinkSync
} from "node:fs";

// src/dsh/index.ts
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { randomUUID } from "node:crypto";
var record = (value) => value !== null && typeof value === "object" ? value : {};
var messages = (value) => Array.isArray(value) ? value.map(record) : [];
var textOf = (value) => messages(value).filter((block) => block.type === "text" && typeof block.text === "string").map((block) => String(block.text)).join("\n").trim();
var truncate = (value, max) => {
  const chars = Array.from(value);
  return chars.length <= max ? value : `${chars.slice(0, max - 1).join("")}\u2026`;
};
var fileHint = (raw) => {
  try {
    const args = record(JSON.parse(raw));
    const candidate = [
      args.path,
      args.file_path,
      args.filePath,
      args.fileName,
      args.file,
      args.target
    ].find((value) => typeof value === "string" && value.trim());
    return typeof candidate === "string" ? basename(candidate.split("\\").join("/")) : "";
  } catch {
    return "";
  }
};
var describeToolCall = (name2, raw) => {
  const hint = fileHint(raw);
  const withHint = (verb, fallback) => hint ? `${verb}${truncate(hint, 40)}` : fallback;
  const lower = name2.toLowerCase();
  if (["read", "read_file", "readfile", "fs_read"].includes(lower))
    return withHint("\u6B63\u5728\u8BFB\u6587\u4EF6 ", "\u6B63\u5728\u8BFB\u6587\u4EF6");
  if ([
    "write",
    "write_file",
    "edit",
    "apply_patch",
    "strreplace",
    "fs_write"
  ].includes(lower))
    return withHint("\u6B63\u5728\u5199\u6587\u4EF6 ", "\u6B63\u5728\u5199\u6587\u4EF6");
  if (["bash", "shell", "exec", "run_terminal_cmd", "terminal", "pwsh"].includes(
    lower
  ))
    return "\u6B63\u5728\u8DD1\u547D\u4EE4";
  if ([
    "wechat_send_attachment",
    "wechat_send",
    "present",
    "deliverables"
  ].includes(lower))
    return "\u6B63\u5728\u51C6\u5907\u4EA4\u4ED8";
  if (lower.includes("search") || lower.includes("web")) return "\u6B63\u5728\u641C\u7D22";
  if (lower.includes("browser") || lower.includes("navigate"))
    return "\u6B63\u5728\u6D4F\u89C8";
  return name2 ? `\u6B63\u5728\u8C03\u7528 ${truncate(name2, 40)}` : "\u6B63\u5728\u5904\u7406";
};
function reconcileEvents(sessionId, messageId, events) {
  const result = { sessionId, messageId, state: "absent" };
  const queues = {
    "next-turn": [],
    "next-step": []
  };
  let openTurn;
  const replies = [];
  for (const event of events) {
    const data = record(event.data);
    if (event.type === "turn/start") openTurn = data.turn;
    if (event.type === "agent/inbox/spliced") {
      const queue = queues[String(data.target)];
      if (!queue || typeof data.start !== "number") continue;
      const inserted = messages(data.inserted);
      const removed = queue.splice(
        data.start,
        typeof data.removedCount === "number" ? data.removedCount : 0,
        ...inserted
      );
      if (inserted.some((m) => m.id === messageId)) {
        result.state = "queued";
        result.seq = event.seq;
      }
      if (removed.some((m) => m.id === messageId)) {
        result.seq = event.seq;
        if (data.outcome === "canceled") result.state = "cancelled";
        else if (openTurn !== void 0) {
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
    if (event.type === "assistant/message" && result.turn !== void 0 && data.turn === result.turn) {
      for (const block of messages(record(data.message).content))
        if (block.type === "text" && typeof block.text === "string")
          replies.push(block.text);
    }
    if (event.type === "turn/end") {
      if (result.turn === data.turn) {
        const reason = record(data.reason);
        result.state = reason.kind === "completed" ? "completed" : reason.kind === "aborted" ? "cancelled" : "failed";
        result.reason = String(reason.kind ?? "unknown");
        result.text = replies.join("\n\n");
        result.seq = event.seq;
      }
      openTurn = void 0;
    }
  }
  return result;
}
async function* emptyUplink() {
}
var DshAdapter = class {
  constructor(context) {
    this.context = context;
    if (!context.agents?.get || !context.sessionController?.resolveAgent || !context.sessions?.flush || !context.attachments?.saveImages || !context.attachments?.saveFileStream || !context.sessionQuery?.listSessions || !context.typertGateway?.wireStream || !context.connection?.createSharedFetchHandler)
      throw new Error(
        "DSH_INCOMPATIBLE: requires DSH 0.2.1-rc.2 agents, sessions, attachments, sessionQuery, sessionController, typertGateway and connection"
      );
    this.peer = {
      id: "dsh-wechat-channel-host",
      ctx: context,
      principal: { kind: "owner" },
      signal: this.controller.signal,
      interactions: "answer",
      dispose: async () => {
      }
    };
    this.unlisten = context.on("session/event", (session, event) => {
      if (event.type === "tool/call") {
        this.publishTool(session, event);
        return;
      }
      const ids = this.watched.get(session.id);
      if (!ids || ![
        "agent/inbox/spliced",
        "user/message",
        "assistant/message",
        "deliverables/presented",
        "turn/end"
      ].includes(event.type))
        return;
      const history = session.snapshotEvents().some((e) => e.seq === event.seq) ? session.snapshotEvents() : [...session.snapshotEvents(), event];
      const values = [...ids].map(
        (id) => reconcileEvents(session.id, id, history)
      );
      const prior = this.durableQueues.get(session.id) ?? Promise.resolve();
      const next = prior.then(async () => {
        if (!await this.context.sessions.flush(session))
          throw new Error("DSH_DURABILITY_UNCONFIRMED");
        if (event.type === "deliverables/presented")
          this.publishPresented(session, event, history);
        for (const value of values) this.publish(value);
      }).catch((error) => {
        this.emit({
          type: "error",
          error: `DSH event durability failed: ${String(error)}`
        });
      });
      this.durableQueues.set(session.id, next);
    });
    this.ready = new Promise((resolve3, reject) => {
      this.readyResolve = resolve3;
      this.readyReject = reject;
    });
    void this.ready.catch(() => {
    });
  }
  acquiring = /* @__PURE__ */ new Map();
  watched = /* @__PURE__ */ new Map();
  listeners = /* @__PURE__ */ new Set();
  last = /* @__PURE__ */ new Map();
  pending = /* @__PURE__ */ new Map();
  notifiedInteractions = /* @__PURE__ */ new Set();
  answered = /* @__PURE__ */ new Set();
  controller = new AbortController();
  unlisten;
  closed = false;
  clientId;
  interactionsStarted = false;
  ready;
  readyResolve;
  readyReject;
  durableQueues = /* @__PURE__ */ new Map();
  titleCache = /* @__PURE__ */ new Map();
  peer;
  subscribe(listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  emit(event) {
    for (const fn of this.listeners) {
      try {
        fn(event);
      } catch {
      }
    }
  }
  publish(value) {
    const key = `${value.sessionId}/${value.messageId}`;
    const serialized = JSON.stringify(value);
    if (this.last.get(key) === serialized) return;
    this.last.set(key, serialized);
    this.emit({ type: "submission", ...value });
  }
  publishPresented(session, event, history) {
    const data = record(event.data);
    if (event.type !== "deliverables/presented" || typeof data.turn !== "number" || !Number.isSafeInteger(data.turn) || typeof data.callId !== "string" || !session.header?.cwd)
      return;
    const files = messages(data.files).flatMap((file) => {
      if (typeof file.path !== "string" || !file.path.trim()) return [];
      return [
        {
          path: file.path,
          ...typeof file.description === "string" ? { description: file.description } : {}
        }
      ];
    });
    if (!files.length) return;
    const matches = [...this.watched.get(session.id) ?? []].filter(
      (id) => reconcileEvents(session.id, id, history).turn === data.turn
    );
    if (matches.length !== 1) return;
    const messageId = matches[0];
    this.emit({
      type: "deliverables/presented",
      sessionId: session.id,
      messageId,
      turn: data.turn,
      callId: data.callId,
      cwd: session.header.cwd,
      files
    });
  }
  async acquire(sessionId) {
    if (this.closed) throw new Error("DSH_ADAPTER_CLOSED");
    if (!sessionId) throw new Error("DSH_SESSION_REQUIRED");
    const existing = this.acquiring.get(sessionId);
    if (existing) return existing;
    const loading = this.context.sessionController.resolveAgent(sessionId).then((result) => {
      if (this.closed) throw new Error("DSH_ADAPTER_CLOSED");
      if ("error" in result) throw result.error;
      return result.agent;
    }).finally(() => this.acquiring.delete(sessionId));
    this.acquiring.set(sessionId, loading);
    return loading;
  }
  async getTargets() {
    const live = this.context.agents.list().map((agent) => ({
      sessionId: agent.id,
      cwd: agent.session.header?.cwd,
      status: agent.status
    }));
    const records = await this.context.sessionQuery.listSessions(
      this.controller.signal
    );
    const all = new Map(
      records.filter((item) => item.header.origin !== "subagent").map((item) => [
        item.header.id,
        { sessionId: item.header.id, cwd: item.header.cwd, status: "idle" }
      ])
    );
    for (const item of live) all.set(item.sessionId, item);
    return [...all.values()];
  }
  publishTool(session, event) {
    const ids = this.watched.get(session.id);
    if (!ids?.size) return;
    const data = record(event.data);
    if (typeof data.turn !== "number") return;
    const history = session.snapshotEvents().some((e) => e.seq === event.seq) ? session.snapshotEvents() : [...session.snapshotEvents(), event];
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
          String(data.arguments ?? "")
        )
      });
      return;
    }
  }
  /** Workspaces and visible Sessions for the WeChat menu and the side page. */
  async getCatalog(currentSessionId) {
    const registry = this.context.workspaceRegistry;
    const workspaces = registry?.list() ?? [];
    const summaries = this.context.sessionController.list ? await this.context.sessionController.list({}, this.controller.signal).then((result) => result.items).catch(() => []) : await this.context.sessionQuery.listSessions(this.controller.signal).then(
      (records) => records.map((record2) => ({
        sessionId: record2.header.id,
        updatedAt: record2.header.createdAt ?? 0,
        running: this.context.agents.get(record2.header.id)?.status === "running",
        blank: false,
        ...record2.header.cwd ? { cwd: record2.header.cwd } : {},
        ...record2.header.origin === "subagent" ? { origin: "subagent" } : {}
      }))
    ).catch(() => []);
    const archived = new Set(registry?.archivedSessionIds ?? []);
    const visible = summaries.filter(
      (item) => item.origin !== "subagent" && !archived.has(item.sessionId) && (!item.blank || item.sessionId === currentSessionId)
    );
    const titles = /* @__PURE__ */ new Map();
    const titleTargets = [...visible].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 60);
    if (titleTargets.length && this.context.sessionQuery.readTitleSnapshots) {
      const observed = await this.context.sessionQuery.readTitleSnapshots(
        titleTargets.map((item) => item.sessionId),
        this.controller.signal
      ).catch(() => []);
      for (const item of observed)
        if (item.status === "fulfilled" && item.value.title?.title)
          titles.set(item.sessionId, item.value.title.title);
    }
    const toView = (item) => ({
      sessionId: item.sessionId,
      title: titles.get(item.sessionId) ?? "\u672A\u547D\u540D\u4F1A\u8BDD",
      ...item.cwd ? { cwd: item.cwd } : {},
      updatedAt: item.updatedAt,
      running: item.running,
      blank: item.blank,
      current: item.sessionId === currentSessionId
    });
    const ordered = [...visible].sort((a, b) => b.updatedAt - a.updatedAt);
    const grouped = /* @__PURE__ */ new Map();
    const other = [];
    for (const item of ordered) {
      const workspace = workspaces.find(
        (w) => w.sessionIds.includes(item.sessionId)
      );
      if (!workspace) {
        other.push(toView(item));
        continue;
      }
      const list = grouped.get(workspace.id) ?? [];
      list.push(toView(item));
      grouped.set(workspace.id, list);
    }
    const workspaceViews = [];
    for (const workspace of workspaces) {
      let available = true;
      try {
        available = await workspace.status() === "ok";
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
        total: sessions.length
      });
    }
    return {
      workspaces: workspaceViews,
      other: other.length ? {
        workspaceId: null,
        title: "\u5176\u4ED6\u4F1A\u8BDD",
        available: false,
        sessions: other,
        total: other.length
      } : null,
      updatedAt: Date.now()
    };
  }
  /** Latest durable title, cheap enough to call around a terminal message. */
  async title(sessionId) {
    const cached = this.titleCache.get(sessionId);
    if (cached && Date.now() - cached.at < 6e4) return cached.title;
    if (!this.context.sessionQuery.readTitleSnapshots) return void 0;
    const observed = await this.context.sessionQuery.readTitleSnapshots([sessionId], this.controller.signal).catch(() => []);
    const item = observed[0];
    if (item?.status === "fulfilled" && item.value.title?.title) {
      this.titleCache.set(sessionId, {
        title: item.value.title.title,
        at: Date.now()
      });
      return item.value.title.title;
    }
    return void 0;
  }
  async workspaceForCwd(cwd) {
    if (!cwd) return void 0;
    const workspace = this.context.workspaceRegistry?.list().find((item) => item.path === cwd);
    if (!workspace) return void 0;
    let available = true;
    try {
      available = await workspace.status() === "ok";
    } catch {
      available = false;
    }
    return {
      id: workspace.id,
      title: workspace.title,
      path: workspace.path,
      available
    };
  }
  /** Create a Session in one workspace directory, using DSH's default preset/model. */
  async createSession(cwd) {
    if (!this.context.sessionController.create)
      throw new Error("DSH_CREATE_UNAVAILABLE");
    const workspace = this.context.workspaceRegistry?.list().find((item) => item.path === cwd);
    const created = await this.context.sessionController.create(
      workspace ? { workspaceId: workspace.id } : { cwd }
    );
    const sessionId = created.sessionId;
    if (workspace) {
      try {
        await workspace.attachSession(sessionId);
      } catch {
      }
    }
    return sessionId;
  }
  async renameSession(sessionId, title) {
    const service = this.context.sessionTitle;
    if (!service?.rename) throw new Error("DSH_RENAME_UNAVAILABLE");
    const agent = await this.acquire(sessionId);
    await service.rename(agent.session, title);
    this.titleCache.delete(sessionId);
  }
  /** Last `turns` completed textual turns, newest last, for `/history`. */
  async history(sessionId, turns) {
    if (!this.context.sessionController.inspect)
      throw new Error("DSH_HISTORY_UNAVAILABLE");
    const inspected = await this.context.sessionController.inspect(
      sessionId,
      this.controller.signal
    );
    const byTurn = /* @__PURE__ */ new Map();
    const at = (turn) => {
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
    return [...byTurn.entries()].filter(([, value]) => value.user.length > 0 && value.ended).sort((a, b) => a[0] - b[0]).slice(-Math.max(1, Math.min(turns, 20))).map(
      ([, value]) => `\u4F60\uFF1A${truncate(value.user.join("\n"), 500)}
\u52A9\u624B\uFF1A${truncate(
        value.assistant.join("\n") || "\uFF08\u65E0\u6587\u672C\u8F93\u51FA\uFF09",
        800
      )}`
    ).join("\n\n");
  }
  currentSubmission(agent) {
    if (this.context.agents.get(agent.id) !== agent) return void 0;
    return [...this.watched.get(agent.id) ?? []].find(
      (id) => reconcileEvents(agent.id, id, agent.session.snapshotEvents()).state === "running"
    );
  }
  async watch(sessionId, messageId) {
    const ids = this.watched.get(sessionId) ?? /* @__PURE__ */ new Set();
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
    if (state.state !== "absent" && !await this.context.sessions.flush(agent.session))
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
  async reconcile(sessionId, messageId) {
    const agent = await this.acquire(sessionId);
    const result = reconcileEvents(
      sessionId,
      messageId,
      agent.session.snapshotEvents()
    );
    if (result.state !== "absent" && !await this.context.sessions.flush(agent.session))
      throw new Error("DSH_DURABILITY_UNCONFIRMED");
    return result;
  }
  async submit(input) {
    if (!input.messageId || !input.sessionId)
      throw new Error("DSH_INPUT_ID_REQUIRED");
    const agent = await this.acquire(input.sessionId);
    const existing = await this.watch(input.sessionId, input.messageId);
    if (existing.state !== "absent") return existing;
    const content = [];
    if (input.text?.trim()) content.push({ type: "text", text: input.text });
    for (const attachment of input.attachments ?? []) {
      if (!isAbsolute(attachment.path))
        throw new Error("DSH_ATTACHMENT_PATH_MUST_BE_ABSOLUTE");
      if (attachment.kind === "image") {
        const [ref] = await this.context.attachments.saveImages([
          {
            data: await readFile(attachment.path),
            mediaType: attachment.mediaType,
            name: attachment.name
          }
        ]);
        if (!ref) throw new Error("DSH_ATTACHMENT_SAVE_FAILED");
        content.push({ type: "image", attachment: ref });
      } else {
        const ref = await this.context.attachments.saveFileStream({
          data: createReadStream(attachment.path),
          name: attachment.name,
          signal: this.controller.signal
        });
        content.push({ type: "file", attachment: ref });
      }
    }
    if (!content.length) throw new Error("DSH_EMPTY_MESSAGE");
    const again = reconcileEvents(
      input.sessionId,
      input.messageId,
      agent.session.snapshotEvents()
    );
    if (again.state !== "absent") return again;
    agent.followup({
      id: input.messageId,
      role: "user",
      source: { kind: "user" },
      content
    });
    for (let attempt = 0; attempt < 40; attempt++) {
      const state = await this.reconcile(input.sessionId, input.messageId);
      if (state.state !== "absent") return state;
      await delay(50);
    }
    return this.reconcile(input.sessionId, input.messageId);
  }
  async cancel(sessionId, messageId) {
    if (!this.watched.get(sessionId)?.has(messageId)) return false;
    const agent = await this.acquire(sessionId);
    if (agent.inbox.remove(messageId)) {
      if (!await this.context.sessions.flush(agent.session))
        throw new Error("DSH_DURABILITY_UNCONFIRMED");
      return true;
    }
    const state = reconcileEvents(
      sessionId,
      messageId,
      agent.session.snapshotEvents()
    );
    if (state.state !== "running") return false;
    agent.cancel({ kind: "user" }, { keepInbox: true });
    return true;
  }
  async openInteractions() {
    for (let attempt = 0; ; attempt++) {
      let iterator;
      try {
        const stream = await this.context.typertGateway.wireStream.open(
          "$events",
          { args: {} },
          emptyUplink(),
          this.peer,
          this.controller.signal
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
        if (attempt >= 49 || this.controller.signal.aborted || record(error).code !== "gateway/service-unavailable")
          throw error;
        await delay(100, void 0, { signal: this.controller.signal });
      }
    }
  }
  async consumeInteractions() {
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
          const payload2 = this.pending.get(rpcId);
          this.pending.delete(rpcId);
          this.notifiedInteractions.delete(rpcId);
          this.answered.delete(rpcId);
          if (payload2?.sessionId)
            this.emit({
              type: "interaction-resolved",
              sessionId: payload2.sessionId,
              rpcId,
              payload: payload2
            });
          continue;
        }
        if (frame.type !== "waterfall") continue;
        const sessionId = String(frame.agentId ?? "");
        const supported = frame.event === "approval/request" || frame.event === "user-questions/request";
        if (!supported || !this.watched.has(sessionId)) {
          await this.sendOutcome(rpcId, { kind: "next" });
          continue;
        }
        const payload = {
          ...record(frame.request),
          sessionId,
          type: frame.event === "approval/request" ? "approval/requested" : "question/requested"
        };
        this.pending.set(rpcId, payload);
        const agent = this.context.agents.get(sessionId);
        if (agent && !await this.context.sessions.flush(agent.session))
          throw new Error("DSH_DURABILITY_UNCONFIRMED");
        this.publishInteraction(rpcId, payload);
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
          error: `DSH interaction stream stopped: ${String(error)}`
        });
    }
  }
  async sendOutcome(rpcId, outcome) {
    if (!this.clientId) throw new Error("DSH_INTERACTION_STREAM_NOT_READY");
    const response = await this.context.connection.createSharedFetchHandler("/api").fetch(
      new Request("http://localhost/api/$events/result", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type: "client-request",
          rpcId: randomUUID(),
          method: "$events/result",
          payload: {
            args: { clientId: this.clientId, eventId: rpcId, outcome }
          }
        })
      }),
      this.peer
    );
    const body2 = record(await response.json());
    if (!response.ok || record(body2.result).ok !== true)
      throw new Error("DSH_INTERACTION_RESPONSE_FAILED");
  }
  publishInteraction(rpcId, payload) {
    const sessionId = payload.sessionId;
    if (!sessionId || this.notifiedInteractions.has(rpcId)) return;
    const agent = this.context.agents.get(sessionId);
    if (!agent) return;
    const messageId = [...this.watched.get(sessionId) ?? []].find(
      (id) => reconcileEvents(sessionId, id, agent.session.snapshotEvents()).state === "running"
    );
    if (!messageId) return;
    this.notifiedInteractions.add(rpcId);
    this.emit({
      type: "interaction",
      sessionId,
      messageId,
      rpcId,
      kind: payload.type === "approval/requested" ? "approval" : "question",
      payload
    });
  }
  async answerApproval(rpcId, outcome) {
    if (outcome !== "allowed-once" && outcome !== "rejected")
      throw new Error("INVALID_APPROVAL_OUTCOME");
    const pending = this.pending.get(rpcId);
    if (!this.notifiedInteractions.has(rpcId) || !pending || pending.type !== "approval/requested")
      return false;
    return this.answer(rpcId, outcome);
  }
  async answerQuestions(rpcId, answer) {
    const pending = this.pending.get(rpcId);
    if (!this.notifiedInteractions.has(rpcId) || !pending || pending.type !== "question/requested")
      return false;
    return this.answer(rpcId, answer);
  }
  async answer(rpcId, value) {
    if (!this.pending.has(rpcId) || this.answered.has(rpcId)) return false;
    this.answered.add(rpcId);
    await this.sendOutcome(rpcId, { kind: "result", value });
    return true;
  }
  async dispose() {
    this.closed = true;
    this.controller.abort();
    this.unlisten();
    await Promise.allSettled([...this.durableQueues.values()]);
    await Promise.allSettled([...this.acquiring.values()]);
    this.listeners.clear();
    this.pending.clear();
  }
};

// src/core/service.ts
import { randomUUID as randomUUID5, createHash as createHash2 } from "node:crypto";
import { isAbsolute as isAbsolute3, join as join3, resolve } from "node:path";
import QRCode from "qrcode";

// src/core/store.ts
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID as randomUUID2 } from "node:crypto";
var Store = class {
  db;
  constructor(path) {
    mkdirSync(dirname(path), { recursive: true, mode: 448 });
    this.db = new DatabaseSync(path);
    chmodSync(path, 384);
    this.db.exec(
      `PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;`
    );
    const version = Number(
      this.db.prepare("PRAGMA user_version").get()?.user_version
    );
    if (version > 1) throw new Error("SCHEMA_TOO_NEW");
    this.db.exec(`CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, epoch INTEGER NOT NULL, direction TEXT NOT NULL,
      provider_id TEXT,session_id TEXT,text TEXT NOT NULL,state TEXT NOT NULL,error TEXT,created_at INTEGER NOT NULL,
      attachments TEXT NOT NULL DEFAULT '[]',source TEXT UNIQUE,submission_id TEXT,dsh_message_id TEXT,payload TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,next_attempt INTEGER NOT NULL DEFAULT 0,client_id TEXT NOT NULL,
      UNIQUE(epoch,direction,provider_id));
      CREATE TABLE IF NOT EXISTS interactions(id TEXT PRIMARY KEY,payload TEXT NOT NULL,state TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS messages_queue ON messages(direction,state,created_at);
      PRAGMA user_version=1;`);
  }
  transaction(fn) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const v = fn();
      this.db.exec("COMMIT");
      return v;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  get(key, fallback) {
    const r = this.db.prepare("SELECT value FROM meta WHERE key=?").get(key);
    return r ? JSON.parse(String(r.value)) : fallback;
  }
  set(key, value) {
    this.db.prepare(
      "INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
    ).run(key, JSON.stringify(value));
  }
  get epoch() {
    return this.get("epoch", 1);
  }
  bind(sessionId, revision) {
    const old = this.selection();
    if ((old?.revision ?? 0) !== revision) throw new Error("REVISION_CONFLICT");
    const selection = this.setSelection({
      workspaceId: null,
      sessionId,
      source: "migrated"
    });
    return { sessionId, revision: selection.revision };
  }
  selection() {
    return this.get("selection", void 0) ?? void 0;
  }
  setSelection(input) {
    return this.transaction(() => {
      const old = this.selection();
      const selection = {
        workspaceId: input.workspaceId,
        sessionId: input.sessionId,
        ...input.cwd ? { cwd: input.cwd } : {},
        revision: (old?.revision ?? 0) + 1,
        updatedAt: Date.now(),
        source: input.source
      };
      this.set("selection", selection);
      return selection;
    });
  }
  clearSelection() {
    this.transaction(() => {
      this.set("selection", null);
      this.set("binding", null);
      this.set("picker", null);
    });
  }
  /** Promote the 0.1.x single-session binding into the new selection shape. */
  migrateBinding() {
    const existing = this.selection();
    if (existing) return existing;
    const binding = this.get("binding", null);
    if (!binding?.sessionId || !Number.isSafeInteger(binding.revision))
      return void 0;
    const selection = {
      workspaceId: null,
      sessionId: binding.sessionId,
      revision: binding.revision || 1,
      updatedAt: Date.now(),
      source: "migrated"
    };
    this.set("selection", selection);
    return selection;
  }
  picker() {
    return this.get("picker", void 0) ?? void 0;
  }
  setPicker(picker) {
    this.set("picker", picker);
  }
  clearPicker() {
    this.set("picker", null);
  }
  releaseWaiting(sessionId) {
    this.db.prepare(
      "UPDATE messages SET session_id=?, state='received' WHERE direction='in' AND epoch=? AND state='waiting_selection'"
    ).run(sessionId, this.epoch);
  }
  cancelWaiting() {
    this.db.prepare(
      "UPDATE messages SET state='cancelled' WHERE direction='in' AND epoch=? AND state='waiting_selection'"
    ).run(this.epoch);
  }
  waiting() {
    return this.db.prepare(
      "SELECT rowid,* FROM messages WHERE direction='in' AND epoch=? AND state='waiting_selection' ORDER BY rowid"
    ).all(this.epoch).map((r) => this.decode(r));
  }
  waitingCount() {
    return Number(
      this.db.prepare(
        "SELECT COUNT(*) AS n FROM messages WHERE direction='in' AND epoch=? AND state='waiting_selection'"
      ).get(this.epoch)?.n ?? 0
    );
  }
  runningCount() {
    return Number(
      this.db.prepare(
        "SELECT COUNT(*) AS n FROM messages WHERE direction='in' AND epoch=? AND state='running'"
      ).get(this.epoch)?.n ?? 0
    );
  }
  resetAccount() {
    this.transaction(() => {
      this.set("epoch", this.epoch + 1);
      this.set("cursor", "");
      this.set("account", null);
      this.set("binding", null);
      this.set("selection", null);
      this.set("picker", null);
      this.set("context", null);
      this.db.prepare(
        "UPDATE messages SET state='cancelled' WHERE state NOT IN ('sent','completed','failed','cancelled')"
      ).run();
      this.db.prepare("UPDATE interactions SET state='expired'").run();
    });
  }
  ingestBatch(oldCursor, newCursor, epoch, entries, contextCipher) {
    return this.transaction(() => {
      if (epoch !== this.epoch) throw new Error("STALE_EPOCH");
      const cursor = this.get("cursor", "");
      if (cursor !== oldCursor) {
        if (cursor === newCursor) return [];
        throw new Error("STALE_CURSOR");
      }
      const selection = this.selection();
      const ids = [];
      for (const e of entries) {
        const id = randomUUID2();
        const command = e.text.trim().startsWith("/");
        const state = command || selection ? "received" : "waiting_selection";
        const result = this.db.prepare(
          `INSERT OR IGNORE INTO messages(id,epoch,direction,provider_id,session_id,text,state,created_at,payload,client_id,submission_id,dsh_message_id) VALUES(?,?,'in',?,?,?,?,?,?,?,?,?)`
        ).run(
          id,
          epoch,
          e.providerId,
          selection?.sessionId ?? null,
          e.text,
          state,
          Date.now(),
          JSON.stringify(e.payload),
          randomUUID2(),
          id,
          randomUUID2()
        );
        if (result.changes) ids.push(id);
      }
      if (contextCipher) this.set("context", contextCipher);
      this.set("cursor", newCursor);
      return ids;
    });
  }
  message(id) {
    const row = this.db.prepare("SELECT rowid,* FROM messages WHERE id=?").get(id);
    return row ? this.decode(row) : void 0;
  }
  messageBySource(source) {
    const row = this.db.prepare("SELECT rowid,* FROM messages WHERE source=?").get(source);
    return row ? this.decode(row) : void 0;
  }
  submission(sessionId, dshMessageId) {
    const row = this.db.prepare(
      "SELECT rowid,* FROM messages WHERE direction='in' AND epoch=? AND session_id=? AND dsh_message_id=?"
    ).get(this.epoch, sessionId, dshMessageId);
    return row ? this.decode(row) : void 0;
  }
  list(options = {}) {
    const rows = this.db.prepare(
      `SELECT rowid,* FROM messages WHERE rowid<? AND (?='' OR state=?) AND (?='' OR direction=?) AND (?='' OR session_id=?) AND (?=0 OR state IN ('failed','uncertain','retry_wait','waiting_context')) ORDER BY rowid DESC LIMIT ?`
    ).all(
      options.before ?? Number.MAX_SAFE_INTEGER,
      options.state ?? "",
      options.state ?? "",
      options.direction ?? "",
      options.direction ?? "",
      options.sessionId ?? "",
      options.sessionId ?? "",
      options.problem ? 1 : 0,
      Math.min(options.limit ?? 50, 100)
    );
    return {
      items: rows.map((r) => this.decode(r)),
      nextCursor: rows.length ? Number(rows.at(-1)?.rowid) : void 0
    };
  }
  incoming() {
    return this.db.prepare(
      "SELECT rowid,* FROM messages WHERE direction='in' AND epoch=? AND state NOT IN ('completed','cancelled') ORDER BY rowid"
    ).all(this.epoch).map((r) => this.decode(r));
  }
  outgoing() {
    return this.db.prepare(
      "SELECT rowid,* FROM messages WHERE direction='out' AND epoch=? AND state NOT IN ('sent','cancelled') ORDER BY rowid"
    ).all(this.epoch).map((r) => this.decode(r));
  }
  update(id, state, error = null) {
    this.db.prepare("UPDATE messages SET state=?,error=? WHERE id=?").run(state, error, id);
  }
  attachments(id, items) {
    this.db.prepare("UPDATE messages SET attachments=? WHERE id=?").run(JSON.stringify(items), id);
  }
  attachment(id) {
    for (const row of this.db.prepare("SELECT attachments FROM messages").iterate()) {
      const found = JSON.parse(String(row.attachments)).find(
        (a) => a.id === id
      );
      if (found) return found;
    }
    return void 0;
  }
  enqueue(input) {
    const id = randomUUID2();
    this.db.prepare(
      `INSERT OR IGNORE INTO messages(id,epoch,direction,session_id,text,state,created_at,source,submission_id,attachments,payload,client_id) VALUES(?,?,'out',?,?,'queued',?,?,?,?,?,?)`
    ).run(
      id,
      this.epoch,
      input.sessionId ?? null,
      input.text,
      Date.now(),
      input.source,
      input.submissionId ?? null,
      JSON.stringify(input.attachments ?? []),
      JSON.stringify(input.payload ?? null),
      randomUUID2()
    );
    return String(
      this.db.prepare("SELECT id FROM messages WHERE source=?").get(input.source)?.id
    );
  }
  retry(id, allowDuplicate = false) {
    const m = this.message(id);
    if (!m || m.direction !== "out" || m.epoch !== this.epoch)
      throw new Error("NOT_FOUND");
    if (m.state === "uncertain" && !allowDuplicate)
      throw new Error("DUPLICATE_CONFIRMATION_REQUIRED");
    if (!["failed", "uncertain", "retry_wait", "waiting_context"].includes(
      m.state
    ))
      throw new Error("INVALID_STATE");
    this.db.prepare(
      "UPDATE messages SET state='queued',attempts=0,next_attempt=0,error=NULL WHERE id=?"
    ).run(id);
  }
  attempt(id) {
    this.db.prepare(
      "UPDATE messages SET state='sending',attempts=attempts+1 WHERE id=?"
    ).run(id);
  }
  defer(id, state, error, delay2) {
    this.db.prepare("UPDATE messages SET state=?,error=?,next_attempt=? WHERE id=?").run(state, error, Date.now() + delay2, id);
  }
  recoverSending() {
    this.transaction(() => {
      for (const message of this.outgoing()) {
        const proof = this.get(`delivery-diagnostic:${message.id}`, null);
        if (message.state === "uncertain" && proof?.phase === "send" && proof.reason === "Send acceptance not confirmed") {
          this.update(message.id, "sent");
          this.set(`delivery-diagnostic:${message.id}`, {
            ...proof,
            reconciled: "ilink-omitted-ret-default-zero"
          });
        }
      }
    });
    this.db.prepare(
      "UPDATE messages SET state='cancelled' WHERE direction='out' AND source LIKE 'interaction:%' AND state NOT IN ('sent','cancelled')"
    ).run();
    this.db.prepare(
      "UPDATE messages SET state='received' WHERE direction='in' AND state='preparing'"
    ).run();
    this.db.prepare(
      "UPDATE messages SET state='uncertain',error='DELIVERY_UNCERTAIN' WHERE state='sending'"
    ).run();
    this.db.prepare(
      "UPDATE interactions SET state='expired' WHERE state IN ('pending','submitted','resolving','uncertain')"
    ).run();
  }
  cancelInteractionDelivery(id) {
    this.db.prepare(
      "UPDATE messages SET state='cancelled' WHERE direction='out' AND json_extract(payload,'$.interactionId')=? AND state NOT IN ('sent','sending','cancelled')"
    ).run(id);
  }
  counts() {
    return Object.fromEntries(
      this.db.prepare(
        "SELECT state,COUNT(*) AS n FROM messages WHERE epoch=? GROUP BY state"
      ).all(this.epoch).map((r) => [String(r.state), Number(r.n)])
    );
  }
  close() {
    this.db.close();
  }
  decode(r) {
    return {
      id: String(r.id),
      epoch: Number(r.epoch),
      direction: r.direction,
      providerId: r.provider_id,
      sessionId: r.session_id,
      text: String(r.text),
      state: r.state,
      error: r.error,
      createdAt: Number(r.created_at),
      attachments: JSON.parse(String(r.attachments)),
      source: r.source,
      submissionId: r.submission_id,
      dshMessageId: r.dsh_message_id,
      payload: r.payload ? JSON.parse(String(r.payload)) : null,
      attempts: Number(r.attempts),
      nextAttempt: Number(r.next_attempt),
      clientId: String(r.client_id)
    };
  }
};

// src/core/vault.ts
import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdirSync as mkdirSync2,
  chmodSync as chmodSync2
} from "node:fs";
import { join } from "node:path";
var Vault = class {
  key;
  constructor(root) {
    mkdirSync2(root, { recursive: true, mode: 448 });
    const file = join(root, "key");
    try {
      this.key = readFileSync(file);
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      this.key = randomBytes(32);
      writeFileSync(file, this.key, { mode: 384, flag: "wx" });
    }
    if (this.key.length !== 32) throw new Error("INVALID_VAULT_KEY");
    chmodSync2(file, 384);
  }
  seal(data) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const body2 = Buffer.concat([
      cipher.update(JSON.stringify(data), "utf8"),
      cipher.final()
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), body2]).toString("base64");
  }
  open(value) {
    const b = Buffer.from(value, "base64");
    const c = createDecipheriv("aes-256-gcm", this.key, b.subarray(0, 12));
    c.setAuthTag(b.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([c.update(b.subarray(28)), c.final()]).toString("utf8")
    );
  }
};

// src/core/files.ts
import { createHash, randomUUID as randomUUID3 } from "node:crypto";
import { constants } from "node:fs";
import {
  mkdir,
  realpath,
  stat,
  writeFile,
  rename,
  readdir,
  open
} from "node:fs/promises";
import { join as join2, relative, isAbsolute as isAbsolute2 } from "node:path";
var Files = class {
  constructor(root, quota = 2 * 1024 ** 3) {
    this.root = root;
    this.quota = quota;
  }
  saving = Promise.resolve();
  async save(bytes, name2, mime, kind) {
    const operation = this.saving.then(
      () => this.persist(bytes, name2, mime, kind)
    );
    this.saving = operation.catch(() => {
    });
    return operation;
  }
  async persist(bytes, name2, mime, kind) {
    const max = kind === "image" ? 20 * 1024 ** 2 : 100 * 1024 ** 2;
    if (bytes.byteLength > max) throw new Error("ATTACHMENT_TOO_LARGE");
    await mkdir(this.root, { recursive: true, mode: 448 });
    let used = 0;
    for (const file of await readdir(this.root))
      used += (await stat(join2(this.root, file))).size;
    if (used + bytes.byteLength > this.quota) throw new Error("STORAGE_FULL");
    const id = randomUUID3(), path = join2(this.root, id), tmp = path + ".part";
    await writeFile(tmp, bytes, { mode: 384, flag: "wx" });
    await rename(tmp, path);
    return {
      id,
      name: name2.replace(/[\x00-\x1f/\\]/g, "_").slice(0, 200) || "\u9644\u4EF6",
      mime,
      size: bytes.byteLength,
      path,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      kind
    };
  }
  async snapshot(path, roots) {
    const resolved = await realpath(path);
    let permitted = false;
    for (const root of roots) {
      const base = await realpath(root);
      const r = relative(base, resolved);
      if (r !== "" && !r.startsWith("..") && !isAbsolute2(r)) permitted = true;
    }
    if (!permitted) throw new Error("ATTACHMENT_PATH_DENIED");
    const info = await stat(resolved);
    if (!info.isFile()) throw new Error("NOT_A_FILE");
    if (info.size > 100 * 1024 ** 2) throw new Error("ATTACHMENT_TOO_LARGE");
    const { basename: basename2, extname } = await import("node:path");
    const ext = extname(resolved).toLowerCase();
    const mime = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".gif": "image/gif"
    };
    return this.save(
      await boundedFile(resolved, 100 * 1024 ** 2),
      basename2(resolved),
      mime[ext] ?? "application/octet-stream",
      mime[ext] ? "image" : "file"
    );
  }
  async read(a) {
    const path = await realpath(a.path);
    const root = await realpath(this.root);
    const r = relative(root, path);
    if (!r || r.startsWith("..") || isAbsolute2(r))
      throw new Error("ATTACHMENT_PATH_DENIED");
    const b = await boundedFile(path, Math.min(a.size, 100 * 1024 ** 2));
    if (b.length !== a.size || createHash("sha256").update(b).digest("hex") !== a.sha256)
      throw new Error("ATTACHMENT_CORRUPT");
    return b;
  }
};
async function boundedFile(path, limit) {
  const file = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)
  );
  try {
    if (await realpath(path) !== path)
      throw new Error("ATTACHMENT_PATH_DENIED");
    const info = await file.stat();
    if (!info.isFile()) throw new Error("NOT_A_FILE");
    if (info.size > limit) throw new Error("ATTACHMENT_CORRUPT");
    const chunks = [];
    let size = 0;
    for await (const chunk of file.createReadStream({
      autoClose: false,
      highWaterMark: 1024 * 1024
    })) {
      size += chunk.length;
      if (size > limit) throw new Error("ATTACHMENT_TOO_LARGE");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks, size);
  } finally {
    await file.close();
  }
}

// src/worker/rpc.ts
import { fork } from "node:child_process";
import { randomUUID as randomUUID4 } from "node:crypto";
import { fileURLToPath } from "node:url";
var failure = (code) => Object.assign(new Error(code), { kind: "uncertain" });
var WorkerRpc = class {
  constructor(epoch, workerUrl = new URL("./worker.js", import.meta.url)) {
    this.epoch = epoch;
    this.workerUrl = workerUrl;
  }
  child;
  pending = /* @__PURE__ */ new Map();
  configuration = {};
  ready;
  generation = 0;
  stopped;
  reconfiguring;
  rejectChild(child, error) {
    for (const [id, p] of this.pending)
      if (p.child === child) {
        clearTimeout(p.timer);
        this.pending.delete(id);
        p.reject(error);
      }
  }
  retire(child, error) {
    if (this.child === child) {
      this.child = void 0;
      this.ready = void 0;
      this.generation++;
    }
    this.rejectChild(child, error);
    const closing = new Promise((resolve3) => {
      child.once("exit", () => resolve3());
      child.once("error", () => resolve3());
      child.kill("SIGKILL");
      if (!child.pid) resolve3();
    });
    this.stopped = closing;
    void closing.finally(() => {
      if (this.stopped === closing) this.stopped = void 0;
    });
  }
  spawn() {
    const child = fork(fileURLToPath(this.workerUrl), [], {
      stdio: ["ignore", "ignore", "ignore", "ipc"],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      serialization: "advanced",
      execArgv: []
    });
    this.child = child;
    child.on("message", (m) => {
      if (!m || typeof m.id !== "string") return;
      const p = this.pending.get(m.id);
      if (!p || p.child !== child) return;
      clearTimeout(p.timer);
      this.pending.delete(m.id);
      if (m.epoch !== p.epoch || p.epoch !== this.epoch())
        p.reject(failure("STALE_EPOCH"));
      else if (m.error)
        p.reject(
          Object.assign(new Error(m.error.code), {
            kind: m.error.kind,
            remoteCode: m.error.remoteCode
          })
        );
      else p.resolve(m.result);
    });
    child.on("error", () => this.retire(child, failure("WORKER_SPAWN_ERROR")));
    child.on("exit", () => {
      if (this.child === child) {
        this.child = void 0;
        this.ready = void 0;
        this.generation++;
      }
      this.rejectChild(child, failure("WORKER_EXIT"));
    });
    return child;
  }
  request(child, method, payload, timeout) {
    const id = randomUUID4(), epoch = this.epoch();
    return new Promise((resolve3, reject) => {
      const timer = setTimeout(
        () => this.retire(child, failure("WORKER_TIMEOUT")),
        timeout
      );
      this.pending.set(id, {
        child,
        epoch,
        resolve: resolve3,
        reject,
        timer
      });
      try {
        child.send({ id, epoch, method, payload }, (error) => {
          if (error) this.retire(child, failure("WORKER_SEND_FAILED"));
        });
      } catch {
        this.retire(child, failure("WORKER_SEND_FAILED"));
      }
    });
  }
  async ensureReady() {
    const generation = this.generation;
    if (this.stopped) await this.stopped;
    if (generation !== this.generation) throw failure("WORKER_STOPPED");
    if (!this.ready) {
      const child = this.spawn();
      const ready = this.request(
        child,
        "configure",
        this.configuration,
        15e3
      ).then(() => {
        if (this.child !== child || generation !== this.generation)
          throw failure("WORKER_STOPPED");
        return child;
      });
      this.ready = ready;
      void ready.catch(() => {
        if (this.child === child)
          this.retire(child, failure("WORKER_CONFIGURE_FAILED"));
      });
    }
    return this.ready;
  }
  async call(method, payload, timeout) {
    if (method === "configure") {
      const stopping = this.stop(), generation = this.generation;
      const task = (async () => {
        await stopping;
        if (generation !== this.generation) throw failure("WORKER_STOPPED");
        this.configuration = payload;
        await this.ensureReady();
        return true;
      })();
      this.reconfiguring = task;
      try {
        return await task;
      } finally {
        if (this.reconfiguring === task) this.reconfiguring = void 0;
      }
    }
    const epoch = this.epoch();
    if (this.reconfiguring) await this.reconfiguring;
    const child = await this.ensureReady();
    if (child !== this.child || epoch !== this.epoch())
      throw failure("STALE_EPOCH");
    return this.request(
      child,
      method,
      payload,
      timeout ?? (["download", "upload"].includes(method) ? 15e4 : 6e4)
    );
  }
  async stop() {
    this.generation++;
    const child = this.child;
    this.child = void 0;
    this.ready = void 0;
    if (!child) {
      await this.stopped;
      return;
    }
    this.rejectChild(child, failure("WORKER_STOPPED"));
    const closing = new Promise((resolve3) => {
      const finish = () => {
        clearTimeout(timer);
        resolve3();
      };
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        resolve3();
      }, 3e3);
      child.once("exit", finish);
      child.once("error", finish);
      child.kill("SIGTERM");
    });
    this.stopped = closing;
    await closing;
    if (this.stopped === closing) this.stopped = void 0;
  }
};

// src/core/service.ts
var WechatService = class {
  constructor(root, dsh, transport, config = {}) {
    this.root = root;
    this.dsh = dsh;
    this.store = new Store(join3(root, "bridge.sqlite"));
    this.vault = new Vault(join3(root, "credentials"));
    this.files = new Files(join3(root, "blobs"));
    this.rpc = transport ?? new WorkerRpc(() => this.store.epoch);
    this.autoStartDefault = config.autoStart ?? true;
    this.store.recoverSending();
    this.store.migrateBinding();
    const selection = this.store.selection();
    if (selection) this.store.releaseWaiting(selection.sessionId);
    this.unsubscribe = dsh.subscribe((e) => this.event(e));
    void this.hydrateSelection();
  }
  store;
  vault;
  files;
  rpc;
  transition = Promise.resolve();
  deliverableQueue = Promise.resolve();
  serial(fn) {
    const next = this.transition.then(fn, fn);
    this.transition = next.catch(() => {
    });
    return next;
  }
  pairingStart() {
    return this.serial(() => this.pairingStartImpl());
  }
  pairingConfirm() {
    return this.serial(() => this.pairingConfirmImpl());
  }
  unbind() {
    return this.serial(() => this.unbindImpl());
  }
  start() {
    return this.serial(() => this.startImpl());
  }
  stop() {
    return this.serial(() => this.stopImpl());
  }
  running = false;
  closed = false;
  generation = 0;
  pumpTimer;
  pumping = false;
  pollTask;
  connection = "stopped";
  qr;
  loginGeneration = 0;
  autoStartDefault;
  titleCache = /* @__PURE__ */ new Map();
  catalogCache;
  progress = /* @__PURE__ */ new Map();
  unsubscribe;
  interactions = /* @__PURE__ */ new Map();
  /** Runtime override lives in SQLite so the page does not edit cordis.yml. */
  autoStart() {
    return this.store.get("autoStart", null) ?? this.autoStartDefault;
  }
  setAutoStart(value) {
    this.store.set("autoStart", value);
    return this.status();
  }
  status() {
    const a = this.account();
    const selection = this.store.selection();
    const picker = this.store.picker();
    return {
      connection: this.connection,
      lastPollAt: this.store.get("lastPoll", void 0),
      ownerId: a?.ownerId,
      dataDir: this.root,
      autoStart: this.autoStart(),
      pairing: this.qr ? {
        qrDataUrl: this.qr.dataUrl,
        status: this.qr.status,
        ownerId: this.qr.candidate?.ownerId
      } : void 0,
      binding: selection ? { sessionId: selection.sessionId, revision: selection.revision } : void 0,
      selection,
      picker: picker ? { stage: picker.stage, expiresAt: picker.expiresAt } : void 0,
      waiting: this.store.waitingCount(),
      running: this.store.runningCount(),
      counts: this.store.counts(),
      capabilities: {
        text: true,
        images: true,
        files: "native-attachment-reference",
        trace: "DSH native session",
        singleOwner: true,
        workspacePicker: true,
        sessionHistory: true
      }
    };
  }
  account() {
    const cipher = this.store.get("account", null);
    return cipher ? this.vault.open(cipher) : void 0;
  }
  /** Fill workspace/cwd for a migrated 0.1.x selection without blocking boot. */
  async hydrateSelection() {
    const selection = this.store.selection();
    if (!selection) return;
    try {
      const catalog = await this.catalogView();
      const groups = [
        ...catalog.workspaces,
        ...catalog.other ? [catalog.other] : []
      ];
      const group = groups.find(
        (workspace) => workspace.sessions.some(
          (session2) => session2.sessionId === selection.sessionId
        )
      );
      if (!group) return;
      const session = group.sessions.find(
        (item) => item.sessionId === selection.sessionId
      );
      if (!session) return;
      this.titleCache.set(session.sessionId, session.title);
      if (selection.workspaceId === group.workspaceId && selection.cwd === session.cwd)
        return;
      this.store.setSelection({
        workspaceId: group.workspaceId,
        sessionId: selection.sessionId,
        ...session.cwd ? { cwd: session.cwd } : {},
        source: selection.source === "wechat" ? "wechat" : "migrated"
      });
    } catch {
    }
  }
  async pairingStartImpl() {
    await this.stopImpl();
    this.loginGeneration++;
    const gen = this.loginGeneration;
    await this.rpc.call("configure", {});
    const qr = await this.rpc.call("qr", {});
    this.qr = {
      id: qr.qrcode,
      dataUrl: await QRCode.toDataURL(qr.qrcode_img_content),
      status: "wait"
    };
    void this.loginLoop(gen);
    return this.status();
  }
  async loginLoop(gen) {
    const until = Date.now() + 5 * 6e4;
    while (!this.closed && Date.now() < until && gen === this.loginGeneration && this.qr && !["confirmed", "expired", "failed"].includes(this.qr.status)) {
      try {
        const r = await this.rpc.call("qrStatus", {
          qrcode: this.qr.id
        });
        if (gen !== this.loginGeneration || !this.qr) return;
        this.qr.status = r.status;
        if (r.status === "confirmed") {
          if (!r.bot_token || !r.ilink_bot_id || !r.ilink_user_id)
            throw new Error("OWNER_UNVERIFIED");
          this.qr.candidate = {
            token: r.bot_token,
            botId: r.ilink_bot_id,
            ownerId: r.ilink_user_id,
            baseUrl: r.baseurl ?? "https://ilinkai.weixin.qq.com"
          };
          await this.pairingConfirmImpl();
          return;
        }
        if ([
          "need_verifycode",
          "verify_code_blocked",
          "scaned_but_redirect",
          "binded_redirect"
        ].includes(r.status)) {
          this.qr.status = "failed";
          return;
        }
      } catch (e) {
        if (gen !== this.loginGeneration) return;
        if (e.kind !== "network") {
          if (this.qr) this.qr.status = "failed";
          return;
        }
      }
      await pause(1500);
    }
    if (this.qr && gen === this.loginGeneration && Date.now() >= until)
      this.qr.status = "expired";
  }
  async pairingConfirmImpl() {
    if (!this.qr?.candidate || this.qr.status !== "confirmed")
      throw new Error("OWNER_UNVERIFIED");
    const a = this.qr.candidate;
    this.store.resetAccount();
    this.store.set("account", this.vault.seal(a));
    this.qr = void 0;
    this.loginGeneration++;
    this.titleCache.clear();
    void this.start().catch(() => {
    });
    return this.status();
  }
  async unbindImpl() {
    this.loginGeneration++;
    this.stopAllProgress();
    await this.stopImpl();
    this.qr = void 0;
    this.store.resetAccount();
    this.interactions.clear();
    this.titleCache.clear();
    this.catalogCache = void 0;
    return this.status();
  }
  async bind(sessionId, revision) {
    const targets = await this.dsh.getTargets();
    if (!targets.some((t) => t.sessionId === sessionId))
      throw new Error("SESSION_UNAVAILABLE");
    this.store.bind(sessionId, revision);
    return this.status();
  }
  async startImpl() {
    if (this.running) return this.status();
    const a = this.account();
    if (!a) throw new Error("OWNER_UNVERIFIED");
    await this.rpc.call("configure", { token: a.token, baseUrl: a.baseUrl });
    this.running = true;
    this.connection = "connected";
    const gen = ++this.generation;
    const selection = this.store.selection();
    if (selection) this.store.releaseWaiting(selection.sessionId);
    try {
      await Promise.all(
        this.store.incoming().filter(
          (m) => m.sessionId && m.dshMessageId && ["accepted", "running", "uncertain"].includes(m.state)
        ).map((m) => this.dsh.watch(m.sessionId, m.dshMessageId))
      );
    } catch (error) {
      await this.stopImpl();
      throw error;
    }
    for (const m of this.store.incoming())
      if (m.state === "running" && m.sessionId) this.ensureProgress(m);
    this.pollTask = this.pollLoop(gen);
    this.pumpTimer = setInterval(() => {
      void this.pump();
      this.expireInteractions();
      this.expirePicker();
    }, 1e3);
    void this.pump();
    return this.status();
  }
  async stopImpl() {
    this.running = false;
    this.generation++;
    this.connection = "stopped";
    this.stopAllProgress();
    this.store.clearPicker();
    if (this.pumpTimer) clearInterval(this.pumpTimer);
    await this.rpc.stop();
    await this.pollTask?.catch(() => {
    });
    while (this.pumping) await pause(20);
    return this.status();
  }
  async pollLoop(gen) {
    let failures = 0;
    while (this.running && gen === this.generation) {
      try {
        const cursor = this.store.get("cursor", ""), epoch = this.store.epoch;
        const data = await this.rpc.call("poll", { cursor });
        if (!this.running || gen !== this.generation) return;
        const owner = this.account()?.ownerId;
        const bot = this.account()?.botId;
        const valid = data.msgs.filter(
          (m) => m.from_user_id === owner && (!m.to_user_id || m.to_user_id === bot) && !m.group_id && m.message_type === 1 && m.message_state === 2
        );
        const entries = valid.map((m) => ({
          providerId: m.message_id ?? `unidentified:${createHash2("sha256").update(JSON.stringify(m)).digest("hex")}`,
          text: (m.item_list ?? []).filter((x) => x.type === 1).map((x) => x.text_item?.text ?? "").join("\n"),
          payload: this.vault.seal(m)
        }));
        const newestContext = valid.filter((m) => m.context_token).at(-1)?.context_token;
        this.store.ingestBatch(
          cursor,
          data.get_updates_buf,
          epoch,
          entries,
          newestContext ? this.vault.seal({ value: newestContext, epoch }) : void 0
        );
        if (newestContext) {
          for (const out of this.store.outgoing())
            if (out.state === "waiting_context")
              this.store.update(out.id, "queued");
        }
        failures = 0;
        this.connection = "connected";
        this.store.set("lastPoll", Date.now());
        void this.pump();
        if (!data.msgs.length) await pause(300);
      } catch (error) {
        if (!this.running || gen !== this.generation) return;
        failures++;
        this.connection = "reconnecting";
        if (error.remoteCode === -14) {
          this.connection = "auth_required";
          this.running = false;
          return;
        }
        await this.delay(Math.min(6e4, 1e3 * 2 ** Math.min(failures, 6)));
        if (!this.running || gen !== this.generation) return;
      }
    }
  }
  async pump() {
    if (this.pumping || !this.running) return;
    this.pumping = true;
    try {
      await this.receive();
      await this.deliver();
    } catch {
    } finally {
      this.pumping = false;
    }
  }
  async receive() {
    const blocked = /* @__PURE__ */ new Set();
    for (const m of this.store.incoming()) {
      if (!this.running) return;
      if (m.state === "received" || m.state === "waiting_selection") {
        if (await this.handlePickerReply(m)) continue;
        if (m.text.startsWith("/")) {
          await this.command(m);
          continue;
        }
      }
      const selection = this.store.selection();
      if (!selection && !m.sessionId) {
        if (m.state !== "waiting_selection")
          this.store.update(m.id, "waiting_selection");
        await this.ensurePicker(m);
        continue;
      }
      if (selection && !m.sessionId) {
        this.store.db.prepare(
          "UPDATE messages SET session_id=?, state='received' WHERE id=?"
        ).run(selection.sessionId, m.id);
        m.sessionId = selection.sessionId;
        m.state = "received";
      }
      const key = m.sessionId ?? "unbound";
      if (blocked.has(key)) continue;
      if (m.state === "failed" && this.store.get(`terminal:${m.id}`, false))
        continue;
      if (["failed", "uncertain", "preparing"].includes(m.state)) {
        blocked.add(key);
        continue;
      }
      if (["accepted", "running"].includes(m.state)) {
        if (m.sessionId && m.dshMessageId) {
          const obs = await this.dsh.reconcile(m.sessionId, m.dshMessageId);
          await this.applyObservation(m, obs);
        }
        continue;
      }
      if (m.state !== "received" && m.state !== "ready") continue;
      try {
        if (!m.sessionId) throw new Error("SESSION_UNAVAILABLE");
        if (m.providerId?.startsWith("unidentified:"))
          throw new Error("UNSTABLE_MESSAGE_ID");
        if (m.state === "received") {
          this.store.update(m.id, "preparing");
          const raw = this.vault.open(m.payload);
          const attachments = [];
          for (const item of raw.item_list ?? []) {
            if (item.type === 1) continue;
            if (item.type !== 2 && item.type !== 4)
              throw new Error("UNSUPPORTED_MESSAGE");
            const kind = item.type === 2 ? "image" : "file";
            const bytes = await this.rpc.call("download", {
              item,
              maxBytes: kind === "image" ? 20 * 1024 ** 2 : 100 * 1024 ** 2
            });
            if (!this.running) {
              if (this.store.message(m.id)?.state === "preparing")
                this.store.update(m.id, "received");
              return;
            }
            if (this.store.message(m.id)?.state !== "preparing" || m.epoch !== this.store.epoch)
              break;
            const b = Buffer.from(bytes);
            const mime = kind === "image" ? imageMime(b) : "application/octet-stream";
            attachments.push(
              await this.files.save(
                b,
                kind === "file" ? item.file_item?.file_name ?? "\u6587\u4EF6" : "\u56FE\u7247",
                mime,
                kind
              )
            );
          }
          if (this.store.message(m.id)?.state !== "preparing" || m.epoch !== this.store.epoch)
            continue;
          if (!m.text.trim() && !attachments.length)
            throw new Error("EMPTY_MESSAGE");
          this.store.attachments(m.id, attachments);
          this.store.update(m.id, "ready");
        }
        const fresh = this.store.message(m.id);
        if (fresh.state !== "ready" || fresh.epoch !== this.store.epoch)
          continue;
        this.store.update(m.id, "uncertain", "SUBMISSION_UNCERTAIN");
        const observation = await this.dsh.submit({
          sessionId: fresh.sessionId,
          messageId: fresh.dshMessageId,
          text: fresh.text,
          attachments: fresh.attachments.map((a) => ({
            kind: a.kind,
            path: a.path,
            name: a.name,
            mediaType: a.mime
          }))
        });
        await this.applyObservation(fresh, observation);
      } catch (e) {
        const current = this.store.message(m.id);
        if (!this.running && current.state === "preparing")
          this.store.update(m.id, "received");
        else if (!["uncertain", "cancelled"].includes(current.state))
          this.store.update(m.id, "failed", safeCode(e));
        blocked.add(key);
      }
    }
  }
  async applyObservation(m, o) {
    if (this.closed || m.epoch !== this.store.epoch) return;
    const terminal = ["completed", "failed", "cancelled"].includes(o.state);
    const label = terminal ? await this.labelFor(m.sessionId) : "";
    const state = {
      absent: "uncertain",
      queued: "accepted",
      running: "running",
      completed: "completed",
      cancelled: "cancelled",
      failed: "failed",
      unknown: "uncertain"
    };
    let applied = false;
    this.store.transaction(() => {
      const priorSeq = this.store.get(`dsh-seq:${m.id}`, -1);
      if (typeof o.seq === "number" && o.seq < priorSeq) return;
      if (this.store.get(`terminal:${m.id}`, false) && !["completed", "failed", "cancelled"].includes(o.state))
        return;
      if (typeof o.seq === "number") this.store.set(`dsh-seq:${m.id}`, o.seq);
      if (typeof o.turn === "number")
        this.store.set(`dsh-turn:${m.id}`, o.turn);
      this.store.update(
        m.id,
        state[o.state],
        o.state === "unknown" || o.state === "absent" ? "SUBMISSION_UNCERTAIN" : o.state === "failed" ? o.reason ?? "DSH_EXECUTION_FAILED" : null
      );
      if (terminal) {
        this.store.set(`terminal:${m.id}`, true);
        const text = o.text || {
          completed: "\u4EFB\u52A1\u5DF2\u5B8C\u6210\u3002",
          failed: "\u4EFB\u52A1\u6267\u884C\u5931\u8D25\uFF0C\u8BF7\u5728 DSH \u67E5\u770B\u8BE6\u60C5\u3002",
          cancelled: "\u4EFB\u52A1\u5DF2\u505C\u6B62\u3002"
        }[o.state];
        this.enqueueText(text, m, `result:${m.epoch}:${m.id}`, { label });
      }
      applied = true;
    });
    if (!applied) return;
    if (o.state === "running") this.ensureProgress(m, o.turn);
    else if (terminal || state[o.state] === "uncertain")
      this.stopProgress(m.id);
  }
  enqueueText(text, m, source, options = {}) {
    const chars = Array.from(text);
    for (let i = 0; i < chars.length; i += 2e3) {
      const chunk = chars.slice(i, i + 2e3).join("");
      this.store.enqueue({
        text: i === 0 && options.label ? `${options.label}${chunk}` : chunk,
        sessionId: m.sessionId ?? void 0,
        submissionId: m.id,
        source: `${source}:${i / 2e3}`,
        ...options.control ? { payload: { control: true } } : {}
      });
    }
  }
  event(e) {
    if (this.closed) return;
    const ordered = e.type === "deliverables/presented" || e.type === "submission" && ["completed", "failed", "cancelled"].includes(e.state);
    if (!ordered) {
      this.processEvent(e);
      return;
    }
    const operation = this.deliverableQueue.then(() => this.processEvent(e));
    this.deliverableQueue = operation.catch((error) => {
      const key = e.type === "deliverables/presented" ? `${e.sessionId}:${e.callId}` : `${e.sessionId}:${e.messageId}`;
      this.store.set(`deliverable-error:${key}`, safeCode(error));
    });
  }
  async processEvent(e) {
    if (this.closed) return;
    if (e.type === "deliverables/presented") {
      await this.enqueuePresentedFiles(e);
    } else if (e.type === "submission") {
      const m = this.store.submission(e.sessionId, e.messageId);
      if (m) await this.applyObservation(m, e);
    } else if (e.type === "tool") {
      this.setProgressStep(e.sessionId, e.turn, e.step);
    } else if (e.type === "interaction") {
      const m = this.store.submission(e.sessionId, e.messageId);
      if (!m || !this.running) return;
      if ([...this.interactions.values()].some((i) => i.rpcId === e.rpcId))
        return;
      const id = randomUUID5().slice(0, 8);
      const desc = interactionDescription(e.kind, e.payload);
      const item = {
        id,
        kind: e.kind,
        description: desc,
        expiresAt: Date.now() + 5 * 6e4,
        state: "pending",
        sessionId: e.sessionId,
        rpcId: e.rpcId,
        messageId: e.messageId,
        payload: e.payload
      };
      this.interactions.set(id, item);
      this.store.db.prepare("INSERT INTO interactions(id,payload,state) VALUES(?,?,?)").run(id, JSON.stringify(item), "pending");
      const label = await this.labelFor(e.sessionId);
      this.store.enqueue({
        text: `${label}${desc}
${e.kind === "approval" ? `\u56DE\u590D /approve ${id} \u540C\u610F\uFF0C/deny ${id} \u62D2\u7EDD` : `\u56DE\u590D /answer ${id} \u4F60\u7684\u56DE\u7B54`}
5 \u5206\u949F\u5185\u6709\u6548\u3002`,
        submissionId: m.id,
        sessionId: e.sessionId,
        source: `interaction:${this.store.epoch}:${e.rpcId}:${id}`,
        payload: { control: true, interactionId: id }
      });
    } else if (e.type === "interaction-resolved") {
      for (const [id, item] of this.interactions)
        if (item.rpcId === e.rpcId) {
          item.state = "resolved";
          this.store.cancelInteractionDelivery(id);
          this.store.db.prepare("UPDATE interactions SET state='resolved' WHERE id=?").run(id);
        }
    }
  }
  async enqueuePresentedFiles(event) {
    const submission = this.store.submission(event.sessionId, event.messageId);
    if (!submission || !this.running) return;
    for (const [index, file] of event.files.entries()) {
      if (!this.running) return;
      const source = `presented:${submission.epoch}:${event.callId}:${index}`;
      if (this.store.messageBySource(source)) continue;
      const path = isAbsolute3(file.path) ? file.path : resolve(event.cwd, file.path);
      const attachment = await this.files.snapshot(path, [event.cwd]);
      this.store.enqueue({
        text: "",
        attachments: [attachment],
        sessionId: event.sessionId,
        submissionId: submission.id,
        source
      });
    }
    void this.pump();
  }
  expirePicker() {
    const picker = this.store.picker();
    if (picker && picker.expiresAt <= Date.now()) this.store.clearPicker();
  }
  /** Host-side catalog with a deterministic fallback for old tests/adapters. */
  async catalog() {
    return this.catalogView();
  }
  async catalogView() {
    if (this.catalogCache && Date.now() - this.catalogCache.at < 3e3)
      return this.catalogCache.value;
    const selection = this.store.selection();
    let workspaces = [];
    let other = null;
    let source;
    if (this.dsh.getCatalog) {
      try {
        source = await this.dsh.getCatalog(selection?.sessionId);
      } catch {
        source = void 0;
      }
    }
    if (source) {
      workspaces = source.workspaces;
      other = source.other;
    } else {
      const targets = await this.dsh.getTargets();
      const sessions = targets.map((target) => ({
        sessionId: target.sessionId,
        title: target.cwd?.split(/[\\/]/).filter(Boolean).at(-1) ?? "\u672A\u547D\u540D\u4F1A\u8BDD",
        ...target.cwd ? { cwd: target.cwd } : {},
        updatedAt: 0,
        running: target.status === "running",
        blank: false,
        current: target.sessionId === selection?.sessionId
      }));
      if (sessions.length)
        workspaces = [
          {
            workspaceId: null,
            title: "\u9ED8\u8BA4",
            available: true,
            sessions,
            total: sessions.length
          }
        ];
    }
    const mark = (session) => ({
      current: session.sessionId === selection?.sessionId
    });
    workspaces = workspaces.map((workspace) => ({
      ...workspace,
      sessions: workspace.sessions.map((session) => ({
        ...session,
        ...mark(session)
      }))
    }));
    if (other)
      other = {
        ...other,
        sessions: other.sessions.map((session) => ({
          ...session,
          ...mark(session)
        }))
      };
    const value = {
      workspaces,
      other,
      selection: selection ?? null,
      waiting: this.store.waitingCount(),
      updatedAt: Date.now()
    };
    this.catalogCache = { value, at: Date.now() };
    return value;
  }
  workspaceMenuText(catalog) {
    const items = [
      ...catalog.workspaces,
      ...catalog.other ? [catalog.other] : []
    ];
    if (!items.length)
      return "\u3010\u5FAE\u4FE1\u901A\u9053\u3011\u8FD8\u6CA1\u6709\u53EF\u7528\u5DE5\u4F5C\u533A\u3002\u8BF7\u5148\u5728\u7535\u8111\u7AEF DSH \u6253\u5F00\u6216\u521B\u5EFA\u4E00\u4E2A\u5DE5\u4F5C\u533A\u3002";
    const current = catalog.selection;
    const lines = items.map((workspace, index) => {
      const parts = [
        `${index + 1}. ${short(workspace.title, 32)}`,
        `${workspace.total} \u4E2A\u4F1A\u8BDD`
      ];
      if (current && workspace.workspaceId === current.workspaceId)
        parts.push("\u5F53\u524D");
      if (workspace.workspaceId === null) parts.push("\u672A\u5F52\u5165\u5DE5\u4F5C\u533A");
      else if (workspace.total === 0) parts.push("\u53EF\u65B0\u5EFA");
      if (!workspace.available && workspace.workspaceId !== null)
        parts.push("\u76EE\u5F55\u4E0D\u5B58\u5728");
      return parts.join(" \xB7 ");
    });
    return `\u3010\u5FAE\u4FE1\u901A\u9053\u3011\u8BF7\u9009\u62E9\u5DE5\u4F5C\u533A\uFF08\u56DE\u590D\u5E8F\u53F7\uFF09\uFF1A
${lines.join("\n")}
\u56DE\u590D /cancel \u53D6\u6D88\u3002\u9009\u597D\u540E\uFF0C\u7B49\u5F85\u4E2D\u7684\u6D88\u606F\u4F1A\u6309\u987A\u5E8F\u53D1\u9001\u3002`;
  }
  sessionMenuText(workspace, page) {
    const pageSize = 10;
    const start = page * pageSize;
    const sessions = workspace.sessions.slice(start, start + pageSize);
    const lines = sessions.map((session, index) => {
      const parts = [
        `${start + index + 1}. ${short(session.title, 30)}`,
        relativeTime(session.updatedAt),
        session.running ? "\u6267\u884C\u4E2D" : "\u7A7A\u95F2"
      ];
      if (session.current) parts.push("\u5F53\u524D");
      return parts.join(" \xB7 ");
    });
    if (workspace.workspaceId !== null) lines.push("0. \u65B0\u5EFA\u4F1A\u8BDD");
    if (!sessions.length)
      lines.push(
        workspace.workspaceId === null ? "\uFF08\u6CA1\u6709\u53EF\u7EE7\u7EED\u7684\u4F1A\u8BDD\uFF09" : "\uFF08\u8FD8\u6CA1\u6709\u4F1A\u8BDD\uFF0C\u56DE\u590D 0 \u65B0\u5EFA\uFF09"
      );
    const remaining = workspace.total - (start + sessions.length);
    const more = remaining > 0 ? `
\u8FD8\u6709 ${remaining} \u4E2A\u66F4\u65E9\u4F1A\u8BDD\uFF0C\u56DE\u590D /more\u3002` : "";
    return `\u3010${short(workspace.title, 32)}\u3011\u8BF7\u9009\u62E9\u4F1A\u8BDD\uFF1A
${lines.join("\n")}${more}
\u56DE\u590D\u5E8F\u53F7\uFF1B/back \u8FD4\u56DE\u5DE5\u4F5C\u533A\uFF1B/cancel \u53D6\u6D88\u3002`;
  }
  async handlePickerReply(m) {
    const picker = this.store.picker();
    if (!picker || picker.expiresAt <= Date.now()) {
      if (picker) this.store.clearPicker();
      return false;
    }
    const text = m.text.trim();
    if (!/^\d+$/.test(text)) {
      if (!text.startsWith("/") && this.store.selection())
        this.store.clearPicker();
      return false;
    }
    await this.selectByNumber(m, picker, Number(text));
    return true;
  }
  async selectByNumber(m, picker, index) {
    const catalog = await this.catalogView();
    if (picker.stage === "workspace") {
      const items = [
        ...catalog.workspaces,
        ...catalog.other ? [catalog.other] : []
      ];
      const workspace = items[index - 1];
      if (!workspace) {
        this.store.update(m.id, "completed");
        this.enqueueText(
          "\u6CA1\u6709\u8FD9\u4E2A\u5E8F\u53F7\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u3002",
          m,
          `picker:invalid:${m.id}`
        );
        return;
      }
      this.store.setPicker({
        stage: "session",
        ...workspace.workspaceId !== null ? { workspaceId: workspace.workspaceId } : {},
        page: 0,
        expiresAt: Date.now() + 10 * 6e4
      });
      this.store.update(m.id, "completed");
      this.enqueueText(
        this.sessionMenuText(workspace, 0),
        m,
        `picker:session:${m.id}`
      );
      return;
    }
    const group = picker.workspaceId === void 0 ? catalog.other : catalog.workspaces.find(
      (workspace) => workspace.workspaceId === picker.workspaceId
    ) ?? null;
    if (!group) {
      this.store.update(m.id, "completed");
      this.enqueueText(
        "\u5DE5\u4F5C\u533A\u5DF2\u4E0D\u53EF\u7528\uFF0C\u8BF7 /switch \u91CD\u65B0\u9009\u62E9\u3002",
        m,
        `picker:gone:${m.id}`
      );
      return;
    }
    if (index === 0) {
      if (group.workspaceId === null) {
        this.store.update(m.id, "completed");
        this.enqueueText(
          "\u300C\u5176\u4ED6\u4F1A\u8BDD\u300D\u4E0D\u652F\u6301\u65B0\u5EFA\uFF0C\u8BF7\u5148\u9009\u62E9\u5177\u4F53\u5DE5\u4F5C\u533A\u3002",
          m,
          `picker:other-new:${m.id}`
        );
        return;
      }
      await this.createForPicker(m, group);
      return;
    }
    const session = group.sessions[picker.page * 10 + index - 1];
    if (!session) {
      this.store.update(m.id, "completed");
      this.enqueueText(
        "\u6CA1\u6709\u8FD9\u4E2A\u5E8F\u53F7\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9\u3002",
        m,
        `picker:invalid:${m.id}`
      );
      return;
    }
    this.store.update(m.id, "completed");
    await this.selectSession(m, group, session);
  }
  async selectSession(m, workspace, session) {
    this.store.setSelection({
      workspaceId: workspace.workspaceId,
      sessionId: session.sessionId,
      ...session.cwd ? { cwd: session.cwd } : {},
      source: "wechat"
    });
    this.store.clearPicker();
    this.store.releaseWaiting(session.sessionId);
    this.catalogCache = void 0;
    this.titleCache.set(session.sessionId, session.title);
    this.enqueueText(
      `\u3010\u5FAE\u4FE1\u901A\u9053\u3011\u5DF2\u5207\u6362\u5230\u300C${short(session.title, 30)}\u300D\u3002\u76F4\u63A5\u53D1\u6D88\u606F\u5373\u53EF\uFF0C/switch \u6362\u4F1A\u8BDD\uFF0C/status \u770B\u72B6\u6001\u3002`,
      m,
      `picker:selected:${m.id}`
    );
    void this.pump();
  }
  async createForPicker(m, workspace) {
    const path = workspace.path;
    if (!path) {
      this.store.update(m.id, "completed");
      this.enqueueText(
        "\u8FD9\u4E2A\u5206\u7EC4\u6CA1\u6709\u786E\u5B9A\u7684\u76EE\u5F55\uFF0C\u4E0D\u80FD\u65B0\u5EFA\u4F1A\u8BDD\u3002",
        m,
        `picker:new-no-dir:${m.id}`
      );
      return;
    }
    if (!workspace.available) {
      this.store.update(m.id, "completed");
      this.enqueueText(
        "\u5DE5\u4F5C\u533A\u76EE\u5F55\u4E0D\u5B58\u5728\uFF0C\u65E0\u6CD5\u65B0\u5EFA\u4F1A\u8BDD\u3002\u8BF7\u5148\u5728\u7535\u8111\u7AEF\u6062\u590D\u76EE\u5F55\u3002",
        m,
        `picker:new-missing:${m.id}`
      );
      return;
    }
    if (!this.dsh.createSession) {
      this.store.update(m.id, "failed", "DSH_CREATE_UNAVAILABLE");
      this.enqueueText(
        "\u5F53\u524D DSH \u4E0D\u652F\u6301\u4ECE\u5FAE\u4FE1\u65B0\u5EFA\u4F1A\u8BDD\uFF0C\u8BF7\u5148\u5728\u7535\u8111\u7AEF\u521B\u5EFA\u3002",
        m,
        `picker:new-unsupported:${m.id}`
      );
      return;
    }
    try {
      const sessionId = await this.dsh.createSession(path);
      this.store.setSelection({
        workspaceId: workspace.workspaceId,
        sessionId,
        cwd: path,
        source: "wechat"
      });
      this.store.clearPicker();
      this.store.releaseWaiting(sessionId);
      this.catalogCache = void 0;
      this.store.update(m.id, "completed");
      this.enqueueText(
        `\u3010\u5FAE\u4FE1\u901A\u9053\u3011\u5DF2\u5728\u300C${short(workspace.title, 30)}\u300D\u65B0\u5EFA\u4F1A\u8BDD\uFF0C\u6B63\u5728\u53D1\u9001\u2026`,
        m,
        `picker:new:${m.id}`
      );
      void this.pump();
    } catch (error) {
      this.store.update(m.id, "failed", safeCode(error));
      this.enqueueText(
        "\u65B0\u5EFA\u4F1A\u8BDD\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u5728\u7535\u8111\u7AEF\u65B0\u5EFA\u3002",
        m,
        `picker:new-failed:${m.id}`
      );
    }
  }
  async ensurePicker(m) {
    const picker = this.store.picker();
    if (picker && picker.expiresAt > Date.now()) return;
    const catalog = await this.catalogView();
    if (!catalog.workspaces.length && !catalog.other) {
      const last = this.store.get("pickerPromptAt", 0);
      if (Date.now() - last < 6e4) return;
      this.store.set("pickerPromptAt", Date.now());
      this.enqueueText(
        "\u3010\u5FAE\u4FE1\u901A\u9053\u3011\u8FD8\u6CA1\u6709\u53EF\u7528\u5DE5\u4F5C\u533A\u3002\u8BF7\u5148\u5728\u7535\u8111\u7AEF DSH \u6253\u5F00\u6216\u521B\u5EFA\u4E00\u4E2A\u5DE5\u4F5C\u533A\u3002",
        m,
        `picker:empty:${m.id}`,
        { control: true }
      );
      return;
    }
    const only = catalog.workspaces.length === 1 && !catalog.other ? catalog.workspaces[0] : void 0;
    if (only) {
      this.store.setPicker({
        stage: "session",
        ...only.workspaceId !== null ? { workspaceId: only.workspaceId } : {},
        page: 0,
        expiresAt: Date.now() + 10 * 6e4
      });
      this.enqueueText(
        this.sessionMenuText(only, 0),
        m,
        `picker:session:${m.id}`,
        { control: true }
      );
    } else {
      this.store.setPicker({
        stage: "workspace",
        page: 0,
        expiresAt: Date.now() + 10 * 6e4
      });
      this.enqueueText(
        this.workspaceMenuText(catalog),
        m,
        `picker:workspace:${m.id}`,
        { control: true }
      );
    }
  }
  async openPicker(m) {
    this.store.clearPicker();
    const catalog = await this.catalogView();
    if (!catalog.workspaces.length && !catalog.other) {
      this.enqueueText(
        this.workspaceMenuText(catalog),
        m,
        `picker:none:${m.id}`
      );
      return;
    }
    const only = catalog.workspaces.length === 1 && !catalog.other ? catalog.workspaces[0] : void 0;
    if (only) {
      this.store.setPicker({
        stage: "session",
        ...only.workspaceId !== null ? { workspaceId: only.workspaceId } : {},
        page: 0,
        expiresAt: Date.now() + 10 * 6e4
      });
      this.enqueueText(
        this.sessionMenuText(only, 0),
        m,
        `picker:session:${m.id}`
      );
    } else {
      this.store.setPicker({
        stage: "workspace",
        page: 0,
        expiresAt: Date.now() + 10 * 6e4
      });
      this.enqueueText(
        this.workspaceMenuText(catalog),
        m,
        `picker:workspace:${m.id}`
      );
    }
  }
  async morePicker(m) {
    const picker = this.store.picker();
    if (!picker || picker.stage !== "session") {
      this.enqueueText(
        "\u5F53\u524D\u6CA1\u6709\u53EF\u7FFB\u9875\u7684\u4F1A\u8BDD\u5217\u8868\u3002",
        m,
        `picker:more-none:${m.id}`
      );
      return;
    }
    const catalog = await this.catalogView();
    const group = picker.workspaceId === void 0 ? catalog.other : catalog.workspaces.find(
      (workspace) => workspace.workspaceId === picker.workspaceId
    ) ?? null;
    if (!group) {
      this.enqueueText(
        "\u5DE5\u4F5C\u533A\u5DF2\u4E0D\u53EF\u7528\uFF0C\u8BF7 /switch \u91CD\u65B0\u9009\u62E9\u3002",
        m,
        `picker:more-gone:${m.id}`
      );
      return;
    }
    const next = picker.page + 1;
    if (next * 10 >= group.total) {
      this.enqueueText("\u6CA1\u6709\u66F4\u591A\u4F1A\u8BDD\u4E86\u3002", m, `picker:more-end:${m.id}`);
      return;
    }
    this.store.setPicker({
      ...picker,
      page: next,
      expiresAt: Date.now() + 10 * 6e4
    });
    this.enqueueText(
      this.sessionMenuText(group, next),
      m,
      `picker:more:${m.id}`
    );
  }
  async backPicker(m) {
    const catalog = await this.catalogView();
    this.store.setPicker({
      stage: "workspace",
      page: 0,
      expiresAt: Date.now() + 10 * 6e4
    });
    this.enqueueText(this.workspaceMenuText(catalog), m, `picker:back:${m.id}`);
  }
  async labelFor(sessionId) {
    if (!sessionId) return "";
    const selection = this.store.selection();
    if (selection?.sessionId === sessionId) return "";
    const title = await this.sessionTitle(sessionId);
    return title ? `\u3010${short(title, 24)}\u3011
` : "";
  }
  async sessionTitle(sessionId) {
    const cached = this.titleCache.get(sessionId);
    if (cached) return cached;
    try {
      const title = await this.dsh.title?.(sessionId);
      if (title) {
        this.titleCache.set(sessionId, title);
        return title;
      }
    } catch {
    }
    return void 0;
  }
  ensureProgress(m, turn) {
    if (!m.sessionId || this.closed) return;
    const existing = this.progress.get(m.id);
    if (existing) {
      if (turn !== void 0) existing.turn = turn;
      return;
    }
    const entry = {
      count: 0,
      startedAt: Date.now(),
      sessionId: m.sessionId,
      ...turn !== void 0 ? { turn } : {},
      step: "",
      timer: void 0
    };
    entry.timer = setInterval(
      () => {
        void this.tickProgress(m.id);
      },
      3 * 60 * 1e3
    );
    entry.timer.unref?.();
    this.progress.set(m.id, entry);
  }
  async tickProgress(id) {
    const entry = this.progress.get(id);
    if (!entry) return;
    if (!this.running || entry.count >= 5) {
      this.stopProgress(id);
      return;
    }
    const message = this.store.message(id);
    if (!message) {
      this.stopProgress(id);
      return;
    }
    entry.count++;
    const minutes = Math.max(
      1,
      Math.round((Date.now() - entry.startedAt) / 6e4)
    );
    const label = await this.labelFor(entry.sessionId);
    const step = entry.step ? `
\u5F53\u524D\uFF1A${entry.step}` : "";
    this.enqueueText(
      `\u4ECD\u5728\u5904\u7406\uFF0C\u5DF2\u8FDB\u884C ${minutes} \u5206\u949F\u2026${step}`,
      message,
      `progress:${message.epoch}:${id}:${entry.count}`,
      { label, control: true }
    );
    if (entry.count >= 5) this.stopProgress(id);
  }
  setProgressStep(sessionId, turn, step) {
    for (const entry of this.progress.values())
      if (entry.sessionId === sessionId && (entry.turn === void 0 || entry.turn === turn))
        entry.step = step;
  }
  stopProgress(id) {
    const entry = this.progress.get(id);
    if (!entry) return;
    clearInterval(entry.timer);
    this.progress.delete(id);
  }
  stopAllProgress() {
    for (const id of [...this.progress.keys()]) this.stopProgress(id);
  }
  async resetSelection(cancelWaiting = true) {
    this.store.clearPicker();
    if (cancelWaiting) this.store.cancelWaiting();
    this.store.clearSelection();
    this.catalogCache = void 0;
    return this.status();
  }
  listInteractions() {
    return {
      items: [...this.interactions.values()].map(
        ({ rpcId, payload, messageId, ...safe }) => ({
          ...safe,
          ...safe.sessionId && this.titleCache.get(safe.sessionId) ? { sessionTitle: this.titleCache.get(safe.sessionId) } : {}
        })
      )
    };
  }
  async resolveInteraction(id, decision, text) {
    const i = this.interactions.get(id);
    if (!i || i.state !== "pending" || i.expiresAt <= Date.now())
      throw new Error("INTERACTION_EXPIRED");
    i.state = "resolving";
    try {
      if (i.kind === "approval") {
        const ok = await this.dsh.answerApproval(
          i.rpcId,
          decision === "approve" ? "allowed-once" : "rejected"
        );
        if (ok === false) throw new Error("INTERACTION_EXPIRED");
      } else {
        if (!text?.trim()) throw new Error("ANSWER_REQUIRED");
        const questions = i.payload.questions ?? [];
        if (questions.length !== 1) throw new Error("ANSWER_IN_DSH_REQUIRED");
        const ok = await this.dsh.answerQuestions(i.rpcId, {
          answers: [{ id: questions[0].id, selected: [], custom: text }]
        });
        if (ok === false) throw new Error("INTERACTION_EXPIRED");
      }
      if (i.state !== "resolved") i.state = "submitted";
      this.store.cancelInteractionDelivery(id);
      this.store.db.prepare("UPDATE interactions SET state=? WHERE id=?").run(i.state, id);
    } catch (e) {
      i.state = safeCode(e) === "INTERACTION_EXPIRED" ? "expired" : safeCode(e) === "DSH_INTERACTION_RESPONSE_FAILED" ? "uncertain" : "pending";
      throw e;
    }
    return { ok: true };
  }
  expireInteractions() {
    for (const [id, i] of this.interactions)
      if (i.state === "pending" && Date.now() >= i.expiresAt) {
        i.state = "expired";
        this.store.cancelInteractionDelivery(id);
        this.store.db.prepare("UPDATE interactions SET state='expired' WHERE id=?").run(id);
        if (i.kind === "approval")
          void this.dsh.answerApproval(i.rpcId, "rejected").catch(() => {
          });
      }
  }
  async command(m) {
    try {
      const [command, id, ...rest] = m.text.trim().split(/\s+/);
      let text;
      if (command === "/switch") {
        await this.openPicker(m);
      } else if (command === "/more") {
        await this.morePicker(m);
      } else if (command === "/back") {
        await this.backPicker(m);
      } else if (command === "/cancel") {
        const count = this.store.waitingCount();
        this.store.cancelWaiting();
        this.store.clearPicker();
        text = `\u5DF2\u53D6\u6D88\u9009\u62E9${count ? `\uFF0C\u5E76\u53D6\u6D88 ${count} \u6761\u7B49\u5F85\u4E2D\u7684\u6D88\u606F` : ""}\u3002`;
      } else if (command === "/history") {
        const selection = this.store.selection();
        if (!selection) {
          text = "\u5148\u7528 /switch \u9009\u62E9\u4F1A\u8BDD\u3002";
        } else {
          const requested = id && /^\d+$/.test(id) ? Number(id) : 5;
          const turns = Math.max(1, Math.min(requested, 20));
          const history = await this.dsh.history?.(selection.sessionId, turns);
          if (history === void 0) {
            text = "\u5F53\u524D DSH \u4E0D\u652F\u6301\u8BFB\u53D6\u4F1A\u8BDD\u5386\u53F2\u3002";
          } else if (!history) {
            text = "\u5F53\u524D\u4F1A\u8BDD\u8FD8\u6CA1\u6709\u5DF2\u5B8C\u6210\u7684\u6587\u672C\u5BF9\u8BDD\u3002";
          } else {
            const title = await this.sessionTitle(selection.sessionId) ?? "\u5F53\u524D\u4F1A\u8BDD";
            text = `\u3010${short(title, 30)}\u3011\u6700\u8FD1 ${turns} \u8F6E\uFF1A

${history}`;
          }
        }
      } else if (command === "/rename") {
        const selection = this.store.selection();
        const title = [id, ...rest].filter(Boolean).join(" ").trim();
        if (!selection) {
          text = "\u5148\u7528 /switch \u9009\u62E9\u4F1A\u8BDD\u3002";
        } else if (!title) {
          text = "\u7528\u6CD5\uFF1A/rename \u65B0\u6807\u9898";
        } else if (!this.dsh.renameSession) {
          text = "\u5F53\u524D DSH \u4E0D\u652F\u6301\u91CD\u547D\u540D\u4F1A\u8BDD\u3002";
        } else {
          await this.dsh.renameSession(selection.sessionId, title);
          this.titleCache.set(selection.sessionId, title);
          this.catalogCache = void 0;
          text = `\u3010\u5FAE\u4FE1\u901A\u9053\u3011\u5DF2\u91CD\u547D\u540D\u4E3A\u300C${short(title, 30)}\u300D\u3002`;
        }
      } else if (command === "/status") {
        const selection = this.store.selection();
        const parts = [`\u3010\u5FAE\u4FE1\u901A\u9053\u3011\u8FDE\u63A5\uFF1A${connectionLabel(this.connection)}`];
        if (selection) {
          const catalog = await this.catalogView();
          const group = [
            ...catalog.workspaces,
            ...catalog.other ? [catalog.other] : []
          ].find(
            (workspace) => workspace.sessions.some(
              (session2) => session2.sessionId === selection.sessionId
            )
          );
          const session = group?.sessions.find(
            (item) => item.sessionId === selection.sessionId
          );
          parts.push(`\u5DE5\u4F5C\u533A\uFF1A${group?.title ?? "\u5176\u4ED6\u4F1A\u8BDD"}`);
          parts.push(`\u4F1A\u8BDD\uFF1A${session?.title ?? selection.sessionId}`);
        } else {
          parts.push("\u4F1A\u8BDD\uFF1A\u672A\u9009\u62E9\uFF08\u53D1\u6D88\u606F\u4F1A\u5148\u8BA9\u4F60\u9009\u5DE5\u4F5C\u533A\uFF09");
        }
        parts.push(`\u7B49\u5F85\u9009\u62E9\uFF1A${this.store.waitingCount()}`);
        parts.push(`\u8FD0\u884C\u4E2D\uFF1A${this.store.runningCount()}`);
        parts.push(`\u81EA\u52A8\u8FDE\u63A5\uFF1A${this.autoStart() ? "\u5F00" : "\u5173"}`);
        text = parts.join("\n");
      } else if (command === "/stop") {
        const selection = this.store.selection();
        if (!selection) {
          text = "\u5F53\u524D\u6CA1\u6709\u9009\u4E2D\u7684\u4F1A\u8BDD\u3002";
        } else {
          await this.stopSession(selection.sessionId);
          text = "\u5DF2\u8BF7\u6C42\u505C\u6B62\u5F53\u524D\u4F1A\u8BDD\u7684\u5FAE\u4FE1\u4EFB\u52A1\u3002\u684C\u9762\u53D1\u8D77\u7684\u4EFB\u52A1\u4E0D\u53D7\u5F71\u54CD\u3002";
        }
      } else if (command === "/approve" || command === "/deny") {
        if (!id) {
          text = `\u7528\u6CD5\uFF1A${command} <id>`;
        } else {
          await this.resolveInteraction(
            id,
            command === "/approve" ? "approve" : "deny"
          );
          text = "\u7B54\u590D\u5DF2\u63D0\u4EA4\uFF0C\u6700\u7EC8\u72B6\u6001\u4EE5 DSH \u4E3A\u51C6\u3002";
        }
      } else if (command === "/answer") {
        if (!id) {
          text = "\u7528\u6CD5\uFF1A/answer <id> \u4F60\u7684\u56DE\u7B54";
        } else {
          await this.resolveInteraction(id, "answer", rest.join(" "));
          text = "\u56DE\u7B54\u5DF2\u63D0\u4EA4\u3002";
        }
      } else if (command === "/help") {
        text = helpText();
      } else {
        text = `\u672A\u77E5\u547D\u4EE4\u3002
${helpText()}`;
      }
      this.store.update(m.id, "completed");
      if (text) this.enqueueText(text, m, `command:${m.id}`);
    } catch (e) {
      this.store.update(m.id, "failed", safeCode(e));
      this.enqueueText(
        "\u6307\u4EE4\u672A\u5B8C\u6210\uFF0C\u8BF7\u5728\u7535\u8111\u7AEF\u67E5\u770B\u5F53\u524D\u72B6\u6001\u3002",
        m,
        `command:${m.id}`
      );
    }
  }
  async stopSession(sessionId) {
    for (const m of this.store.incoming())
      if (m.sessionId === sessionId) {
        if (["accepted", "running", "uncertain"].includes(m.state))
          await this.dsh.cancel(sessionId, m.dshMessageId);
        else if (!m.text.startsWith("/")) this.store.update(m.id, "cancelled");
      }
    return { ok: true };
  }
  async deliver() {
    const account = this.account();
    if (!account) return;
    const contextCipher = this.store.get("context", null);
    const context = contextCipher ? this.vault.open(contextCipher) : void 0;
    const blocked = /* @__PURE__ */ new Set();
    const out = this.store.outgoing().sort(
      (a, b) => Number(Boolean(b.payload?.control)) - Number(Boolean(a.payload?.control))
    );
    for (const m of out) {
      if (!this.running) return;
      const key = m.submissionId ?? m.id;
      const control = Boolean(m.payload?.control);
      if (!control && blocked.has(key)) continue;
      if (!["queued", "retry_wait"].includes(m.state) || m.nextAttempt > Date.now()) {
        if (!control) blocked.add(key);
        continue;
      }
      if (!context || context.epoch !== m.epoch) {
        this.store.update(m.id, "waiting_context");
        blocked.add(key);
        continue;
      }
      let sendStarted = false;
      try {
        this.store.attempt(m.id);
        const items = [];
        if (m.text) items.push({ type: 1, text_item: { text: m.text } });
        for (const a of m.attachments) {
          const bytes = await this.files.read(a);
          items.push(
            await this.rpc.call("upload", {
              bytes,
              toUserId: account.ownerId,
              kind: a.kind,
              fileName: a.name
            })
          );
        }
        if (!this.running) {
          this.store.update(m.id, "queued");
          return;
        }
        sendStarted = true;
        await this.rpc.call("send", {
          toUserId: account.ownerId,
          contextToken: context.value,
          clientId: m.clientId,
          items
        });
        this.store.update(m.id, "sent");
      } catch (e) {
        const err = e;
        const current = this.store.message(m.id);
        this.store.set(`delivery-diagnostic:${m.id}`, {
          phase: sendStarted ? "send" : "prepare",
          kind: err.kind ?? "unknown",
          code: err.remoteCode ?? null,
          reason: deliveryReason(err),
          at: Date.now()
        });
        if (sendStarted && current.state === "sending" && (!err.kind || err.kind === "uncertain"))
          this.store.update(m.id, "uncertain", "DELIVERY_UNCERTAIN");
        else if (err.remoteCode === -2 || err.remoteCode === -14)
          this.store.update(
            m.id,
            "waiting_context",
            "DELIVERY_WAITING_CONTEXT"
          );
        else if (current.attempts >= 8 || err.kind === "protocol")
          this.store.update(m.id, "failed", safeCode(err));
        else
          this.store.defer(
            m.id,
            "retry_wait",
            safeCode(err),
            Math.min(6e4, 1e3 * 2 ** current.attempts)
          );
        blocked.add(key);
      }
    }
  }
  listMessages(options) {
    const result = this.store.list(options);
    return {
      items: result.items.map((m) => this.view(m)),
      nextCursor: result.nextCursor
    };
  }
  view(m) {
    return {
      id: m.id,
      direction: m.direction,
      text: m.text,
      state: m.state,
      createdAt: m.createdAt,
      sessionId: m.sessionId ?? void 0,
      ...m.sessionId && this.titleCache.get(m.sessionId) ? { sessionTitle: this.titleCache.get(m.sessionId) } : {},
      ...m.source ? { source: m.source } : {},
      submissionId: m.submissionId ?? void 0,
      deliveryId: m.direction === "out" ? m.id : void 0,
      error: m.error ?? void 0,
      attachments: m.attachments.map((a) => ({
        id: a.id,
        name: a.name,
        mime: a.mime,
        size: a.size,
        url: `/dsh-wechat-channel/api/attachments/${a.id}`
      }))
    };
  }
  async sendAttachment(sessionId, messageId, path, callId) {
    const m = this.store.submission(sessionId, messageId);
    if (!m) throw new Error("NO_WECHAT_SUBMISSION");
    const target = (await this.dsh.getTargets()).find(
      (t) => t.sessionId === sessionId
    );
    if (!target?.cwd) throw new Error("WORKSPACE_UNAVAILABLE");
    const a = await this.files.snapshot(path, [target.cwd]);
    this.store.enqueue({
      text: "",
      attachments: [a],
      sessionId,
      submissionId: m.id,
      source: `attachment:${m.epoch}:${callId}:${a.sha256}`
    });
    return { queued: true };
  }
  async delay(ms) {
    const until = Date.now() + ms;
    while (this.running && Date.now() < until)
      await pause(Math.min(100, until - Date.now()));
  }
  async retryMessage(id) {
    const m = this.store.message(id);
    if (!m || m.direction !== "in" || m.epoch !== this.store.epoch || m.state !== "failed")
      throw new Error("INVALID_STATE");
    if (m.sessionId && m.dshMessageId) {
      const obs = await this.dsh.reconcile(m.sessionId, m.dshMessageId);
      if (obs.state !== "absent") throw new Error("ALREADY_SUBMITTED");
    }
    this.store.update(id, "received");
    return { ok: true };
  }
  async cancelMessage(id) {
    const m = this.store.message(id);
    if (!m || m.direction !== "in" || m.epoch !== this.store.epoch)
      throw new Error("NOT_FOUND");
    if (m.sessionId && m.dshMessageId && ["accepted", "running", "uncertain"].includes(m.state))
      await this.dsh.cancel(m.sessionId, m.dshMessageId);
    this.store.update(id, "cancelled");
    return { ok: true };
  }
  async close() {
    await this.stop();
    this.closed = true;
    this.loginGeneration++;
    this.unsubscribe();
    await this.deliverableQueue.catch(() => {
    });
    await this.dsh.dispose();
    this.store.close();
  }
};
var short = (value, max) => {
  const text = value.trim();
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}\u2026`;
};
var relativeTime = (at) => {
  if (!at) return "\u2014";
  const diff = Math.max(0, Date.now() - at);
  if (diff < 6e4) return "\u521A\u521A";
  if (diff < 36e5) return `${Math.floor(diff / 6e4)} \u5206\u949F\u524D`;
  if (diff < 864e5) return `${Math.floor(diff / 36e5)} \u5C0F\u65F6\u524D`;
  if (diff < 1728e5) return "\u6628\u5929";
  if (diff < 7 * 864e5) return `${Math.floor(diff / 864e5)} \u5929\u524D`;
  return new Date(at).toLocaleDateString("zh-CN");
};
var connectionLabel = (value) => ({
  connected: "\u5DF2\u8FDE\u63A5",
  connecting: "\u8FDE\u63A5\u4E2D",
  reconnecting: "\u6B63\u5728\u91CD\u65B0\u8FDE\u63A5",
  stopped: "\u5DF2\u505C\u6B62",
  auth_required: "\u9700\u8981\u91CD\u65B0\u626B\u7801",
  disconnected: "\u5DF2\u65AD\u5F00"
})[value] ?? value;
var helpText = () => [
  "\u3010\u5FAE\u4FE1\u901A\u9053\u3011\u53EF\u7528\u547D\u4EE4\uFF1A",
  "/switch \u9009\u62E9\u5DE5\u4F5C\u533A/\u4F1A\u8BDD",
  "/more \u4F1A\u8BDD\u5217\u8868\u4E0B\u4E00\u9875",
  "/back \u8FD4\u56DE\u5DE5\u4F5C\u533A\u83DC\u5355",
  "/cancel \u53D6\u6D88\u9009\u62E9\u5E76\u6E05\u7A7A\u7B49\u5F85\u6D88\u606F",
  "/history [n] \u6700\u8FD1 n \u8F6E\u5BF9\u8BDD\uFF08\u9ED8\u8BA4 5\uFF0C\u6700\u591A 20\uFF09",
  "/rename \u65B0\u6807\u9898 \u91CD\u547D\u540D\u5F53\u524D\u4F1A\u8BDD",
  "/status \u8FDE\u63A5\u4E0E\u5F53\u524D\u72B6\u6001",
  "/stop \u505C\u6B62\u5F53\u524D\u4F1A\u8BDD\u7684\u5FAE\u4FE1\u4EFB\u52A1",
  "/approve <id> / /deny <id> \u5904\u7406\u786E\u8BA4",
  "/answer <id> \u56DE\u7B54 \u56DE\u7B54\u5355\u5B57\u6BB5\u95EE\u9898",
  "/help \u547D\u4EE4\u901F\u67E5",
  "\u5176\u4ED6\u6587\u5B57\u76F4\u63A5\u4EA4\u7ED9\u5F53\u524D\u4F1A\u8BDD\u3002"
].join("\n");
function safeCode(e) {
  const message = e instanceof Error ? e.message : "";
  return /^[A-Z_]{3,80}$/.test(message) ? message : "OPERATION_FAILED";
}
function imageMime(b) {
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (b[0] === 255 && b[1] === 216) return "image/jpeg";
  if (b.subarray(0, 3).toString() === "GIF") return "image/gif";
  if (b.subarray(8, 12).toString() === "WEBP") return "image/webp";
  throw new Error("UNSUPPORTED_IMAGE");
}
function interactionDescription(kind, p) {
  if (kind === "approval")
    return `DSH \u8BF7\u6C42\u786E\u8BA4\uFF1A${String(p.toolName ?? "\u5DE5\u5177\u64CD\u4F5C")}
${String(p.reason ?? "\u8BF7\u5728\u7535\u8111\u7AEF\u6838\u5BF9\u64CD\u4F5C\u8BE6\u60C5")}`;
  const qs = p.questions;
  return qs?.map((q) => q.question ?? q.header ?? "\u8BF7\u56DE\u7B54").join("\n") ?? "DSH \u9700\u8981\u8865\u5145\u4FE1\u606F\uFF0C\u8BF7\u5728\u7535\u8111\u7AEF\u67E5\u770B\u8BE6\u60C5\u3002";
}
var pause = (ms) => new Promise((r) => setTimeout(r, ms));
function deliveryReason(error) {
  const value = error.message;
  if (/^iLink HTTP \d{3}$/.test(value) || /^iLink rejected request \(-?\d+\)$/.test(value) || /^WORKER_[A-Z_]+$/.test(value))
    return value;
  if ([
    "Send acceptance not confirmed",
    "Invalid iLink response",
    "iLink request interrupted or network unavailable"
  ].includes(value))
    return value;
  return "OPERATION_FAILED";
}

// src/host/http.ts
function allowedRequest(req) {
  const remote = req.socket.remoteAddress;
  if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remote ?? ""))
    return false;
  let url;
  try {
    url = new URL(`http://${req.headers.host}`);
  } catch {
    return false;
  }
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return false;
  if (req.headers.origin && req.headers.origin !== url.origin) return false;
  if (req.method !== "GET" && (req.headers["x-dsh-wechat-channel"] !== "1" || !req.headers["content-type"]?.startsWith("application/json")))
    return false;
  return true;
}
async function body(req) {
  let n = 0;
  const chunks = [];
  for await (const chunk of req) {
    n += chunk.length;
    if (n > 65536) throw new Error("BODY_TOO_LARGE");
    chunks.push(chunk);
  }
  const value = JSON.parse(Buffer.concat(chunks).toString() || "{}");
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("INVALID_BODY");
  return value;
}
var strings = (x) => typeof x === "string" ? x : "";
function handler(service, connection) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const json = (status, value) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8"
      });
      res.end(JSON.stringify(value));
    };
    if (!allowedRequest(req)) {
      json(403, {
        error: { code: "FORBIDDEN", message: "\u4EC5\u5141\u8BB8\u672C\u673A DSH \u9875\u9762\u64CD\u4F5C" }
      });
      return;
    }
    const rejection = connection.requestRejection(req);
    if (rejection !== void 0) {
      json(rejection, {
        error: {
          code: rejection === 401 ? "UNAUTHORIZED" : "FORBIDDEN",
          message: rejection === 401 ? "\u8BF7\u4F7F\u7528 DSH \u542F\u52A8\u94FE\u63A5\u767B\u5F55\u540E\u91CD\u8BD5" : "\u4EC5\u5141\u8BB8\u672C\u673A DSH \u9875\u9762\u64CD\u4F5C"
        }
      });
      return;
    }
    try {
      const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
      const path = url.pathname.replace(/^\/dsh-wechat-channel\/api/, "");
      let result;
      if (req.method === "GET") {
        if (path === "/status") result = service.status();
        else if (path === "/catalog") result = await service.catalog();
        else if (path === "/sessions")
          result = { items: await service.dsh.getTargets() };
        else if (path === "/interactions") result = service.listInteractions();
        else if (path === "/messages") {
          const n = Number(url.searchParams.get("before"));
          result = service.listMessages({
            before: Number.isFinite(n) && n > 0 ? n : void 0,
            state: url.searchParams.get("state") ?? void 0,
            direction: url.searchParams.get("direction") ?? void 0,
            sessionId: url.searchParams.get("sessionId") ?? void 0,
            problem: url.searchParams.get("problem") === "1"
          });
        } else if (path.startsWith("/attachments/")) {
          const a = service.store.attachment(
            decodeURIComponent(path.slice("/attachments/".length))
          );
          if (!a) throw new Error("NOT_FOUND");
          const bytes = await service.files.read(a);
          const image = [
            "image/png",
            "image/jpeg",
            "image/gif",
            "image/webp"
          ].includes(a.mime);
          res.writeHead(200, {
            "Content-Type": image ? a.mime : "application/octet-stream",
            "Content-Length": bytes.length,
            "Content-Disposition": `${image ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
            "Content-Security-Policy": "default-src 'none'; sandbox"
          });
          res.end(bytes);
          return;
        } else throw new Error("NOT_FOUND");
      } else if (req.method === "POST") {
        const data = await body(req);
        if (path === "/pairing/start") result = await service.pairingStart();
        else if (path === "/pairing/confirm")
          result = await service.pairingConfirm();
        else if (path === "/unbind" || path === "/pairing/unbind")
          result = await service.unbind();
        else if (path === "/connection/start") result = await service.start();
        else if (path === "/connection/stop") result = await service.stop();
        else if (path === "/selection/reset")
          result = await service.resetSelection(data.cancelWaiting !== false);
        else if (path === "/settings/autoStart")
          result = service.setAutoStart(data.autoStart === true);
        else if (path === "/connection/reconnect") {
          await service.stop();
          result = await service.start();
        } else if (path === "/binding")
          result = await service.bind(
            strings(data.sessionId),
            Number(data.expectedRevision ?? 0)
          );
        else if (/^\/deliveries\/[^/]+\/retry$/.test(path)) {
          service.store.retry(
            decodeURIComponent(path.split("/")[2]),
            data.allowDuplicate === true
          );
          result = { ok: true };
        } else if (/^\/messages\/[^/]+\/retry$/.test(path))
          result = await service.retryMessage(
            decodeURIComponent(path.split("/")[2])
          );
        else if (/^\/messages\/[^/]+\/cancel$/.test(path))
          result = await service.cancelMessage(
            decodeURIComponent(path.split("/")[2])
          );
        else if (/^\/sessions\/[^/]+\/stop$/.test(path))
          result = await service.stopSession(
            decodeURIComponent(path.split("/")[2])
          );
        else if (/^\/interactions\/[^/]+\/resolve$/.test(path)) {
          const decision = strings(data.decision);
          if (!["approve", "deny", "answer"].includes(decision))
            throw new Error("INVALID_DECISION");
          result = await service.resolveInteraction(
            decodeURIComponent(path.split("/")[2]),
            decision,
            strings(data.text)
          );
        } else throw new Error("NOT_FOUND");
      } else {
        json(405, {
          error: { code: "METHOD_NOT_ALLOWED", message: "\u4E0D\u652F\u6301\u8BE5\u64CD\u4F5C" }
        });
        return;
      }
      json(200, result);
    } catch (e) {
      const code = safeCode(e);
      json(code === "NOT_FOUND" ? 404 : 409, {
        error: { code, message: errorCopy[code] ?? `\u64CD\u4F5C\u672A\u5B8C\u6210\uFF08${code}\uFF09` }
      });
    }
  };
}
var errorCopy = {
  OWNER_UNVERIFIED: "\u8BF7\u5148\u626B\u7801\uFF0C\u5E76\u5728\u7535\u8111\u7AEF\u786E\u8BA4\u672C\u4EBA\u8EAB\u4EFD",
  SESSION_UNAVAILABLE: "\u8BF7\u5148\u9009\u62E9\u4E00\u4E2A\u53EF\u7528\u7684 DSH \u4F1A\u8BDD",
  REVISION_CONFLICT: "\u914D\u7F6E\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u5237\u65B0\u9875\u9762",
  INTERACTION_EXPIRED: "\u786E\u8BA4\u8BF7\u6C42\u5DF2\u5931\u6548",
  ANSWER_IN_DSH_REQUIRED: "\u6B64\u95EE\u9898\u5305\u542B\u591A\u4E2A\u5B57\u6BB5\uFF0C\u8BF7\u5728 DSH \u4E2D\u56DE\u7B54",
  ALREADY_SUBMITTED: "\u8BE5\u6D88\u606F\u5DF2\u4EA4\u7ED9 DSH\uFF0C\u8BF7\u67E5\u770B\u6267\u884C\u7ED3\u679C\uFF0C\u4E0D\u80FD\u91CD\u590D\u63D0\u4EA4",
  DUPLICATE_CONFIRMATION_REQUIRED: "\u53D1\u9001\u7ED3\u679C\u672A\u77E5\uFF0C\u8BF7\u786E\u8BA4\u5FAE\u4FE1\u662F\u5426\u6536\u5230\u540E\u518D\u91CD\u53D1",
  ATTACHMENT_CORRUPT: "\u9644\u4EF6\u5DF2\u635F\u574F\uFF0C\u65E0\u6CD5\u8BFB\u53D6"
};

// src/dsh/attachment-tool.ts
import { isAbsolute as isAbsolute4 } from "node:path";
function registerAttachmentTool(context, adapter, enqueue) {
  return context.tools.register({
    name: "wechat_send_attachment",
    description: "Send an existing local image or file to the owner of the current WeChat task. Use only when this task was received from WeChat. The path must be absolute and inside the current project. This queues delivery; it does not confirm receipt.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Absolute path of the existing image or file to send"
        }
      },
      required: ["path"],
      additionalProperties: false
    },
    output: {
      schema: {
        type: "object",
        properties: { queued: { type: "boolean" } },
        required: ["queued"],
        additionalProperties: false
      },
      render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }]
    },
    async execute(args, exec) {
      exec.signal.throwIfAborted();
      const path = args !== null && typeof args === "object" ? args.path : void 0;
      if (typeof path !== "string" || !isAbsolute4(path))
        throw new Error("WECHAT_ATTACHMENT_ABSOLUTE_PATH_REQUIRED");
      const messageId = exec.agent && adapter.currentSubmission(exec.agent);
      if (!exec.agent || !messageId)
        throw new Error("WECHAT_ATTACHMENT_REQUIRES_CURRENT_WECHAT_TASK");
      return enqueue(exec.agent.id, messageId, path, exec.callId);
    }
  });
}

// src/host/index.ts
var name = "dsh-wechat-channel";
var inject = [
  "agents",
  "sessions",
  "sessionQuery",
  "sessionController",
  "workspaceRegistry",
  "sessionTitle",
  "typertGateway",
  "attachments",
  "webServer",
  "connection",
  "tools"
];
function apply(ctx, config = {}) {
  const host = ctx;
  if (host.webServer.host !== "127.0.0.1")
    throw new Error("DSH_WECHAT_REQUIRES_LOOPBACK_HOST");
  const root = resolve2(
    config.dataDir ?? join4(
      process.env.DSH_HOME?.trim() || join4(homedir(), ".dsh"),
      "plugins",
      "wechat-channel"
    )
  );
  mkdirSync3(root, { recursive: true, mode: 448 });
  const lock = join4(root, "host.lock");
  try {
    const fd = openSync(lock, "wx", 384);
    writeFileSync2(fd, String(process.pid));
    closeSync(fd);
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    const pid = Number(readFileSync2(lock, "utf8"));
    let alive = true;
    try {
      process.kill(pid, 0);
    } catch (err) {
      if (err.code === "ESRCH") alive = false;
    }
    if (alive || !Number.isSafeInteger(pid) || pid <= 0)
      throw new Error("WECHAT_HOST_ALREADY_RUNNING");
    unlinkSync(lock);
    const fd = openSync(lock, "wx", 384);
    writeFileSync2(fd, String(process.pid));
    closeSync(fd);
  }
  let service;
  let adapter;
  try {
    adapter = new DshAdapter(host);
    service = new WechatService(root, adapter, void 0, {
      autoStart: config.autoStart ?? true
    });
  } catch (e) {
    unlinkSync(lock);
    throw e;
  }
  let unregister = () => {
  };
  let unregisterTool = () => {
  };
  ctx.effect(() => async () => {
    unregisterTool();
    unregister();
    await service.close();
    try {
      unlinkSync(lock);
    } catch {
    }
  });
  unregister = host.webServer.register({
    kind: "prefix",
    path: "/dsh-wechat-channel/api",
    handler: handler(service, host.connection)
  });
  unregisterTool = registerAttachmentTool(
    ctx,
    adapter,
    service.sendAttachment.bind(service)
  );
  if (service.autoStart() && service.account())
    void service.start().catch(() => {
    });
}
export {
  apply,
  inject,
  name
};

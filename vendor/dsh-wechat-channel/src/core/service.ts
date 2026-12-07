import { randomUUID, createHash } from "node:crypto";
import { isAbsolute, join, resolve } from "node:path";
import QRCode from "qrcode";
import { Store } from "./store.js";
import { Vault } from "./vault.js";
import { Files } from "./files.js";
import { WorkerRpc } from "../worker/rpc.js";
import type {
  Attachment,
  Binding,
  Catalog,
  Interaction,
  Message,
  MessageView,
  PickerState,
  Selection,
  SessionView,
  Status,
  WorkspaceView,
} from "./types.js";
import type {
  ILinkAccount,
  Updates,
  QrStatus,
  MessageItem,
  ILinkMessage,
} from "../ilink/index.js";
import type {
  DshCatalog,
  DshEvent,
  DshReconciliation,
  DshSubmission,
} from "../dsh/types.js";
export interface AgentPort {
  getTargets():
    | Promise<{ sessionId: string; cwd?: string; status?: string }[]>
    | { sessionId: string; cwd?: string; status?: string }[];
  getCatalog?(currentSessionId?: string): Promise<DshCatalog>;
  title?(sessionId: string): Promise<string | undefined>;
  workspaceForCwd?(
    cwd?: string,
  ): Promise<
    { id: string; title: string; path: string; available: boolean } | undefined
  >;
  createSession?(cwd: string): Promise<string>;
  renameSession?(sessionId: string, title: string): Promise<void>;
  history?(sessionId: string, turns: number): Promise<string>;
  submit(input: DshSubmission): Promise<DshReconciliation>;
  reconcile(sessionId: string, messageId: string): Promise<DshReconciliation>;
  watch(sessionId: string, messageId: string): Promise<unknown> | void;
  cancel(sessionId: string, messageId: string): Promise<unknown>;
  subscribe(listener: (event: DshEvent) => void): () => void;
  answerApproval(
    rpcId: string,
    outcome: "allowed-once" | "rejected",
  ): Promise<unknown>;
  answerQuestions(rpcId: string, answer: unknown): Promise<unknown>;
  dispose(): Promise<void>;
}
export interface Transport {
  call<T>(method: string, payload: unknown, timeout?: number): Promise<T>;
  stop(): Promise<void>;
}
export class WechatService {
  readonly store: Store;
  readonly vault: Vault;
  readonly files: Files;
  readonly rpc: Transport;
  private transition: Promise<unknown> = Promise.resolve();
  private deliverableQueue: Promise<unknown> = Promise.resolve();
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.transition.then(fn, fn);
    this.transition = next.catch(() => {});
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
  private running = false;
  private closed = false;
  private generation = 0;
  private pumpTimer?: NodeJS.Timeout;
  private pumping = false;
  private pollTask?: Promise<void>;
  private connection = "stopped";
  private qr?: {
    id: string;
    dataUrl: string;
    status: string;
    candidate?: ILinkAccount;
  };
  private loginGeneration = 0;
  private autoStartDefault: boolean;
  private readonly titleCache = new Map<string, string>();
  private catalogCache?: { value: Catalog; at: number };
  private readonly progress = new Map<
    string,
    {
      timer: NodeJS.Timeout;
      count: number;
      startedAt: number;
      sessionId: string;
      turn?: number;
      step: string;
    }
  >();
  private unsubscribe: () => void;
  private interactions = new Map<
    string,
    Interaction & {
      rpcId: string;
      messageId: string;
      payload: Record<string, unknown>;
    }
  >();
  constructor(
    readonly root: string,
    readonly dsh: AgentPort,
    transport?: Transport,
    config: { autoStart?: boolean } = {},
  ) {
    this.store = new Store(join(root, "bridge.sqlite"));
    this.vault = new Vault(join(root, "credentials"));
    this.files = new Files(join(root, "blobs"));
    this.rpc = transport ?? new WorkerRpc(() => this.store.epoch);
    this.autoStartDefault = config.autoStart ?? true;
    this.store.recoverSending();
    this.store.migrateBinding();
    const selection = this.store.selection();
    if (selection) this.store.releaseWaiting(selection.sessionId);
    this.unsubscribe = dsh.subscribe((e) => this.event(e));
    void this.hydrateSelection();
  }
  /** Runtime override lives in SQLite so the page does not edit cordis.yml. */
  autoStart(): boolean {
    return (
      this.store.get<boolean | null>("autoStart", null) ?? this.autoStartDefault
    );
  }
  setAutoStart(value: boolean) {
    this.store.set("autoStart", value);
    return this.status();
  }
  status(): Status {
    const a = this.account();
    const selection = this.store.selection();
    const picker = this.store.picker();
    return {
      connection: this.connection,
      lastPollAt: this.store.get<number | undefined>("lastPoll", undefined),
      ownerId: a?.ownerId,
      dataDir: this.root,
      autoStart: this.autoStart(),
      pairing: this.qr
        ? {
            qrDataUrl: this.qr.dataUrl,
            status: this.qr.status,
            ownerId: this.qr.candidate?.ownerId,
          }
        : undefined,
      binding: selection
        ? { sessionId: selection.sessionId, revision: selection.revision }
        : undefined,
      selection,
      picker: picker
        ? { stage: picker.stage, expiresAt: picker.expiresAt }
        : undefined,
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
        sessionHistory: true,
      },
    };
  }
  account(): ILinkAccount | undefined {
    const cipher = this.store.get<string | null>("account", null);
    return cipher ? this.vault.open<ILinkAccount>(cipher) : undefined;
  }
  /** Fill workspace/cwd for a migrated 0.1.x selection without blocking boot. */
  private async hydrateSelection(): Promise<void> {
    const selection = this.store.selection();
    if (!selection) return;
    try {
      const catalog = await this.catalogView();
      const groups = [
        ...catalog.workspaces,
        ...(catalog.other ? [catalog.other] : []),
      ];
      const group = groups.find((workspace) =>
        workspace.sessions.some(
          (session) => session.sessionId === selection.sessionId,
        ),
      );
      if (!group) return;
      const session = group.sessions.find(
        (item) => item.sessionId === selection.sessionId,
      );
      if (!session) return;
      this.titleCache.set(session.sessionId, session.title);
      if (
        selection.workspaceId === group.workspaceId &&
        selection.cwd === session.cwd
      )
        return;
      this.store.setSelection({
        workspaceId: group.workspaceId,
        sessionId: selection.sessionId,
        ...(session.cwd ? { cwd: session.cwd } : {}),
        source: selection.source === "wechat" ? "wechat" : "migrated",
      });
    } catch {
      /* Best effort: a failed hydrate must not block message handling. */
    }
  }
  private async pairingStartImpl() {
    await this.stopImpl();
    this.loginGeneration++;
    const gen = this.loginGeneration;
    await this.rpc.call("configure", {});
    const qr = await this.rpc.call<{
      qrcode: string;
      qrcode_img_content: string;
    }>("qr", {});
    this.qr = {
      id: qr.qrcode,
      dataUrl: await QRCode.toDataURL(qr.qrcode_img_content),
      status: "wait",
    };
    void this.loginLoop(gen);
    return this.status();
  }
  private async loginLoop(gen: number) {
    const until = Date.now() + 5 * 60000;
    while (
      !this.closed &&
      Date.now() < until &&
      gen === this.loginGeneration &&
      this.qr &&
      !["confirmed", "expired", "failed"].includes(this.qr.status)
    ) {
      try {
        const r = await this.rpc.call<QrStatus>("qrStatus", {
          qrcode: this.qr.id,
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
            baseUrl: r.baseurl ?? "https://ilinkai.weixin.qq.com",
          };
          // A verified owner can be trusted: persist and connect without a
          // second desktop click. Unverifiable logins keep the manual path.
          await this.pairingConfirmImpl();
          return;
        }
        if (
          [
            "need_verifycode",
            "verify_code_blocked",
            "scaned_but_redirect",
            "binded_redirect",
          ].includes(r.status)
        ) {
          this.qr.status = "failed";
          return;
        }
      } catch (e) {
        if (gen !== this.loginGeneration) return;
        if ((e as { kind?: string }).kind !== "network") {
          if (this.qr) this.qr.status = "failed";
          return;
        }
      }
      await pause(1500);
    }
    if (this.qr && gen === this.loginGeneration && Date.now() >= until)
      this.qr.status = "expired";
  }
  private async pairingConfirmImpl() {
    if (!this.qr?.candidate || this.qr.status !== "confirmed")
      throw new Error("OWNER_UNVERIFIED");
    const a = this.qr.candidate;
    this.store.resetAccount();
    this.store.set("account", this.vault.seal(a));
    this.qr = undefined;
    this.loginGeneration++;
    this.titleCache.clear();
    void this.start().catch(() => {
      /* Status owns the user-visible reconnect state. */
    });
    return this.status();
  }
  private async unbindImpl() {
    this.loginGeneration++;
    this.stopAllProgress();
    await this.stopImpl();
    this.qr = undefined;
    this.store.resetAccount();
    this.interactions.clear();
    this.titleCache.clear();
    this.catalogCache = undefined;
    return this.status();
  }
  async bind(sessionId: string, revision: number) {
    const targets = await this.dsh.getTargets();
    if (!targets.some((t) => t.sessionId === sessionId))
      throw new Error("SESSION_UNAVAILABLE");
    this.store.bind(sessionId, revision);
    return this.status();
  }
  private async startImpl() {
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
      // Register the complete recovery roster before opening the shared event stream.
      await Promise.all(
        this.store
          .incoming()
          .filter(
            (m) =>
              m.sessionId &&
              m.dshMessageId &&
              ["accepted", "running", "uncertain"].includes(m.state),
          )
          .map((m) => this.dsh.watch(m.sessionId!, m.dshMessageId!)),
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
    }, 1000);
    void this.pump();
    return this.status();
  }
  private async stopImpl() {
    this.running = false;
    this.generation++;
    this.connection = "stopped";
    this.stopAllProgress();
    this.store.clearPicker();
    if (this.pumpTimer) clearInterval(this.pumpTimer);
    await this.rpc.stop();
    await this.pollTask?.catch(() => {});
    while (this.pumping) await pause(20);
    return this.status();
  }
  private async pollLoop(gen: number) {
    let failures = 0;
    while (this.running && gen === this.generation) {
      try {
        const cursor = this.store.get("cursor", ""),
          epoch = this.store.epoch;
        const data = await this.rpc.call<Updates>("poll", { cursor });
        if (!this.running || gen !== this.generation) return;
        const owner = this.account()?.ownerId;
        const bot = this.account()?.botId;
        const valid = data.msgs.filter(
          (m) =>
            m.from_user_id === owner &&
            (!m.to_user_id || m.to_user_id === bot) &&
            !m.group_id &&
            m.message_type === 1 &&
            m.message_state === 2,
        );
        const entries = valid.map((m) => ({
          providerId:
            m.message_id ??
            `unidentified:${createHash("sha256").update(JSON.stringify(m)).digest("hex")}`,
          text: (m.item_list ?? [])
            .filter((x) => x.type === 1)
            .map((x) => x.text_item?.text ?? "")
            .join("\n"),
          payload: this.vault.seal(m),
        }));
        const newestContext = valid
          .filter((m) => m.context_token)
          .at(-1)?.context_token;
        this.store.ingestBatch(
          cursor,
          data.get_updates_buf,
          epoch,
          entries,
          newestContext
            ? this.vault.seal({ value: newestContext, epoch })
            : undefined,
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
        if ((error as { remoteCode?: number }).remoteCode === -14) {
          this.connection = "auth_required";
          this.running = false;
          return;
        }
        await this.delay(Math.min(60000, 1000 * 2 ** Math.min(failures, 6)));
        if (!this.running || gen !== this.generation) return;
      }
    }
  }
  private async pump() {
    if (this.pumping || !this.running) return;
    this.pumping = true;
    try {
      await this.receive();
      await this.deliver();
    } catch {
      /* persisted entity states own user-visible failures */
    } finally {
      this.pumping = false;
    }
  }
  private async receive() {
    const blocked = new Set<string>();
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
        this.store.db
          .prepare(
            "UPDATE messages SET session_id=?, state='received' WHERE id=?",
          )
          .run(selection.sessionId, m.id);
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
          const raw = this.vault.open<ILinkMessage>(m.payload as string);
          const attachments: Attachment[] = [];
          for (const item of raw.item_list ?? []) {
            if (item.type === 1) continue;
            if (item.type !== 2 && item.type !== 4)
              throw new Error("UNSUPPORTED_MESSAGE");
            const kind = item.type === 2 ? "image" : "file";
            const bytes = await this.rpc.call<Uint8Array>("download", {
              item,
              maxBytes: kind === "image" ? 20 * 1024 ** 2 : 100 * 1024 ** 2,
            });
            if (!this.running) {
              if (this.store.message(m.id)?.state === "preparing")
                this.store.update(m.id, "received");
              return;
            }
            if (
              this.store.message(m.id)?.state !== "preparing" ||
              m.epoch !== this.store.epoch
            )
              break;
            const b = Buffer.from(bytes);
            const mime =
              kind === "image" ? imageMime(b) : "application/octet-stream";
            attachments.push(
              await this.files.save(
                b,
                kind === "file"
                  ? (item.file_item?.file_name ?? "文件")
                  : "图片",
                mime,
                kind,
              ),
            );
          }
          if (
            this.store.message(m.id)?.state !== "preparing" ||
            m.epoch !== this.store.epoch
          )
            continue;
          if (!m.text.trim() && !attachments.length)
            throw new Error("EMPTY_MESSAGE");
          this.store.attachments(m.id, attachments);
          this.store.update(m.id, "ready");
        }
        const fresh = this.store.message(m.id)!;
        if (fresh.state !== "ready" || fresh.epoch !== this.store.epoch)
          continue;
        this.store.update(m.id, "uncertain", "SUBMISSION_UNCERTAIN");
        const observation = await this.dsh.submit({
          sessionId: fresh.sessionId!,
          messageId: fresh.dshMessageId!,
          text: fresh.text,
          attachments: fresh.attachments.map((a) => ({
            kind: a.kind,
            path: a.path,
            name: a.name,
            mediaType: a.mime,
          })),
        });
        await this.applyObservation(fresh, observation);
      } catch (e) {
        const current = this.store.message(m.id)!;
        if (!this.running && current.state === "preparing")
          this.store.update(m.id, "received");
        else if (!["uncertain", "cancelled"].includes(current.state))
          this.store.update(m.id, "failed", safeCode(e));
        blocked.add(key);
      }
    }
  }
  private async applyObservation(m: Message, o: DshReconciliation) {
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
      unknown: "uncertain",
    } as const;
    let applied = false;
    this.store.transaction(() => {
      const priorSeq = this.store.get(`dsh-seq:${m.id}`, -1);
      if (typeof o.seq === "number" && o.seq < priorSeq) return;
      if (
        this.store.get(`terminal:${m.id}`, false) &&
        !["completed", "failed", "cancelled"].includes(o.state)
      )
        return;
      if (typeof o.seq === "number") this.store.set(`dsh-seq:${m.id}`, o.seq);
      if (typeof o.turn === "number")
        this.store.set(`dsh-turn:${m.id}`, o.turn);
      this.store.update(
        m.id,
        state[o.state],
        o.state === "unknown" || o.state === "absent"
          ? "SUBMISSION_UNCERTAIN"
          : o.state === "failed"
            ? (o.reason ?? "DSH_EXECUTION_FAILED")
            : null,
      );
      if (terminal) {
        this.store.set(`terminal:${m.id}`, true);
        const text =
          o.text ||
          (
            {
              completed: "任务已完成。",
              failed: "任务执行失败，请在 DSH 查看详情。",
              cancelled: "任务已停止。",
            } as Record<string, string>
          )[o.state];
        this.enqueueText(text, m, `result:${m.epoch}:${m.id}`, { label });
      }
      applied = true;
    });
    if (!applied) return;
    if (o.state === "running") this.ensureProgress(m, o.turn);
    else if (terminal || state[o.state] === "uncertain")
      this.stopProgress(m.id);
  }
  private enqueueText(
    text: string,
    m: Message,
    source: string,
    options: { label?: string; control?: boolean } = {},
  ) {
    const chars = Array.from(text);
    for (let i = 0; i < chars.length; i += 2000) {
      const chunk = chars.slice(i, i + 2000).join("");
      this.store.enqueue({
        text: i === 0 && options.label ? `${options.label}${chunk}` : chunk,
        sessionId: m.sessionId ?? undefined,
        submissionId: m.id,
        source: `${source}:${i / 2000}`,
        ...(options.control ? { payload: { control: true } } : {}),
      });
    }
  }
  private event(e: DshEvent) {
    if (this.closed) return;
    const ordered =
      e.type === "deliverables/presented" ||
      (e.type === "submission" &&
        ["completed", "failed", "cancelled"].includes(e.state));
    if (!ordered) {
      this.processEvent(e);
      return;
    }
    const operation = this.deliverableQueue.then(() => this.processEvent(e));
    this.deliverableQueue = operation.catch((error) => {
      const key =
        e.type === "deliverables/presented"
          ? `${e.sessionId}:${e.callId}`
          : `${e.sessionId}:${e.messageId}`;
      this.store.set(`deliverable-error:${key}`, safeCode(error));
    });
  }
  private async processEvent(e: DshEvent): Promise<void> {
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
      const id = randomUUID().slice(0, 8);
      const desc = interactionDescription(e.kind, e.payload);
      const item = {
        id,
        kind: e.kind,
        description: desc,
        expiresAt: Date.now() + 5 * 60000,
        state: "pending",
        sessionId: e.sessionId,
        rpcId: e.rpcId,
        messageId: e.messageId,
        payload: e.payload,
      };
      this.interactions.set(id, item);
      this.store.db
        .prepare("INSERT INTO interactions(id,payload,state) VALUES(?,?,?)")
        .run(id, JSON.stringify(item), "pending");
      const label = await this.labelFor(e.sessionId);
      this.store.enqueue({
        text: `${label}${desc}\n${e.kind === "approval" ? `回复 /approve ${id} 同意，/deny ${id} 拒绝` : `回复 /answer ${id} 你的回答`}\n5 分钟内有效。`,
        submissionId: m.id,
        sessionId: e.sessionId,
        source: `interaction:${this.store.epoch}:${e.rpcId}:${id}`,
        payload: { control: true, interactionId: id },
      });
    } else if (e.type === "interaction-resolved") {
      for (const [id, item] of this.interactions)
        if (item.rpcId === e.rpcId) {
          item.state = "resolved";
          this.store.cancelInteractionDelivery(id);
          this.store.db
            .prepare("UPDATE interactions SET state='resolved' WHERE id=?")
            .run(id);
        }
    }
  }
  private async enqueuePresentedFiles(
    event: Extract<DshEvent, { type: "deliverables/presented" }>,
  ): Promise<void> {
    const submission = this.store.submission(event.sessionId, event.messageId);
    if (!submission || !this.running) return;
    for (const [index, file] of event.files.entries()) {
      if (!this.running) return;
      const source = `presented:${submission.epoch}:${event.callId}:${index}`;
      if (this.store.messageBySource(source)) continue;
      const path = isAbsolute(file.path)
        ? file.path
        : resolve(event.cwd, file.path);
      const attachment = await this.files.snapshot(path, [event.cwd]);
      this.store.enqueue({
        text: "",
        attachments: [attachment],
        sessionId: event.sessionId,
        submissionId: submission.id,
        source,
      });
    }
    void this.pump();
  }
  private expirePicker() {
    const picker = this.store.picker();
    if (picker && picker.expiresAt <= Date.now()) this.store.clearPicker();
  }
  /** Host-side catalog with a deterministic fallback for old tests/adapters. */
  async catalog(): Promise<Catalog> {
    return this.catalogView();
  }
  private async catalogView(): Promise<Catalog> {
    if (this.catalogCache && Date.now() - this.catalogCache.at < 3000)
      return this.catalogCache.value;
    const selection = this.store.selection();
    let workspaces: WorkspaceView[] = [];
    let other: WorkspaceView | null = null;
    let source: DshCatalog | undefined;
    if (this.dsh.getCatalog) {
      try {
        source = await this.dsh.getCatalog(selection?.sessionId);
      } catch {
        source = undefined;
      }
    }
    if (source) {
      workspaces = source.workspaces;
      other = source.other;
    } else {
      const targets = await this.dsh.getTargets();
      const sessions = targets.map((target) => ({
        sessionId: target.sessionId,
        title:
          target.cwd?.split(/[\\/]/).filter(Boolean).at(-1) ?? "未命名会话",
        ...(target.cwd ? { cwd: target.cwd } : {}),
        updatedAt: 0,
        running: target.status === "running",
        blank: false,
        current: target.sessionId === selection?.sessionId,
      }));
      if (sessions.length)
        workspaces = [
          {
            workspaceId: null,
            title: "默认",
            available: true,
            sessions,
            total: sessions.length,
          },
        ];
    }
    const mark = (session: {
      sessionId: string;
      current: boolean;
    }): { current: boolean } => ({
      current: session.sessionId === selection?.sessionId,
    });
    workspaces = workspaces.map((workspace) => ({
      ...workspace,
      sessions: workspace.sessions.map((session) => ({
        ...session,
        ...mark(session),
      })),
    }));
    if (other)
      other = {
        ...other,
        sessions: other.sessions.map((session) => ({
          ...session,
          ...mark(session),
        })),
      };
    const value: Catalog = {
      workspaces,
      other,
      selection: selection ?? null,
      waiting: this.store.waitingCount(),
      updatedAt: Date.now(),
    };
    this.catalogCache = { value, at: Date.now() };
    return value;
  }
  private workspaceMenuText(catalog: Catalog): string {
    const items = [
      ...catalog.workspaces,
      ...(catalog.other ? [catalog.other] : []),
    ];
    if (!items.length)
      return "【微信通道】还没有可用工作区。请先在电脑端 DSH 打开或创建一个工作区。";
    const current = catalog.selection;
    const lines = items.map((workspace, index) => {
      const parts = [
        `${index + 1}. ${short(workspace.title, 32)}`,
        `${workspace.total} 个会话`,
      ];
      if (current && workspace.workspaceId === current.workspaceId)
        parts.push("当前");
      if (workspace.workspaceId === null) parts.push("未归入工作区");
      else if (workspace.total === 0) parts.push("可新建");
      if (!workspace.available && workspace.workspaceId !== null)
        parts.push("目录不存在");
      return parts.join(" · ");
    });
    return `【微信通道】请选择工作区（回复序号）：\n${lines.join("\n")}\n回复 /cancel 取消。选好后，等待中的消息会按顺序发送。`;
  }
  private sessionMenuText(workspace: WorkspaceView, page: number): string {
    const pageSize = 10;
    const start = page * pageSize;
    const sessions = workspace.sessions.slice(start, start + pageSize);
    const lines = sessions.map((session, index) => {
      const parts = [
        `${start + index + 1}. ${short(session.title, 30)}`,
        relativeTime(session.updatedAt),
        session.running ? "执行中" : "空闲",
      ];
      if (session.current) parts.push("当前");
      return parts.join(" · ");
    });
    if (workspace.workspaceId !== null) lines.push("0. 新建会话");
    if (!sessions.length)
      lines.push(
        workspace.workspaceId === null
          ? "（没有可继续的会话）"
          : "（还没有会话，回复 0 新建）",
      );
    const remaining = workspace.total - (start + sessions.length);
    const more =
      remaining > 0 ? `\n还有 ${remaining} 个更早会话，回复 /more。` : "";
    return `【${short(workspace.title, 32)}】请选择会话：\n${lines.join("\n")}${more}\n回复序号；/back 返回工作区；/cancel 取消。`;
  }
  private async handlePickerReply(m: Message): Promise<boolean> {
    const picker = this.store.picker();
    if (!picker || picker.expiresAt <= Date.now()) {
      if (picker) this.store.clearPicker();
      return false;
    }
    const text = m.text.trim();
    if (!/^\d+$/.test(text)) {
      // A task typed while a switch menu is open goes to the current session;
      // close the stale menu so the next reply is not misread as a selection.
      if (!text.startsWith("/") && this.store.selection())
        this.store.clearPicker();
      return false;
    }
    await this.selectByNumber(m, picker, Number(text));
    return true;
  }
  private async selectByNumber(
    m: Message,
    picker: PickerState,
    index: number,
  ): Promise<void> {
    const catalog = await this.catalogView();
    if (picker.stage === "workspace") {
      const items = [
        ...catalog.workspaces,
        ...(catalog.other ? [catalog.other] : []),
      ];
      const workspace = items[index - 1];
      if (!workspace) {
        this.store.update(m.id, "completed");
        this.enqueueText(
          "没有这个序号，请重新选择。",
          m,
          `picker:invalid:${m.id}`,
        );
        return;
      }
      this.store.setPicker({
        stage: "session",
        ...(workspace.workspaceId !== null
          ? { workspaceId: workspace.workspaceId }
          : {}),
        page: 0,
        expiresAt: Date.now() + 10 * 60000,
      });
      this.store.update(m.id, "completed");
      this.enqueueText(
        this.sessionMenuText(workspace, 0),
        m,
        `picker:session:${m.id}`,
      );
      return;
    }
    const group =
      picker.workspaceId === undefined
        ? catalog.other
        : (catalog.workspaces.find(
            (workspace) => workspace.workspaceId === picker.workspaceId,
          ) ?? null);
    if (!group) {
      this.store.update(m.id, "completed");
      this.enqueueText(
        "工作区已不可用，请 /switch 重新选择。",
        m,
        `picker:gone:${m.id}`,
      );
      return;
    }
    if (index === 0) {
      if (group.workspaceId === null) {
        this.store.update(m.id, "completed");
        this.enqueueText(
          "「其他会话」不支持新建，请先选择具体工作区。",
          m,
          `picker:other-new:${m.id}`,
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
        "没有这个序号，请重新选择。",
        m,
        `picker:invalid:${m.id}`,
      );
      return;
    }
    this.store.update(m.id, "completed");
    await this.selectSession(m, group, session);
  }
  private async selectSession(
    m: Message,
    workspace: WorkspaceView,
    session: SessionView,
  ): Promise<void> {
    this.store.setSelection({
      workspaceId: workspace.workspaceId,
      sessionId: session.sessionId,
      ...(session.cwd ? { cwd: session.cwd } : {}),
      source: "wechat",
    });
    this.store.clearPicker();
    this.store.releaseWaiting(session.sessionId);
    this.catalogCache = undefined;
    this.titleCache.set(session.sessionId, session.title);
    this.enqueueText(
      `【微信通道】已切换到「${short(session.title, 30)}」。直接发消息即可，/switch 换会话，/status 看状态。`,
      m,
      `picker:selected:${m.id}`,
    );
    void this.pump();
  }
  private async createForPicker(
    m: Message,
    workspace: WorkspaceView,
  ): Promise<void> {
    const path = workspace.path;
    if (!path) {
      this.store.update(m.id, "completed");
      this.enqueueText(
        "这个分组没有确定的目录，不能新建会话。",
        m,
        `picker:new-no-dir:${m.id}`,
      );
      return;
    }
    if (!workspace.available) {
      this.store.update(m.id, "completed");
      this.enqueueText(
        "工作区目录不存在，无法新建会话。请先在电脑端恢复目录。",
        m,
        `picker:new-missing:${m.id}`,
      );
      return;
    }
    if (!this.dsh.createSession) {
      this.store.update(m.id, "failed", "DSH_CREATE_UNAVAILABLE");
      this.enqueueText(
        "当前 DSH 不支持从微信新建会话，请先在电脑端创建。",
        m,
        `picker:new-unsupported:${m.id}`,
      );
      return;
    }
    try {
      const sessionId = await this.dsh.createSession(path);
      this.store.setSelection({
        workspaceId: workspace.workspaceId,
        sessionId,
        cwd: path,
        source: "wechat",
      });
      this.store.clearPicker();
      this.store.releaseWaiting(sessionId);
      this.catalogCache = undefined;
      this.store.update(m.id, "completed");
      this.enqueueText(
        `【微信通道】已在「${short(workspace.title, 30)}」新建会话，正在发送…`,
        m,
        `picker:new:${m.id}`,
      );
      void this.pump();
    } catch (error) {
      this.store.update(m.id, "failed", safeCode(error));
      this.enqueueText(
        "新建会话失败，请稍后重试或在电脑端新建。",
        m,
        `picker:new-failed:${m.id}`,
      );
    }
  }
  private async ensurePicker(m: Message): Promise<void> {
    const picker = this.store.picker();
    if (picker && picker.expiresAt > Date.now()) return;
    const catalog = await this.catalogView();
    if (!catalog.workspaces.length && !catalog.other) {
      const last = this.store.get<number>("pickerPromptAt", 0);
      if (Date.now() - last < 60_000) return;
      this.store.set("pickerPromptAt", Date.now());
      this.enqueueText(
        "【微信通道】还没有可用工作区。请先在电脑端 DSH 打开或创建一个工作区。",
        m,
        `picker:empty:${m.id}`,
        { control: true },
      );
      return;
    }
    const only =
      catalog.workspaces.length === 1 && !catalog.other
        ? catalog.workspaces[0]
        : undefined;
    if (only) {
      this.store.setPicker({
        stage: "session",
        ...(only.workspaceId !== null ? { workspaceId: only.workspaceId } : {}),
        page: 0,
        expiresAt: Date.now() + 10 * 60000,
      });
      this.enqueueText(
        this.sessionMenuText(only, 0),
        m,
        `picker:session:${m.id}`,
        { control: true },
      );
    } else {
      this.store.setPicker({
        stage: "workspace",
        page: 0,
        expiresAt: Date.now() + 10 * 60000,
      });
      this.enqueueText(
        this.workspaceMenuText(catalog),
        m,
        `picker:workspace:${m.id}`,
        { control: true },
      );
    }
  }
  private async openPicker(m: Message): Promise<void> {
    this.store.clearPicker();
    const catalog = await this.catalogView();
    if (!catalog.workspaces.length && !catalog.other) {
      this.enqueueText(
        this.workspaceMenuText(catalog),
        m,
        `picker:none:${m.id}`,
      );
      return;
    }
    const only =
      catalog.workspaces.length === 1 && !catalog.other
        ? catalog.workspaces[0]
        : undefined;
    if (only) {
      this.store.setPicker({
        stage: "session",
        ...(only.workspaceId !== null ? { workspaceId: only.workspaceId } : {}),
        page: 0,
        expiresAt: Date.now() + 10 * 60000,
      });
      this.enqueueText(
        this.sessionMenuText(only, 0),
        m,
        `picker:session:${m.id}`,
      );
    } else {
      this.store.setPicker({
        stage: "workspace",
        page: 0,
        expiresAt: Date.now() + 10 * 60000,
      });
      this.enqueueText(
        this.workspaceMenuText(catalog),
        m,
        `picker:workspace:${m.id}`,
      );
    }
  }
  private async morePicker(m: Message): Promise<void> {
    const picker = this.store.picker();
    if (!picker || picker.stage !== "session") {
      this.enqueueText(
        "当前没有可翻页的会话列表。",
        m,
        `picker:more-none:${m.id}`,
      );
      return;
    }
    const catalog = await this.catalogView();
    const group =
      picker.workspaceId === undefined
        ? catalog.other
        : (catalog.workspaces.find(
            (workspace) => workspace.workspaceId === picker.workspaceId,
          ) ?? null);
    if (!group) {
      this.enqueueText(
        "工作区已不可用，请 /switch 重新选择。",
        m,
        `picker:more-gone:${m.id}`,
      );
      return;
    }
    const next = picker.page + 1;
    if (next * 10 >= group.total) {
      this.enqueueText("没有更多会话了。", m, `picker:more-end:${m.id}`);
      return;
    }
    this.store.setPicker({
      ...picker,
      page: next,
      expiresAt: Date.now() + 10 * 60000,
    });
    this.enqueueText(
      this.sessionMenuText(group, next),
      m,
      `picker:more:${m.id}`,
    );
  }
  private async backPicker(m: Message): Promise<void> {
    const catalog = await this.catalogView();
    this.store.setPicker({
      stage: "workspace",
      page: 0,
      expiresAt: Date.now() + 10 * 60000,
    });
    this.enqueueText(this.workspaceMenuText(catalog), m, `picker:back:${m.id}`);
  }
  private async labelFor(sessionId?: string | null): Promise<string> {
    if (!sessionId) return "";
    const selection = this.store.selection();
    if (selection?.sessionId === sessionId) return "";
    const title = await this.sessionTitle(sessionId);
    return title ? `【${short(title, 24)}】\n` : "";
  }
  private async sessionTitle(sessionId: string): Promise<string | undefined> {
    const cached = this.titleCache.get(sessionId);
    if (cached) return cached;
    try {
      const title = await this.dsh.title?.(sessionId);
      if (title) {
        this.titleCache.set(sessionId, title);
        return title;
      }
    } catch {
      /* Title is presentation; never block message routing. */
    }
    return undefined;
  }
  private ensureProgress(m: Message, turn?: number): void {
    if (!m.sessionId || this.closed) return;
    const existing = this.progress.get(m.id);
    if (existing) {
      if (turn !== undefined) existing.turn = turn;
      return;
    }
    const entry = {
      count: 0,
      startedAt: Date.now(),
      sessionId: m.sessionId,
      ...(turn !== undefined ? { turn } : {}),
      step: "",
      timer: undefined as unknown as NodeJS.Timeout,
    };
    entry.timer = setInterval(
      () => {
        void this.tickProgress(m.id);
      },
      3 * 60 * 1000,
    );
    entry.timer.unref?.();
    this.progress.set(m.id, entry);
  }
  private async tickProgress(id: string): Promise<void> {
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
      Math.round((Date.now() - entry.startedAt) / 60000),
    );
    const label = await this.labelFor(entry.sessionId);
    const step = entry.step ? `\n当前：${entry.step}` : "";
    this.enqueueText(
      `仍在处理，已进行 ${minutes} 分钟…${step}`,
      message,
      `progress:${message.epoch}:${id}:${entry.count}`,
      { label, control: true },
    );
    if (entry.count >= 5) this.stopProgress(id);
  }
  private setProgressStep(sessionId: string, turn: number, step: string) {
    for (const entry of this.progress.values())
      if (
        entry.sessionId === sessionId &&
        (entry.turn === undefined || entry.turn === turn)
      )
        entry.step = step;
  }
  private stopProgress(id: string) {
    const entry = this.progress.get(id);
    if (!entry) return;
    clearInterval(entry.timer);
    this.progress.delete(id);
  }
  private stopAllProgress() {
    for (const id of [...this.progress.keys()]) this.stopProgress(id);
  }
  async resetSelection(cancelWaiting = true) {
    this.store.clearPicker();
    if (cancelWaiting) this.store.cancelWaiting();
    this.store.clearSelection();
    this.catalogCache = undefined;
    return this.status();
  }
  listInteractions() {
    return {
      items: [...this.interactions.values()].map(
        ({ rpcId, payload, messageId, ...safe }) => ({
          ...safe,
          ...(safe.sessionId && this.titleCache.get(safe.sessionId)
            ? { sessionTitle: this.titleCache.get(safe.sessionId) }
            : {}),
        }),
      ),
    };
  }
  async resolveInteraction(id: string, decision: string, text?: string) {
    const i = this.interactions.get(id);
    if (!i || i.state !== "pending" || i.expiresAt <= Date.now())
      throw new Error("INTERACTION_EXPIRED");
    i.state = "resolving";
    try {
      if (i.kind === "approval") {
        const ok = await this.dsh.answerApproval(
          i.rpcId,
          decision === "approve" ? "allowed-once" : "rejected",
        );
        if (ok === false) throw new Error("INTERACTION_EXPIRED");
      } else {
        if (!text?.trim()) throw new Error("ANSWER_REQUIRED");
        const questions = (i.payload.questions ?? []) as { id: string }[];
        if (questions.length !== 1) throw new Error("ANSWER_IN_DSH_REQUIRED");
        const ok = await this.dsh.answerQuestions(i.rpcId, {
          answers: [{ id: questions[0].id, selected: [], custom: text }],
        });
        if (ok === false) throw new Error("INTERACTION_EXPIRED");
      }
      // A Gateway ACK only confirms receipt. Its cancellation broadcast closes the request.
      if (i.state !== "resolved") i.state = "submitted";
      this.store.cancelInteractionDelivery(id);
      this.store.db
        .prepare("UPDATE interactions SET state=? WHERE id=?")
        .run(i.state, id);
    } catch (e) {
      i.state =
        safeCode(e) === "INTERACTION_EXPIRED"
          ? "expired"
          : safeCode(e) === "DSH_INTERACTION_RESPONSE_FAILED"
            ? "uncertain"
            : "pending";
      throw e;
    }
    return { ok: true };
  }
  private expireInteractions() {
    for (const [id, i] of this.interactions)
      if (i.state === "pending" && Date.now() >= i.expiresAt) {
        i.state = "expired";
        this.store.cancelInteractionDelivery(id);
        this.store.db
          .prepare("UPDATE interactions SET state='expired' WHERE id=?")
          .run(id);
        if (i.kind === "approval")
          void this.dsh.answerApproval(i.rpcId, "rejected").catch(() => {});
      }
  }
  private async command(m: Message) {
    try {
      const [command, id, ...rest] = m.text.trim().split(/\s+/);
      let text: string | undefined;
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
        text = `已取消选择${count ? `，并取消 ${count} 条等待中的消息` : ""}。`;
      } else if (command === "/history") {
        const selection = this.store.selection();
        if (!selection) {
          text = "先用 /switch 选择会话。";
        } else {
          const requested = id && /^\d+$/.test(id) ? Number(id) : 5;
          const turns = Math.max(1, Math.min(requested, 20));
          const history = await this.dsh.history?.(selection.sessionId, turns);
          if (history === undefined) {
            text = "当前 DSH 不支持读取会话历史。";
          } else if (!history) {
            text = "当前会话还没有已完成的文本对话。";
          } else {
            const title =
              (await this.sessionTitle(selection.sessionId)) ?? "当前会话";
            text = `【${short(title, 30)}】最近 ${turns} 轮：\n\n${history}`;
          }
        }
      } else if (command === "/rename") {
        const selection = this.store.selection();
        const title = [id, ...rest].filter(Boolean).join(" ").trim();
        if (!selection) {
          text = "先用 /switch 选择会话。";
        } else if (!title) {
          text = "用法：/rename 新标题";
        } else if (!this.dsh.renameSession) {
          text = "当前 DSH 不支持重命名会话。";
        } else {
          await this.dsh.renameSession(selection.sessionId, title);
          this.titleCache.set(selection.sessionId, title);
          this.catalogCache = undefined;
          text = `【微信通道】已重命名为「${short(title, 30)}」。`;
        }
      } else if (command === "/status") {
        const selection = this.store.selection();
        const parts = [`【微信通道】连接：${connectionLabel(this.connection)}`];
        if (selection) {
          const catalog = await this.catalogView();
          const group = [
            ...catalog.workspaces,
            ...(catalog.other ? [catalog.other] : []),
          ].find((workspace) =>
            workspace.sessions.some(
              (session) => session.sessionId === selection.sessionId,
            ),
          );
          const session = group?.sessions.find(
            (item) => item.sessionId === selection.sessionId,
          );
          parts.push(`工作区：${group?.title ?? "其他会话"}`);
          parts.push(`会话：${session?.title ?? selection.sessionId}`);
        } else {
          parts.push("会话：未选择（发消息会先让你选工作区）");
        }
        parts.push(`等待选择：${this.store.waitingCount()}`);
        parts.push(`运行中：${this.store.runningCount()}`);
        parts.push(`自动连接：${this.autoStart() ? "开" : "关"}`);
        text = parts.join("\n");
      } else if (command === "/stop") {
        const selection = this.store.selection();
        if (!selection) {
          text = "当前没有选中的会话。";
        } else {
          await this.stopSession(selection.sessionId);
          text = "已请求停止当前会话的微信任务。桌面发起的任务不受影响。";
        }
      } else if (command === "/approve" || command === "/deny") {
        if (!id) {
          text = `用法：${command} <id>`;
        } else {
          await this.resolveInteraction(
            id,
            command === "/approve" ? "approve" : "deny",
          );
          text = "答复已提交，最终状态以 DSH 为准。";
        }
      } else if (command === "/answer") {
        if (!id) {
          text = "用法：/answer <id> 你的回答";
        } else {
          await this.resolveInteraction(id, "answer", rest.join(" "));
          text = "回答已提交。";
        }
      } else if (command === "/help") {
        text = helpText();
      } else {
        text = `未知命令。\n${helpText()}`;
      }
      this.store.update(m.id, "completed");
      if (text) this.enqueueText(text, m, `command:${m.id}`);
    } catch (e) {
      this.store.update(m.id, "failed", safeCode(e));
      this.enqueueText(
        "指令未完成，请在电脑端查看当前状态。",
        m,
        `command:${m.id}`,
      );
    }
  }
  async stopSession(sessionId: string) {
    for (const m of this.store.incoming())
      if (m.sessionId === sessionId) {
        if (["accepted", "running", "uncertain"].includes(m.state))
          await this.dsh.cancel(sessionId, m.dshMessageId!);
        else if (!m.text.startsWith("/")) this.store.update(m.id, "cancelled");
      }
    return { ok: true };
  }
  private async deliver() {
    const account = this.account();
    if (!account) return;
    const contextCipher = this.store.get<string | null>("context", null);
    const context = contextCipher
      ? this.vault.open<{ value: string; epoch: number }>(contextCipher)
      : undefined;
    const blocked = new Set<string>();
    const out = this.store
      .outgoing()
      .sort(
        (a, b) =>
          Number(Boolean((b.payload as any)?.control)) -
          Number(Boolean((a.payload as any)?.control)),
      );
    for (const m of out) {
      if (!this.running) return;
      // A delivery failure blocks only sibling parts, not later independent turns.
      const key = m.submissionId ?? m.id;
      const control = Boolean((m.payload as any)?.control);
      if (!control && blocked.has(key)) continue;
      if (
        !["queued", "retry_wait"].includes(m.state) ||
        m.nextAttempt > Date.now()
      ) {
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
        const items: MessageItem[] = [];
        if (m.text) items.push({ type: 1, text_item: { text: m.text } });
        for (const a of m.attachments) {
          const bytes = await this.files.read(a);
          items.push(
            await this.rpc.call<MessageItem>("upload", {
              bytes,
              toUserId: account.ownerId,
              kind: a.kind,
              fileName: a.name,
            }),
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
          items,
        });
        this.store.update(m.id, "sent");
      } catch (e) {
        const err = e as Error & { kind?: string; remoteCode?: number };
        const current = this.store.message(m.id)!;
        this.store.set(`delivery-diagnostic:${m.id}`, {
          phase: sendStarted ? "send" : "prepare",
          kind: err.kind ?? "unknown",
          code: err.remoteCode ?? null,
          reason: deliveryReason(err),
          at: Date.now(),
        });
        if (
          sendStarted &&
          current.state === "sending" &&
          (!err.kind || err.kind === "uncertain")
        )
          this.store.update(m.id, "uncertain", "DELIVERY_UNCERTAIN");
        else if (err.remoteCode === -2 || err.remoteCode === -14)
          this.store.update(
            m.id,
            "waiting_context",
            "DELIVERY_WAITING_CONTEXT",
          );
        else if (current.attempts >= 8 || err.kind === "protocol")
          this.store.update(m.id, "failed", safeCode(err));
        else
          this.store.defer(
            m.id,
            "retry_wait",
            safeCode(err),
            Math.min(60000, 1000 * 2 ** current.attempts),
          );
        blocked.add(key);
      }
    }
  }
  listMessages(options: Parameters<Store["list"]>[0]) {
    const result = this.store.list(options);
    return {
      items: result.items.map((m) => this.view(m)),
      nextCursor: result.nextCursor,
    };
  }
  private view(m: Message): MessageView {
    return {
      id: m.id,
      direction: m.direction,
      text: m.text,
      state: m.state,
      createdAt: m.createdAt,
      sessionId: m.sessionId ?? undefined,
      ...(m.sessionId && this.titleCache.get(m.sessionId)
        ? { sessionTitle: this.titleCache.get(m.sessionId) }
        : {}),
      ...(m.source ? { source: m.source } : {}),
      submissionId: m.submissionId ?? undefined,
      deliveryId: m.direction === "out" ? m.id : undefined,
      error: m.error ?? undefined,
      attachments: m.attachments.map((a) => ({
        id: a.id,
        name: a.name,
        mime: a.mime,
        size: a.size,
        url: `/dsh-wechat-channel/api/attachments/${a.id}`,
      })),
    };
  }
  async sendAttachment(
    sessionId: string,
    messageId: string,
    path: string,
    callId: string,
  ) {
    const m = this.store.submission(sessionId, messageId);
    if (!m) throw new Error("NO_WECHAT_SUBMISSION");
    const target = (await this.dsh.getTargets()).find(
      (t) => t.sessionId === sessionId,
    );
    if (!target?.cwd) throw new Error("WORKSPACE_UNAVAILABLE");
    const a = await this.files.snapshot(path, [target.cwd]);
    this.store.enqueue({
      text: "",
      attachments: [a],
      sessionId,
      submissionId: m.id,
      source: `attachment:${m.epoch}:${callId}:${a.sha256}`,
    });
    return { queued: true };
  }
  private async delay(ms: number) {
    const until = Date.now() + ms;
    while (this.running && Date.now() < until)
      await pause(Math.min(100, until - Date.now()));
  }
  async retryMessage(id: string) {
    const m = this.store.message(id);
    if (
      !m ||
      m.direction !== "in" ||
      m.epoch !== this.store.epoch ||
      m.state !== "failed"
    )
      throw new Error("INVALID_STATE");
    if (m.sessionId && m.dshMessageId) {
      const obs = await this.dsh.reconcile(m.sessionId, m.dshMessageId);
      if (obs.state !== "absent") throw new Error("ALREADY_SUBMITTED");
    }
    this.store.update(id, "received");
    return { ok: true };
  }
  async cancelMessage(id: string) {
    const m = this.store.message(id);
    if (!m || m.direction !== "in" || m.epoch !== this.store.epoch)
      throw new Error("NOT_FOUND");
    if (
      m.sessionId &&
      m.dshMessageId &&
      ["accepted", "running", "uncertain"].includes(m.state)
    )
      await this.dsh.cancel(m.sessionId, m.dshMessageId);
    this.store.update(id, "cancelled");
    return { ok: true };
  }
  async close() {
    await this.stop();
    this.closed = true;
    this.loginGeneration++;
    this.unsubscribe();
    await this.deliverableQueue.catch(() => {});
    await this.dsh.dispose();
    this.store.close();
  }
}
const short = (value: string, max: number): string => {
  const text = value.trim();
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
};
const relativeTime = (at: number): string => {
  if (!at) return "—";
  const diff = Math.max(0, Date.now() - at);
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 172_800_000) return "昨天";
  if (diff < 7 * 86_400_000) return `${Math.floor(diff / 86_400_000)} 天前`;
  return new Date(at).toLocaleDateString("zh-CN");
};
const connectionLabel = (value: string): string =>
  (
    ({
      connected: "已连接",
      connecting: "连接中",
      reconnecting: "正在重新连接",
      stopped: "已停止",
      auth_required: "需要重新扫码",
      disconnected: "已断开",
    }) as Record<string, string>
  )[value] ?? value;
const helpText = (): string =>
  [
    "【微信通道】可用命令：",
    "/switch 选择工作区/会话",
    "/more 会话列表下一页",
    "/back 返回工作区菜单",
    "/cancel 取消选择并清空等待消息",
    "/history [n] 最近 n 轮对话（默认 5，最多 20）",
    "/rename 新标题 重命名当前会话",
    "/status 连接与当前状态",
    "/stop 停止当前会话的微信任务",
    "/approve <id> / /deny <id> 处理确认",
    "/answer <id> 回答 回答单字段问题",
    "/help 命令速查",
    "其他文字直接交给当前会话。",
  ].join("\n");
export function safeCode(e: unknown) {
  const message = e instanceof Error ? e.message : "";
  return /^[A-Z_]{3,80}$/.test(message) ? message : "OPERATION_FAILED";
}
function imageMime(b: Buffer) {
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (b[0] === 255 && b[1] === 216) return "image/jpeg";
  if (b.subarray(0, 3).toString() === "GIF") return "image/gif";
  if (b.subarray(8, 12).toString() === "WEBP") return "image/webp";
  throw new Error("UNSUPPORTED_IMAGE");
}
function interactionDescription(kind: string, p: Record<string, unknown>) {
  if (kind === "approval")
    return `DSH 请求确认：${String(p.toolName ?? "工具操作")}\n${String(p.reason ?? "请在电脑端核对操作详情")}`;
  const qs = p.questions as
    { question?: string; header?: string }[] | undefined;
  return (
    qs?.map((q) => q.question ?? q.header ?? "请回答").join("\n") ??
    "DSH 需要补充信息，请在电脑端查看详情。"
  );
}
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function deliveryReason(error: Error): string {
  const value = error.message;
  if (
    /^iLink HTTP \d{3}$/.test(value) ||
    /^iLink rejected request \(-?\d+\)$/.test(value) ||
    /^WORKER_[A-Z_]+$/.test(value)
  )
    return value;
  if (
    [
      "Send acceptance not confirmed",
      "Invalid iLink response",
      "iLink request interrupted or network unavailable",
    ].includes(value)
  )
    return value;
  return "OPERATION_FAILED";
}

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/core/store.js";
import {
  WechatService,
  type AgentPort,
  type Transport,
} from "../src/core/service.js";
import type {
  DshCatalog,
  DshEvent,
  DshReconciliation,
  DshSubmission,
} from "../src/dsh/types.js";

const catalog: DshCatalog = {
  workspaces: [
    {
      workspaceId: "w1",
      title: "dsh-wechat-channel",
      path: "/demo/project",
      available: true,
      total: 2,
      sessions: [
        {
          sessionId: "s1",
          title: "登录排查",
          cwd: "/demo/project",
          updatedAt: Date.now() - 60_000,
          running: false,
          blank: false,
          current: false,
        },
        {
          sessionId: "s2",
          title: "消息队列",
          cwd: "/demo/project",
          updatedAt: Date.now() - 3_600_000,
          running: false,
          blank: false,
          current: false,
        },
      ],
    },
    {
      workspaceId: "w2",
      title: "empty-project",
      path: "/demo/empty",
      available: false,
      total: 0,
      sessions: [],
    },
  ],
  other: null,
  updatedAt: Date.now(),
};

class SelectionAgent implements AgentPort {
  inputs: DshSubmission[] = [];
  states = new Map<string, DshReconciliation>();
  listener: (e: DshEvent) => void = () => {};
  renamed?: [string, string];
  created?: string;
  getTargets() {
    return [{ sessionId: "s1", cwd: "/demo/project" }];
  }
  getCatalog(): Promise<DshCatalog> {
    return Promise.resolve({
      ...catalog,
      updatedAt: Date.now(),
    });
  }
  title(sessionId: string): Promise<string | undefined> {
    return Promise.resolve(sessionId === "s1" ? "登录排查" : "消息队列");
  }
  history(): Promise<string> {
    return Promise.resolve("你：hi\n助手：hello");
  }
  renameSession(sessionId: string, title: string): Promise<void> {
    this.renamed = [sessionId, title];
    return Promise.resolve();
  }
  createSession(cwd: string): Promise<string> {
    this.created = cwd;
    return Promise.resolve("new-session");
  }
  subscribe(f: (e: DshEvent) => void) {
    this.listener = f;
    return () => {};
  }
  async submit(i: DshSubmission) {
    this.inputs.push(i);
    const r = {
      sessionId: i.sessionId,
      messageId: i.messageId,
      state: "queued" as const,
    };
    this.states.set(i.messageId, r);
    return r;
  }
  async reconcile(s: string, m: string) {
    return (
      this.states.get(m) ?? {
        sessionId: s,
        messageId: m,
        state: "absent" as const,
      }
    );
  }
  async watch() {}
  async cancel() {}
  async answerApproval() {}
  async answerQuestions() {}
  async dispose() {}
}

class Worker implements Transport {
  sent: { items: { text_item?: { text: string } }[] }[] = [];
  async call<T>(method: string, p: unknown): Promise<T> {
    if (method === "send")
      this.sent.push(p as { items: { text_item?: { text: string } }[] });
    return true as T;
  }
  async stop() {}
}

async function setup(seed = false) {
  const dir = await mkdtemp(join(tmpdir(), "wechat-selection-"));
  const a = new SelectionAgent();
  const w = new Worker();
  const s = new WechatService(dir, a, w);
  s.store.set(
    "account",
    s.vault.seal({
      token: "secret",
      ownerId: "owner",
      botId: "bot",
      baseUrl: "https://ilinkai.weixin.qq.com",
    }),
  );
  s.store.set("context", s.vault.seal({ value: "ctx", epoch: 1 }));
  if (seed) s.store.bind("s1", 0);
  const driver = s as unknown as {
    running: boolean;
    receive(): Promise<void>;
    deliver(): Promise<void>;
  };
  driver.running = true;
  return {
    s,
    a,
    w,
    driver,
    async close() {
      driver.running = false;
      await s.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

function ingest(
  f: Awaited<ReturnType<typeof setup>>,
  id: string,
  text: string,
) {
  const cursor = f.s.store.get("cursor", "");
  return f.s.store.ingestBatch(cursor, id, f.s.store.epoch, [
    {
      providerId: id,
      text,
      payload: f.s.vault.seal({ message_id: id, item_list: [] }),
    },
  ])[0];
}

const sent = (w: Worker): string =>
  w.sent
    .map((item) =>
      item.items.map((part) => part.text_item?.text ?? "").join(""),
    )
    .join("\n");

test("first message is held until a workspace and session are chosen", async () => {
  const f = await setup();
  try {
    const first = ingest(f, "m1", "帮我看看登录");
    assert.equal(f.s.store.message(first)?.state, "waiting_selection");
    await f.driver.receive();
    await f.driver.deliver();
    assert.match(sent(f.w), /请选择工作区/);
    assert.match(sent(f.w), /dsh-wechat-channel/);
    assert.match(sent(f.w), /empty-project/);
    assert.equal(f.a.inputs.length, 0);

    ingest(f, "m2", "1");
    await f.driver.receive();
    await f.driver.deliver();
    assert.match(sent(f.w), /请选择会话/);
    assert.match(sent(f.w), /0\. 新建会话/);

    ingest(f, "m3", "1");
    await f.driver.receive();
    await f.driver.deliver();
    assert.equal(f.s.store.selection()?.sessionId, "s1");
    await f.driver.receive();
    assert.equal(f.a.inputs.length, 1);
    assert.equal(
      f.a.inputs[0]?.messageId,
      f.s.store.message(first)?.dshMessageId,
    );
    assert.match(sent(f.w), /已切换到「登录排查」/);
  } finally {
    await f.close();
  }
});

test("/switch reopens the menu without disturbing the current selection", async () => {
  const f = await setup(true);
  try {
    ingest(f, "m1", "/switch");
    await f.driver.receive();
    await f.driver.deliver();
    assert.match(sent(f.w), /请选择工作区/);
    assert.equal(f.s.store.selection()?.sessionId, "s1");
    assert.equal(f.s.store.picker()?.stage, "workspace");
  } finally {
    await f.close();
  }
});

test("/history and /rename use the current session", async () => {
  const f = await setup(true);
  try {
    ingest(f, "m1", "/history 3");
    await f.driver.receive();
    await f.driver.deliver();
    assert.match(sent(f.w), /最近 3 轮/);
    assert.match(sent(f.w), /你：hi/);

    ingest(f, "m2", "/rename 登录问题排查");
    await f.driver.receive();
    await f.driver.deliver();
    assert.deepEqual(f.a.renamed, ["s1", "登录问题排查"]);
    assert.match(sent(f.w), /已重命名为「登录问题排查」/);

    ingest(f, "m3", "/status");
    await f.driver.receive();
    await f.driver.deliver();
    assert.match(sent(f.w), /工作区：dsh-wechat-channel/);
    assert.match(sent(f.w), /会话：登录排查/);
  } finally {
    await f.close();
  }
});

test("reset cancels waiting messages and clears the picker", async () => {
  const f = await setup();
  try {
    ingest(f, "m1", "一条等待中的消息");
    await f.driver.receive();
    await f.driver.deliver();
    assert.equal(f.s.store.waitingCount(), 1);
    assert.equal(f.s.store.picker()?.stage, "workspace");
    await f.s.resetSelection(true);
    assert.equal(f.s.store.waitingCount(), 0);
    assert.equal(f.s.store.selection(), undefined);
    assert.equal(f.s.store.picker(), undefined);
  } finally {
    await f.close();
  }
});

test("a migrated 0.1.x binding becomes a current selection", async () => {
  const dir = await mkdtemp(join(tmpdir(), "wechat-migrate-"));
  const a = new SelectionAgent();
  const w = new Worker();
  const store = new Store(join(dir, "bridge.sqlite"));
  store.set("binding", { sessionId: "legacy", revision: 4 });
  store.close();
  const second = new WechatService(dir, a, w);
  try {
    const selection = second.store.selection();
    assert.equal(selection?.sessionId, "legacy");
    assert.equal(selection?.revision, 4);
    assert.equal(selection?.source, "migrated");
  } finally {
    await second.close();
    await rm(dir, { recursive: true, force: true });
  }
});

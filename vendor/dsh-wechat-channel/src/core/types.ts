export type MessageState =
  | "received"
  | "waiting_selection"
  | "preparing"
  | "ready"
  | "accepted"
  | "running"
  | "completed"
  | "failed"
  | "uncertain"
  | "cancelled"
  | "queued"
  | "sending"
  | "sent"
  | "retry_wait"
  | "waiting_context";
export interface Attachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  path: string;
  sha256: string;
  kind: "image" | "file";
}
export interface Message {
  id: string;
  epoch: number;
  direction: "in" | "out";
  providerId: string | null;
  sessionId: string | null;
  text: string;
  state: MessageState;
  error: string | null;
  createdAt: number;
  attachments: Attachment[];
  source: string | null;
  submissionId: string | null;
  dshMessageId: string | null;
  payload: unknown;
  attempts: number;
  nextAttempt: number;
  clientId: string;
}
/** Legacy single-session binding kept for one release so 0.1.x data can migrate. */
export interface Binding {
  sessionId: string;
  revision: number;
}
/** The one active workspace/session pair chosen from WeChat. */
export interface Selection {
  workspaceId: string | null;
  sessionId: string;
  cwd?: string;
  revision: number;
  updatedAt: number;
  source: "wechat" | "migrated" | "reset";
}
/** The open WeChat text-menu; persisted so a Host restart can resume it. */
export interface PickerState {
  stage: "workspace" | "session";
  workspaceId?: string;
  page: number;
  expiresAt: number;
}
export interface SessionView {
  sessionId: string;
  title: string;
  cwd?: string;
  updatedAt: number;
  running: boolean;
  blank: boolean;
  current: boolean;
}
export interface WorkspaceView {
  workspaceId: string | null;
  title: string;
  path?: string;
  available: boolean;
  sessions: SessionView[];
  total: number;
}
export interface Catalog {
  workspaces: WorkspaceView[];
  /** Sessions that are not attached to any registered workspace. */
  other: WorkspaceView | null;
  selection: Selection | null;
  waiting: number;
  updatedAt: number;
}
export interface Interaction {
  id: string;
  kind: "approval" | "question";
  description: string;
  expiresAt: number;
  state: string;
  sessionId?: string;
  sessionTitle?: string;
}
export interface Status {
  lastPollAt?: number;
  connection: string;
  ownerId?: string;
  dataDir?: string;
  autoStart?: boolean;
  pairing?: { qrDataUrl?: string; status: string; ownerId?: string };
  /** Legacy projection of {@link Selection} for older clients/tests. */
  binding?: Binding;
  selection?: Selection;
  picker?: Pick<PickerState, "stage" | "expiresAt">;
  waiting?: number;
  running?: number;
  counts: Record<string, number>;
  capabilities?: unknown;
}
export interface MessageView {
  id: string;
  direction: "in" | "out";
  text: string;
  state: string;
  createdAt: number;
  sessionId?: string;
  sessionTitle?: string;
  source?: string;
  submissionId?: string;
  deliveryId?: string;
  error?: string;
  attachments: {
    id: string;
    name: string;
    mime: string;
    size: number;
    url: string;
  }[];
}

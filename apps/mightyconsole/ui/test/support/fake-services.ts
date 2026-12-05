// An in-memory mightyconsole-server behind the generated API: app.info, app.events and the echo
// tool, enough to drive the shell in jsdom. Every call is recorded. `drop()` makes the server
// unreachable (the events subscription fails with Unavailable, app.info fails) until `restore()`;
// the handles of the lost connection are gone, as on the real server.
import { RpcError, type StreamCall, type Subscription } from "@byterygon/ambidex";
import type * as api from "@/gen/api";
import { procedures } from "@/gen/api";
import type { MightyClient, Services } from "@/app/client";
import { MemoryStorage, type AppStorage } from "@/profiles/storage";
import { type ProfileRecord, ulid } from "@/profiles/record";
import { browserKey, serverKey } from "@/profiles/server";
import { inThreadArrowDecoder } from "@byterygon/ambidex/arrow-decoder";
import { ProgressBus } from "@/app/progress";

/** Every permission the generated table names, held everywhere: what the built-in admin role grants. */
export function everyPermission(): api.PermissionGrant[] {
  // `profiles.manage` is in the server's catalogue but no procedure declares it (the profile checks name it themselves).
  const perms = new Set<string>(["profiles.manage"]);
  const walk = (node: unknown) => {
    if (typeof node !== "object" || node === null) return;
    const rec = node as Record<string, unknown>;
    if (typeof rec["perm"] === "string") perms.add(rec["perm"]);
    for (const value of Object.values(rec)) walk(value);
  };
  walk(procedures);
  return [...perms].sort().map((perm) => ({ perm, everywhere: true, scope: [] }));
}

/** A few entries of every kind the audit screen draws: a refusal, a failure, a destroy, a sensitive read, a sign-in. */
export function fakeAudit(): FakeServer["audit"] {
  const now = Date.now();
  const row = (seq: number, minutesAgo: number, over: Partial<api.AuditRow>): api.AuditRow => ({
    seq,
    timeMs: now - minutesAgo * 60_000,
    user: "human:account:01ADMIN",
    session: "ls_current",
    userKind: "human",
    action: "nats.js.streams.list",
    perm: "nats.read",
    target: "profile/PNATS",
    risk: "Read",
    sensitive: false,
    outcome: "allowed",
    errorCode: null,
    phase: "done",
    durationMs: 12,
    correlationId: `c-${seq}`,
    ...over,
  });
  const rows = [
    row(7, 1, { user: "human:oidc:bao", action: "docker.containers.remove", perm: "docker.destroy", target: "profile/PDOCKER", risk: "Destructive", outcome: "refused", durationMs: null }),
    row(6, 3, { action: "admin.users.list", perm: "admin.users.read", target: null, sensitive: true }),
    row(5, 9, { user: "human:oidc:bao", action: "nats.kv.get", perm: "nats.read", outcome: "failed", errorCode: "Unavailable", durationMs: 5000 }),
    row(4, 20, { action: "nats.js.streams.delete", perm: "nats.destroy", risk: "Destructive", durationMs: 140 }),
    row(3, 45, { user: "human:oidc:lan", action: "auth.login", perm: "app.self", target: null, risk: "Write" }),
    row(2, 90, { action: "nats.js.streams.list" }),
    row(1, 120, { user: "system", userKind: "system", action: "server.start", perm: "app.self", target: null, risk: "Write", durationMs: null }),
  ];
  const records = new Map<number, api.AuditRecordView>(
    rows.map((r) => [
      r.seq,
      {
        row: r,
        tenant: "default",
        principals: [{ kind: r.userKind, id: r.user, session: r.session }],
        reason: r.outcome === "refused" ? "missing: docker.destroy" : null,
        approvalId: null,
        inputDigest: `sha256:${String(r.seq).padStart(8, "0")}${"ab".repeat(28)}`,
        statementDigest: null,
        delivery: null,
        parentCorrelationId: null,
        detail: r.target ? [{ key: "target", value: r.target }] : [],
        prevHash: `${String(r.seq - 1).padStart(8, "0")}${"cd".repeat(28)}`,
        hash: `${String(r.seq).padStart(8, "0")}${"ef".repeat(28)}`,
      },
    ]),
  );
  return {
    rows,
    records,
    status: { segments: 2, bytes: 3_400_000, maxBytes: 536_870_912, oldestTimeMs: now - 5 * 86_400_000, records: rows.length, refusing: null, checkpointMs: now - 3600_000, checkpointSeq: 5 },
    verify: { ok: true, records: rows.length, segments: 2, headSeq: 7, unfinished: [], checkpoint: "intact", broken: null, checkedMs: now },
    verifyDelay: null,
  };
}

export interface FakeServer {
  calls: { procedure: string; input: unknown }[];
  /** Live handles by connId. */
  handles: Map<string, { greeting: string }>;
  down: boolean;
  /** The session ended (DOC-25 §3.2.4): every call and the events subscription answer `Unauthenticated`. */
  signedOut: boolean;
  /** What `app.me` answers; change it to test roles, limits and who is signed in. */
  me: api.Me;
  /** The people, roles and group mappings `admin.*` answers (TSK-140 batch 3); groups and workspaces (TSK-168). */
  admin: { users: api.UserSummary[]; roles: api.RoleInfo[]; mappings: api.MappingRow[]; pinned: api.MappingRow[]; etag: number; deleted: string[]; localGroups: api.LocalGroup[]; idpGroups: api.IdpGroup[]; workspaces: api.WorkspaceView[] };
  /** The audit log `audit.*` answers (TSK-140 batch 3c): newest first, as the server returns it. */
  audit: { rows: api.AuditRow[]; records: Map<number, api.AuditRecordView>; status: api.AuditStatusOutput; verify: api.AuditVerifyOutput; verifyDelay: Promise<void> | null };
  /** The person's own sessions (`app.sessions.list`). */
  sessions: api.SessionRow[];
  /** How many ticks a ticks stream sends before it waits to be cancelled. */
  ticks: number;
  /** The next echo.connect waits for this promise (to test the connecting state). */
  connectGate: Promise<void> | null;
  /** The next echo.connect is refused with PermissionDenied and these details (DOC-25 §3.3.4). */
  connectDenied: { perm: string; target?: { kind: string; id: string }; reason: string } | null;
  /** The next app.preferences.set is refused (the account's language cannot be written). */
  preferencesFail: boolean;
  /** What echo.messages.tail streams (§5.1 IPC chunks) and its summary (TSK-80). */
  messageChunks: Uint8Array[];
  produced: api.EchoProduceInput[];
  /** The profile each Docker handle connected with (TSK-81). */
  dockerProfiles: Map<string, FakeDockerProfile>;
  /** Saved SSH hosts (TSK-144), with their secrets by field. */
  sshHosts: Map<string, { view: api.SshHostView; secrets: Record<string, string> }>;
  /** Routes and proxies (TSK-117): the views the server answers. */
  routes: api.RouteView[];
  proxies: api.ProxyView[];
  /** The links of the network map (TSK-145): the views the server answers. */
  links: api.LinkView[];
  /** What the next `routes.test` answers; every hop and the target pass when `null`. */
  routeTest: api.RouteTestOutput | null;
  /** The Docker host's containers (TSK-81 batch 2b). */
  dockerContainers: api.ContainerRow[];
  /** Each container's log lines, by name. */
  dockerLogs: Map<string, { ts: string; stream: "stdout" | "stderr"; text: string }[]>;
  /** Containers whose logs stay open for pushed lines (as `follow` on a running one). */
  dockerFollow: Set<string>;
  /** Pushes `jsonl` lines to the open `docker.events` and followed logs streams (stats: `pushStats`). */
  dockerPush: { events: ((lines: object[]) => void)[]; logs: Map<string, ((lines: object[]) => void)[]> };
  /** Containers the next action refuses, with Docker's reason. */
  dockerRefuse: Map<string, string>;
  /** The samples `docker.containers.stats` sends first; more pushed through `dockerPush.stats`. */
  dockerStats: object[];
  /** The open exec: what was typed (decoded), its resizes; `exit(code)` ends it. */
  dockerExec: { input: string; resizes: { cols: number; rows: number }[]; output(text: string): void; exit(code: number): void } | null;
  /** The host's images, volumes and networks (TSK-81 batch 3); removes follow Docker's refusals. */
  dockerImages: api.ImageRow[];
  dockerVolumes: api.VolumeRow[];
  dockerNetworks: api.NetworkRow[];
  /** Why `/system/df` failed, to list the volumes without sizes. */
  dockerDfError: string | null;
}

/** The fake host's images: shop-api in use (two tags), an unused one, a digest-only one, a dangling one. */
export function fakeImages(): api.ImageRow[] {
  const image = (id: string, patch: Partial<api.ImageRow>): api.ImageRow => ({ id: `sha256:${id.padEnd(64, "0")}`, repoTags: [], repoDigests: [], created: 1795161000, size: 1000, dangling: false, labels: {}, usedBy: [], ...patch });
  return [
    image("a1", { repoTags: ["ghcr.io/acme/shop-api:2.4.1", "ghcr.io/acme/shop-api:latest"], size: 182_000_000, usedBy: [{ name: "shop-api-1", state: "running" }, { name: "migrate-7f3a", state: "created" }] }),
    image("b2", { repoTags: ["alpine:3.21"], size: 7_800_000, usedBy: [{ name: "nightly-backup", state: "exited" }] }),
    image("c3", { repoTags: ["registry.lan:5000/tools/jq:1.7"], size: 3_100_000 }),
    image("d4", { repoDigests: ["busybox@sha256:a7db"], size: 4_400_000 }),
    image("e5", { dangling: true, size: 412_000_000 }),
  ];
}

export function fakeVolumes(): api.VolumeRow[] {
  const volume = (name: string, patch: Partial<api.VolumeRow>): api.VolumeRow => ({ name, driver: "local", scope: "local", mountpoint: `/var/lib/docker/volumes/${name}/_data`, labels: {}, usedBy: [], ...patch });
  return [
    volume("shop_pgdata", { size: 1_900_000_000, project: "shop", labels: { "com.docker.compose.project": "shop" }, usedBy: [{ name: "shop-db-1", state: "running" }] }),
    volume("backup-cache", { size: 20_000_000, usedBy: [{ name: "nightly-backup", state: "exited" }] }),
    volume("old-cache", { size: 740_000_000 }),
  ];
}

export function fakeNetworks(): api.NetworkRow[] {
  const network = (name: string, patch: Partial<api.NetworkRow>): api.NetworkRow => ({ id: `${name}-id`, name, driver: "bridge", scope: "local", internal: false, attachable: false, ipv6: false, subnets: [], labels: {}, builtIn: false, usedBy: [], ...patch });
  return [
    network("bridge", { builtIn: true, subnets: [{ subnet: "172.17.0.0/16", gateway: "172.17.0.1" }] }),
    network("host", { builtIn: true, driver: "host" }),
    network("none", { builtIn: true, driver: "null" }),
    network("shop_default", { subnets: [{ subnet: "172.18.0.0/16", gateway: "172.18.0.1" }], project: "shop", usedBy: [{ name: "shop-api-1", state: "running" }] }),
    network("batch", { subnets: [{ subnet: "172.20.0.0/16" }], usedBy: [{ name: "nightly-backup", state: "exited" }] }),
  ];
}

/** A container row as the fake host lists it. */
export function fakeContainer(name: string, patch: Partial<api.ContainerRow> = {}): api.ContainerRow {
  return {
    id: `${name.replace(/[^a-z0-9]/g, "")}${"0".repeat(64)}`.slice(0, 64),
    name,
    image: "busybox:1.37",
    imageId: "sha256:b",
    command: "sh",
    created: 1795161601,
    state: "running",
    status: "Up 3 hours",
    ports: [],
    labels: {},
    ...patch,
  };
}

const fakeEntry = (name: string, kind: api.FileKind, size: number, mode: number, linkTarget?: string): api.FileEntry => ({ name, kind, size, mode, mtimeMs: Date.parse("2026-11-18T07:12:00Z"), ...(linkTarget ? { linkTarget } : {}) });

/** A container's files as the fake host lists them (the same for every container). */
export const FAKE_FILES: { dirs: Record<string, api.FileEntry[]>; files: Record<string, { kind: api.FileKind; size: number; text?: string; linkTarget?: string }> } = {
  dirs: {
    "/": [fakeEntry("app", "dir", 0, 0o755), fakeEntry("etc", "dir", 0, 0o755), fakeEntry("big", "dir", 0, 0o755)],
    "/app": [fakeEntry("media", "dir", 0, 0o755), fakeEntry("config.json", "file", 17, 0o644)],
    "/app/media": [fakeEntry("invoices", "dir", 0, 0o755), fakeEntry("logo.png", "file", 1800, 0o644), fakeEntry("robots.txt", "file", 68, 0o644), fakeEntry("exports", "symlink", 13, 0o777, "../exports"), fakeEntry("huge.log", "file", 5_000_000, 0o640)],
    "/app/media/invoices": [],
    "/app/exports": [fakeEntry("orders.csv", "file", 120, 0o644)],
    "/etc": [fakeEntry("hostname", "file", 9, 0o644)],
    "/big": [fakeEntry("f0", "file", 1, 0o644)],
  },
  files: {
    "/app/config.json": { kind: "file", size: 17, text: '{ "debug": true }' },
    "/app/media/robots.txt": { kind: "file", size: 68, text: "User-agent: *\nDisallow: /api/\n" },
    "/app/media/logo.png": { kind: "file", size: 1800 },
    "/app/media/huge.log": { kind: "file", size: 5_000_000 },
    "/etc/hostname": { kind: "file", size: 9, text: "shop-web\n" },
  },
};

/** The fake host's containers: the project shop, a stopped one, a TTY one. */
export function fakeContainers(): api.ContainerRow[] {
  const shop = (service: string, patch: Partial<api.ContainerRow> = {}) =>
    fakeContainer(`shop-${service}-1`, {
      project: "shop",
      service,
      labels: { "com.docker.compose.project": "shop", "com.docker.compose.service": service, "com.docker.compose.project.working_dir": "/srv/shop" },
      ...patch,
    });
  return [
    shop("web", { status: "Up 3 hours (healthy)", health: "healthy", ports: [{ privatePort: 8080, protocol: "tcp", ip: "127.0.0.1", publicPort: 18080 }] }),
    shop("worker", { state: "restarting", status: "Restarting (1) 12 seconds ago" }),
    fakeContainer("stopped", { state: "exited", status: "Exited (3) 2 hours ago", exitCode: 3 }),
    fakeContainer("tty"),
  ];
}

/** `docker inspect` of a fake container, with the Overview read from it. */
export function fakeInspect(row: api.ContainerRow): api.ContainerInspectOutput {
  const overview: api.ContainerOverview = {
    id: row.id,
    name: row.name,
    image: row.image,
    imageId: row.imageId,
    created: "2026-11-20T07:00:00Z",
    state: row.state,
    running: row.state === "running",
    paused: row.state === "paused",
    restarting: row.state === "restarting",
    ...(row.state === "running" ? { startedAt: "2026-11-20T07:00:01Z" } : { startedAt: "2026-11-20T07:00:01Z", finishedAt: "2026-11-20T07:00:02Z", exitCode: row.exitCode ?? 0 }),
    oomKilled: false,
    restartCount: 0,
    restartPolicy: "unless-stopped",
    command: ["sh", "-c", "echo hi; sleep 1000"],
    entrypoint: [],
    workingDir: "/app",
    user: "app",
    tty: row.name === "tty",
    env: [
      { name: "LOG_LEVEL", value: "info" },
      { name: "STRIPE_API_KEY", value: "sk_test_hidden" },
    ],
    labels: row.labels,
    mounts: [{ kind: "volume", name: "shop_media", source: "/var/lib/docker/volumes/shop_media/_data", destination: "/app/media", readWrite: true }],
    networks: [{ name: "shop_default", ipAddress: "172.20.0.4", gateway: "172.20.0.1", aliases: [] }],
    ports: [{ port: "8080/tcp", published: ["127.0.0.1:18080"] }],
    ...(row.health ? { health: { status: row.health, failingStreak: 0, test: ["CMD-SHELL", "wget -qO- localhost:8080"], intervalSec: 10, log: [{ start: "2026-11-20T08:00:00Z", end: "2026-11-20T08:00:00.1Z", exitCode: 0, output: "ok" }] } } : {}),
    ...(row.project ? { project: row.project } : {}),
    ...(row.service ? { service: row.service } : {}),
  };
  return { overview, inspect: { Id: row.id, Name: `/${row.name}`, Config: { Env: overview.env.map((e) => `${e.name}=${e.value}`) } } };
}

/**
 * A `jsonl` stream call: `first` as one chunk, then (when `pushers` is given) more lines pushed by
 * the test until it is cancelled, else the summary.
 */
function jsonlCall<T>(first: readonly object[], summary: T, pushers?: ((lines: object[]) => void)[]): StreamCall<T, Uint8Array> {
  const encoder = new TextEncoder();
  const encode = (lines: readonly object[]) => encoder.encode(lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
  const queue: Uint8Array[] = first.length > 0 ? [encode(first)] : [];
  let wake: (() => void) | null = null;
  let cancelled = false;
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const result = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  result.catch(() => {});
  const push = (lines: object[]) => {
    queue.push(encode(lines));
    wake?.();
  };
  pushers?.push(push);
  return {
    result,
    cancel() {
      cancelled = true;
      if (pushers) pushers.splice(pushers.indexOf(push), 1);
      reject(new RpcError("Cancelled", "cancelled", { local: true }));
      wake?.();
    },
    async *chunks() {
      for (;;) {
        if (cancelled) return;
        const next = queue.shift();
        if (next) {
          yield next;
          continue;
        }
        if (!pushers) break;
        await new Promise<void>((r) => (wake = r));
        wake = null;
      }
      resolve(summary);
    },
  } as unknown as StreamCall<T, Uint8Array>;
}

/** The key the fake Docker host presents (TSK-81). */
export const FAKE_HOST_KEY: api.HostKeyFingerprint = { algorithm: "ssh-ed25519", fingerprintSha256: "SHA256:q7Lw3Gm0bX9yT2vR8cKpN5sUe1JhAa4FzQ6dWiYoV0E" };

/** What the fake connects Docker with: the stored profile's fields, as the server builds them. */
export interface FakeDockerProfile {
  name: string;
  host: string;
  port: number;
  username: string;
  auth: api.DockerAuth;
  hostKey: api.HostKeyFingerprint | null;
  socketPath: string | null;
}

/** A Docker profile as the server builds it: the login of its SSH host (TSK-144), else its own fields (older tests). */
function fakeDocker(r: ProfileRecord, hosts?: FakeServer["sshHosts"]): FakeDockerProfile {
  const host = hosts?.get(typeof r.fields["sshHostId"] === "string" ? r.fields["sshHostId"] : "");
  const f = host ? { ...r.fields, ...host.view.fields } : r.fields;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const key = f["hostKey"] as api.HostKeyFingerprint | null | undefined;
  return { name: r.name, host: text(f["host"]), port: typeof f["port"] === "number" ? f["port"] : 22, username: text(f["username"]), auth: (text(f["auth"]) || "privateKey") as api.DockerAuth, hostKey: key ?? null, socketPath: text(f["socketPath"]) || null };
}

/** What the fake connects echo with. */
function fakeEcho(r: ProfileRecord): { name: string; greeting: string | null; token: string | null } {
  const greeting = r.fields["greeting"];
  const token = r.secrets["token"];
  return { name: r.name, greeting: typeof greeting === "string" && greeting !== "" ? greeting : null, token: typeof token === "string" && token !== "" ? token : null };
}

/** The fake Docker host's facts. */
export function fakeHostInfo(profile: FakeDockerProfile): api.HostInfo {
  const target = `${profile.username}@${profile.host}:${profile.port ?? 22}`;
  const socketPath = profile.socketPath ?? "/var/run/docker.sock";
  return {
    transport: "ssh",
    endpoint: `${socketPath} on ${target}`,
    tls: false,
    unencrypted: false,
    ssh: { target, hostKey: FAKE_HOST_KEY, socketPath, auth: profile.auth ?? "privateKey" },
    apiVersion: "1.47",
    serverApiVersion: "1.47",
    minApiVersion: "1.24",
    pingMs: 3,
    name: "build-host",
    operatingSystem: "Debian GNU/Linux 12 (bookworm)",
    osType: "linux",
    kernelVersion: "6.1.0-28-amd64",
    architecture: "x86_64",
    cpus: 8,
    memoryBytes: 33_600_000_000,
    serverVersion: "27.4.1",
    containerdVersion: "1.7.24",
    storageDriver: "overlay2",
    storageBackingFilesystem: "extfs",
    loggingDriver: "json-file",
    cgroupVersion: "2",
    cgroupDriver: "systemd",
    securityOptions: ["apparmor", "seccomp"],
    rootless: false,
    dockerRootDir: "/var/lib/docker",
    containers: 11,
    containersRunning: 7,
    containersPaused: 0,
    containersStopped: 4,
    images: 14,
    warnings: [],
  };
}

const unavailable = () => new RpcError("Unavailable", "connection closed", { retryable: true, local: true });
/** A refusal as the management procedures answer one (`FailedPrecondition` with a Conflict). */
const conflict = (message: string) => new RpcError("FailedPrecondition", message, { details: { kind: "Conflict", system: "admin", message, retryable: false } });

/**
 * What the page stores in the browser: tabs, layout and settings in `storage` (the tests read them
 * there), its own profile records apart (`browser`, those waiting to move to the server; TSK-139):
 * the profiles in `storage` are the server's.
 */
function browserStorage(storage: AppStorage, browser: MemoryStorage): AppStorage {
  const routed = new Set(["listProfiles", "getProfile", "putProfile", "deleteProfile", "putMigrated", "listBackups", "deleteBackup"]);
  return new Proxy(storage, {
    get(target, key, receiver) {
      if (typeof key === "string" && routed.has(key)) {
        const method = (browser as unknown as Record<string, (...args: unknown[]) => unknown>)[key]!;
        return method.bind(browser);
      }
      const value: unknown = Reflect.get(target, key, receiver);
      return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}

export interface FakeOptions {
  /** The browser's own profile records (IndexedDB), to move to the server. */
  browserProfiles?: MemoryStorage;
}

export function createFakeServices(storage: AppStorage = new MemoryStorage(), options: FakeOptions = {}) {
  const browser = options.browserProfiles ?? new MemoryStorage();
  const server: FakeServer = {
    calls: [],
    handles: new Map(),
    down: false,
    signedOut: false,
    audit: fakeAudit(),
    admin: {
      users: [
        { id: "human:account:01ADMIN", kind: "account", username: "uy.son", displayName: "Uy Son", email: "uy.son@corp.example", groups: [], localGroups: [], roles: [{ role: "admin", scope: null, via: "pinned" }], disabled: false, locked: false, totp: false, defaultAdmin: true, createdMs: 1_700_000_000_000, lastSeenMs: Date.now(), sessions: 1 },
        { id: "human:oidc:bao", kind: "oidc", username: null, displayName: "Bao Tran", email: "bao.tran@corp.example", groups: ["platform-oncall"], localGroups: [], roles: [{ role: "operator", scope: ["profile:PNATS"], via: "group:idp:platform-oncall" }, { role: "operator", scope: ["profile:PBUILD"], via: "direct" }], disabled: false, locked: false, totp: false, defaultAdmin: false, createdMs: 1_700_000_000_000, lastSeenMs: Date.now() - 86_400_000 * 3, sessions: 1 },
        { id: "human:oidc:lan", kind: "oidc", username: null, displayName: "Lan Pham", email: "lan.pham@corp.example", groups: ["eng"], localGroups: ["payments-dev"], roles: [{ role: "member", scope: null, via: "default" }], disabled: false, locked: false, totp: false, defaultAdmin: false, createdMs: 1_700_000_000_000, lastSeenMs: Date.now() - 3600_000, sessions: 0 },
      ],
      roles: [
        ...["member", "viewer", "operator", "admin"].map((id) => ({
          id,
          name: id,
          description: `The ${id} role.`,
          builtIn: true,
          permissions: id === "member" ? ["app.read", "messaging.read", "profiles.personal"] : id === "viewer" ? ["app.read", "messaging.read", "profiles.personal", "nats.read", "docker.read"] : id === "operator" ? ["app.read", "messaging.read", "profiles.personal", "nats.read", "nats.write", "docker.read", "docker.write", "docker.exec", "term.write"] : everyPermission().map((g) => g.perm),
        })),
        { id: "release-manager", name: "Release manager", description: "Ships.", builtIn: false, permissions: ["app.read", "temporal.read", "temporal.write"] },
      ],
      mappings: [{ group: "idp:platform-oncall", role: "operator", scope: ["profile:PNATS"] }],
      pinned: [{ group: "idp:platform-admins", role: "admin", scope: null }],
      etag: 1,
      deleted: [],
      localGroups: [
        { name: "payments-dev", members: ["human:oidc:lan"], description: "Payments developers.", createdMs: 1_700_000_000_000, createdBy: "human:account:01ADMIN", updatedMs: 1_700_000_000_000 },
        { name: "release", members: [], description: null, createdMs: 1_700_000_000_000, createdBy: "human:account:01ADMIN", updatedMs: 1_700_000_000_000 },
      ],
      idpGroups: [
        { name: "eng", members: ["human:oidc:lan"], description: null, createdMs: null, createdBy: null, updatedMs: null },
        { name: "platform-oncall", members: ["human:oidc:bao"], description: null, createdMs: null, createdBy: null, updatedMs: null },
      ],
      workspaces: [
        {
          id: "ws_pay",
          name: "payments",
          description: "Payment streams.",
          admins: [{ id: "human:oidc:bao", displayName: "Bao Tran" }],
          assignments: [
            { who: "group:local:payments-dev", role: "viewer", where: "workspace" },
            { who: "user:human:oidc:lan", role: "operator", where: "profile:PNATS" },
          ],
          etag: 1,
          admin: false,
          createdMs: 1_700_000_000_000,
          createdBy: "human:account:01ADMIN",
          updatedMs: 1_700_000_000_000,
          connections: { profiles: 2, sshHosts: 1, routes: 1 },
        },
        { id: "ws_lab", name: "data-lab", description: null, admins: [], assignments: [], etag: 1, admin: false, createdMs: 1_700_000_000_000, createdBy: "human:account:01ADMIN", updatedMs: 1_700_000_000_000, connections: { profiles: 0, sshHosts: 0, routes: 0 } },
      ],
    },
    me: {
      user: "human:account:01ADMIN",
      session: "ls_current",
      method: "password",
      account: true,
      username: "uy.son",
      displayName: "Uy Son",
      totp: false,
      mustChangePassword: false,
      mustEnrolTotp: false,
      locale: null,
      idleExpiresMs: Date.now() + 60 * 60_000,
      absoluteExpiresMs: Date.now() + 12 * 60 * 60_000,
      email: "uy.son@corp.example",
      tenant: "default",
      groups: [],
      workspaces: [],
      roles: [{ role: "admin", scope: null, via: "pinned" }],
      permissions: everyPermission(),
    },
    sessions: [
      { id: "ls_current", user: "human:account:01ADMIN", method: "password", createdMs: Date.now() - 3600_000, lastActivityMs: Date.now(), idleExpiresMs: 0, absoluteExpiresMs: 0, client: "10.0.4.21", current: true },
      { id: "ls_other", user: "human:account:01ADMIN", method: "password", createdMs: Date.now() - 7200_000, lastActivityMs: Date.now() - 600_000, idleExpiresMs: 0, absoluteExpiresMs: 0, client: "10.0.7.3", current: false },
    ],
    ticks: 3,
    connectGate: null,
    connectDenied: null,
    preferencesFail: false,
    messageChunks: [],
    produced: [],
    dockerProfiles: new Map(),
    sshHosts: new Map(),
    routes: [],
    proxies: [],
    links: [],
    routeTest: null,
    dockerContainers: fakeContainers(),
    dockerLogs: new Map(),
    dockerFollow: new Set(),
    dockerPush: { events: [], logs: new Map() },
    dockerRefuse: new Map(),
    dockerStats: [],
    dockerExec: null,
    dockerImages: fakeImages(),
    dockerVolumes: fakeVolumes(),
    dockerNetworks: fakeNetworks(),
    dockerDfError: null,
  };
  const statsPushers: ((lines: object[]) => void)[] = [];
  const dockerGone = () => new RpcError("NotFound", "this connection is closed; connect again", { details: { kind: "NotFound", system: "docker", message: "gone", retryable: false, resource: "connection" } });
  const dockerHandle = (connId: string) => {
    if (!server.dockerProfiles.has(connId)) throw dockerGone();
  };
  const dockerRow = (id: string) => {
    const row = server.dockerContainers.find((r) => r.name === id || r.id === id);
    if (!row) throw new RpcError("NotFound", `No such container: ${id}`, { details: { kind: "NotFound", system: "docker", message: `No such container: ${id}`, retryable: false, resource: "container" } });
    return row;
  };
  const dockerAct = (procedure: string, input: { connId: string; ids: string[] }, change: (row: api.ContainerRow) => void): api.ContainerActionResult[] => {
    record(procedure, input);
    dockerHandle(input.connId);
    return input.ids.map((id) => {
      const refused = server.dockerRefuse.get(id);
      if (refused) return { id, error: refused };
      const row = server.dockerContainers.find((r) => r.id === id || r.name === id);
      if (!row) return { id, error: `No such container: ${id}` };
      change(row);
      return { id };
    });
  };
  let ids = 0;
  let subscriber: { push(e: api.AppEvent): void; fail(e: unknown): void } | null = null;
  const record = (procedure: string, input: unknown) => server.calls.push({ procedure, input });
  const reachable = () => {
    if (server.down) throw unavailable();
    if (server.signedOut) throw new RpcError("Unauthenticated", "sign in again", { correlation_id: "corr-auth" });
  };

  const info = (): api.AppInfo => ({
    version: "0.1.0",
    apiVersion: "0.1.0",
    schemaHash: "sha256:test",
    listen: "127.0.0.1:7443",
    publicOrigin: "https://localhost:7443",
    certificateFingerprint: "AB:CD",
    os: "linux",
    tools: [{ id: "echo", version: "0.1.0" }],
    codecs: [],
  });

  function events(): Subscription<api.AppEvent> {
    const queue: api.AppEvent[] = [];
    let wake: (() => void) | null = null;
    let failure: unknown = null;
    let done = false;
    const me = {
      push(e: api.AppEvent) {
        queue.push(e);
        wake?.();
      },
      fail(e: unknown) {
        failure = e;
        wake?.();
      },
    };
    subscriber = me;
    return {
      unsubscribe() {
        done = true;
        wake?.();
      },
      async *[Symbol.asyncIterator]() {
        for (;;) {
          if (failure !== null) throw failure;
          if (done) return;
          const next = queue.shift();
          if (next) {
            yield next;
            continue;
          }
          await new Promise<void>((r) => (wake = r));
          wake = null;
        }
      },
    };
  }

  function ticks(input: api.EchoTicksInput): StreamCall<api.EchoTicksSummary, Uint8Array> {
    let cancelled = false;
    let wake: (() => void) | null = null;
    let resolve!: (v: api.EchoTicksSummary) => void;
    let reject!: (e: unknown) => void;
    const result = new Promise<api.EchoTicksSummary>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    result.catch(() => {});
    const encoder = new TextEncoder();
    return {
      result,
      cancel() {
        cancelled = true;
        reject(new RpcError("Cancelled", "cancelled", { local: true }));
        wake?.();
      },
      async *chunks() {
        if (!server.handles.has(input.connId)) {
          const e = new RpcError("NotFound", "this connection is closed; connect again", { details: { kind: "NotFound", system: "echo", message: "gone", retryable: false, resource: "connection" } });
          reject(e);
          throw e;
        }
        let seq = 0;
        for (; seq < server.ticks; seq++) {
          if (cancelled) return;
          yield encoder.encode(`${JSON.stringify({ seq })}\n`);
        }
        await new Promise<void>((r) => (wake = r));
        if (input.count !== null && input.count !== undefined) resolve({ sent: seq });
      },
    };
  }


  // ---- Profiles on the server (TSK-139): the fake keeps them in `storage`, which the tests seed;
  // the page's own browser records are a separate store (`browserStorage` below).
  const etags = new Map<string, number>();
  const imported = new Map<string, string>();
  const profileGone = () => new RpcError("NotFound", "no such profile", { details: { kind: "NotFound", system: "profiles", message: "no such profile", retryable: false, resource: "profile" } });
  const nonEmpty = (secrets: Record<string, unknown>) => Object.keys(secrets).filter((k) => typeof secrets[k] === "string" && secrets[k] !== "");
  const view = (r: ProfileRecord): api.ProfileView => ({
    id: r.id,
    tool: r.tool,
    version: r.version,
    name: r.name,
    ...(r.color ? { color: r.color } : {}),
    fields: r.fields,
    extras: r.extras,
    owner: r.owner ?? { kind: "personal", user: "human:account:test" },
    etag: String(etags.get(r.id) ?? 1),
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    createdBy: "human:account:test",
    updatedBy: "human:account:test",
    access: r.access ?? "owner",
    secrets: nonEmpty(r.secrets).map((k) => ({ field: serverKey(r.tool, k), set: true, version: 1, setBy: "human:account:test", setAt: 0 })),
  });
  const browserSecrets = (tool: string, secrets: Record<string, string> | null | undefined) => Object.fromEntries(Object.entries(secrets ?? {}).map(([k, v]) => [browserKey(tool, k), v]));
  const stored = async (id: string) => {
    const r = await storage.getProfile(id);
    if (!r) throw profileGone();
    return r;
  };
  const touch = async (r: ProfileRecord) => {
    etags.set(r.id, (etags.get(r.id) ?? 1) + 1);
    const { etag: _etag, access: _access, storedSecrets: _stored, ...plain } = r;
    await storage.putProfile({ ...plain, updatedAt: new Date().toISOString() });
    return view((await storage.getProfile(r.id))!);
  };
  /** A `<tool>.test`'s draft as a record, `basedOn`'s stored secrets filling the empty ones. */
  const draftRecord = async (tool: string, input: api.ToolTestInput): Promise<ProfileRecord> => {
    const base = input.basedOn ? await stored(input.basedOn) : null;
    const secrets = { ...(base?.secrets ?? {}), ...browserSecrets(tool, input.draft.secrets) };
    return { id: input.basedOn ?? "draft", tool, version: 1, name: input.draft.name ?? "draft", createdAt: "", updatedAt: "", fields: (input.draft.fields ?? {}) as Record<string, unknown>, extras: (input.draft.extras ?? {}) as Record<string, unknown>, secrets };
  };
  const profilesApi = {
    list: async (input: api.ProfilesListInput) => {
      record("profiles.list", input);
      reachable();
      const all = await storage.listProfiles();
      return { profiles: all.filter((r) => !input.tool || r.tool === input.tool).map(view) };
    },
    get: async (input: api.ProfileIdInput) => {
      record("profiles.get", input);
      return view(await stored(input.id));
    },
    create: async (input: api.ProfileCreateInput) => {
      record("profiles.create", input);
      reachable();
      const now = new Date().toISOString();
      const r: ProfileRecord = { id: ulid(), tool: input.tool, version: 1, name: input.name, ...(input.color ? { color: input.color } : {}), createdAt: now, updatedAt: now, fields: (input.fields ?? {}) as Record<string, unknown>, extras: (input.extras ?? {}) as Record<string, unknown>, secrets: browserSecrets(input.tool, input.secrets), ...(input.owner.kind === "shared" ? { owner: { kind: "shared" as const } } : {}) };
      await storage.putProfile(r);
      return view(r);
    },
    update: async (input: api.ProfileUpdateInput) => {
      record("profiles.update", input);
      reachable();
      const r = await stored(input.id);
      if (input.etag !== String(etags.get(r.id) ?? 1)) throw new RpcError("FailedPrecondition", "the profile changed since it was read: reload it", { details: { kind: "Conflict", system: "profiles", message: "stale", retryable: false } });
      const color = input.color === "" ? undefined : (input.color ?? r.color);
      const next: ProfileRecord = { ...r, name: input.name ?? r.name, fields: (input.fields ?? r.fields) as Record<string, unknown>, extras: (input.extras ?? r.extras) as Record<string, unknown>, secrets: { ...r.secrets, ...browserSecrets(r.tool, input.secrets) } };
      if (color === undefined) delete next.color;
      else next.color = color;
      return { profile: await touch(next), removedSecrets: [] };
    },
    duplicate: async (input: api.ProfileDuplicateInput) => {
      record("profiles.duplicate", input);
      const r = await stored(input.id);
      const now = new Date().toISOString();
      const copy: ProfileRecord = { ...structuredClone(r), id: ulid(), name: input.name, createdAt: now, updatedAt: now };
      await storage.putProfile(copy);
      return { profile: view(copy), secretsCopied: true };
    },
    delete: async (input: api.ProfileDeleteInput) => {
      record("profiles.delete", input);
      await stored(input.id);
      await storage.deleteProfile(input.id);
      return {};
    },
    import: async (input: api.ProfileImportInput) => {
      record("profiles.import", { ...input, secrets: Object.keys(input.secrets ?? {}) });
      reachable();
      const known = imported.get(input.sourceId);
      const existing = known ? await storage.getProfile(known) : undefined;
      if (existing) return { profile: view(existing), created: false };
      let fields = input.record.fields as Record<string, unknown>;
      let secrets = input.secrets ?? null;
      // A Docker record of version 1: its login becomes an SSH host, as the server does (TSK-144).
      if (input.record.tool === "docker" && input.record.version < 2 && typeof fields["host"] === "string") {
        const { host, port, username, auth, keepaliveSec, hostKey, ...rest } = fields;
        const hostId = ulid();
        const login = { host: host as string, port: (port as number | undefined) ?? 22, username: username as string, auth: (auth as api.DockerAuth | undefined) ?? "privateKey", keepaliveSec: (keepaliveSec as number | undefined) ?? null, hostKey: (hostKey as api.HostKeyFingerprint | undefined) ?? null };
        server.sshHosts.set(hostId, { view: { id: hostId, name: host as string, fields: login, owner: { kind: "personal" }, etag: "1", createdAt: "", updatedAt: "", createdBy: "human:account:test", updatedBy: "human:account:test", access: "owner", secrets: [], usedBy: [], usedByHidden: 0 }, secrets: { ...(secrets ?? {}) } });
        fields = { ...rest, sshHostId: hostId };
        secrets = null;
      }
      const made = await profilesApi.create({ tool: input.record.tool, name: input.record.name, color: input.record.color ?? null, owner: input.owner, fields, extras: input.record.extras, secrets });
      imported.set(input.sourceId, made.id);
      return { profile: made, created: true };
    },
  };
  const secretsApi = {
    status: async (input: api.SecretOwnerInput) => {
      record("secrets.status", input);
      if (input.owner.kind === "sshHost") {
        const h = server.sshHosts.get(input.owner.id);
        if (!h) throw profileGone();
        return { secrets: Object.keys(h.secrets).map((field) => ({ field, set: true, version: 1, setBy: "human:account:test", setAt: 0 })) };
      }
      return { secrets: view(await stored(input.owner.id)).secrets };
    },
    remove: async (input: api.SecretFieldInput) => {
      record("secrets.remove", input);
      const r = await stored(input.owner.id);
      const key = browserKey(r.tool, input.field);
      const removed = key in r.secrets;
      delete r.secrets[key];
      await touch(r);
      return { removed };
    },
  };
  /** The fake's SSH host key check: `FAKE_HOST_KEY` is the lab host's. */
  const dockerHostKey = (profile: FakeDockerProfile) => {
    const trusted = profile.hostKey;
    if (trusted?.fingerprintSha256 !== FAKE_HOST_KEY.fingerprintSha256) {
      const changed = trusted != null;
      throw new RpcError("FailedPrecondition", changed ? "the host key of build-host changed" : "build-host is not trusted yet", {
        correlation_id: "corr-hk",
        details: { kind: "HostKey", system: "docker", message: "host key", retryable: false, hostKey: { state: changed ? "changed" : "unknown", ...FAKE_HOST_KEY, ...(changed ? { expected: trusted } : {}) } },
      });
    }
  };

  // ---- Routes and proxies (TSK-117): views kept in `server.routes` and `server.proxies`.
  const hopView = (h: api.HopInput, i: number): api.HopView => {
    const base = { linkId: `L${i}-${JSON.stringify(h).length}`, needsConfirmation: false, args: [] as string[], env: [] as api.EnvView[] };
    switch (h.kind) {
      case "proxy": {
        const p = server.proxies.find((x) => x.id === h.proxyId);
        return { ...base, kind: p?.fields.kind ?? "httpConnect", label: p ? `${p.fields.host}:${p.fields.port}` : "?", proxyId: h.proxyId, ...(p ? { nodeName: p.name } : {}) };
      }
      case "ssh":
      case "sshCommand": {
        const s = server.sshHosts.get(h.sshHostId)?.view;
        return { ...base, kind: h.kind, label: s ? `${s.fields.host}:${s.fields.port ?? 22}` : "?", sshHostId: h.sshHostId, ...(s ? { nodeName: s.name } : {}), ...(h.kind === "sshCommand" ? { command: h.command, needsConfirmation: true } : {}) };
      }
      default:
        return { ...base, kind: "command", label: h.program.split("/").pop() ?? h.program, program: h.program, args: h.args, env: h.env.map((v) => ({ name: v.name, secret: v.secret, set: v.secret ? (v.value ?? "") !== "" : true, ...(v.secret ? {} : { value: v.value ?? "" }) })), needsConfirmation: true };
    }
  };
  const routeView = (id: string, name: string, kind: api.RouteKind, hops: api.HopInput[], owner: api.OwnerWire): api.RouteView => {
    const views = hops.map(hopView);
    return { id, name, kind, hops: views, confirmed: views.every((h) => !h.needsConfirmation), owner, etag: "1", createdAt: "", updatedAt: "", createdBy: "human:account:test", updatedBy: "human:account:test", access: "owner", usedBy: [], usedByHidden: 0 };
  };
  const routeGone = () => new RpcError("NotFound", "no such route", { details: { kind: "NotFound", system: "routes", message: "no such route", retryable: false, resource: "route" } });
  const routesApi = {
    list: async () => {
      record("routes.list", {});
      return { routes: server.routes };
    },
    get: async (input: { id: string }) => {
      record("routes.get", input);
      const r = server.routes.find((x) => x.id === input.id);
      if (!r) throw routeGone();
      return r;
    },
    create: async (input: api.RouteCreateInput) => {
      record("routes.create", input);
      const view = routeView(ulid(), input.name, input.kind ?? "path", input.hops, input.owner);
      server.routes.push(view);
      return view;
    },
    update: async (input: api.RouteUpdateInput) => {
      record("routes.update", input);
      const i = server.routes.findIndex((x) => x.id === input.id);
      const current = server.routes[i];
      if (!current) throw routeGone();
      const view = input.hops ? routeView(current.id, input.name ?? current.name, current.kind, input.hops, current.owner) : { ...current, name: input.name ?? current.name };
      server.routes[i] = { ...view, etag: String(Number(current.etag) + 1) };
      return server.routes[i];
    },
    duplicate: async (input: { id: string; name: string }) => {
      record("routes.duplicate", input);
      const r = server.routes.find((x) => x.id === input.id);
      if (!r) throw routeGone();
      const copy = { ...r, id: ulid(), name: input.name, usedBy: [], usedByHidden: 0 };
      server.routes.push(copy);
      return copy;
    },
    delete: async (input: { id: string; name: string }) => {
      record("routes.delete", input);
      server.routes = server.routes.filter((x) => x.id !== input.id);
      return {};
    },
    confirm: async (input: api.RouteConfirmInput) => {
      record("routes.confirm", input);
      const i = server.routes.findIndex((x) => x.id === input.id);
      const r = server.routes[i];
      if (!r) throw routeGone();
      const hops = r.hops.map((h) => (input.links.includes(h.linkId) ? { ...h, confirmed: { by: "human:account:test", at: "now" } } : h));
      server.routes[i] = { ...r, hops, confirmed: hops.every((h) => !h.needsConfirmation || h.confirmed) };
      return server.routes[i];
    },
    test: async (input: api.RouteTestInput) => {
      record("routes.test", input);
      if (server.routeTest) return server.routeTest;
      const hops = input.hops ?? server.routes.find((x) => x.id === input.routeId)?.hops.map((h) => ({ kind: "ssh", sshHostId: h.sshHostId ?? "" }) as api.HopInput) ?? [];
      const lines: api.RouteTestLine[] = hops.map((h, i) => ({ hop: { index: i, kind: h.kind === "proxy" ? "httpConnect" : h.kind, label: "hop" }, ok: true, ms: 3 }));
      lines.push({ hop: { index: hops.length, kind: "target", label: `${input.target.host}:${input.target.port}` }, ok: true, ms: 2 });
      return { lines, hops: hops.length, ms: 5 * lines.length };
    },
    import: async () => {
      throw new Error("routes.import is not faked");
    },
  };
  // ---- Links of the network map (TSK-145): the rules of the server in short.
  const linkError = (kind: "InvalidArgument" | "FailedPrecondition" | "NotFound", message: string) => new RpcError(kind, message, { details: { kind: kind === "NotFound" ? "NotFound" : "Invalid", system: "routes", message, retryable: false, ...(kind === "NotFound" ? { resource: "link" } : { field: "to" }) } });
  const nodeKey = (n: api.Node) => ("id" in n ? `${n.kind}:${n.id}` : n.kind);
  const linkFits = (from: api.Node, method: api.Method) => (from.kind === "server" ? method === "tcp" || method === "command" : from.kind === "proxy" ? method === "connect" : from.kind === "sshHost" ? method === "ssh" || method === "sshCommand" : false);
  const linkView = (input: api.LinkCreateInput, id: string): api.LinkView => {
    const s = input.spec;
    const command = s.method === "command" || s.method === "sshCommand";
    return {
      id,
      from: input.from,
      to: input.to,
      method: s.method,
      ...(s.method === "command" ? { program: s.program ?? "" } : {}),
      args: s.method === "command" ? s.args : [],
      env: s.method === "command" ? s.env.map((v) => ({ name: v.name, secret: v.secret, set: v.secret ? (v.value ?? "") !== "" : true, ...(v.secret ? {} : { value: v.value ?? "" }) })) : [],
      ...(s.method === "sshCommand" ? { command: s.command ?? "" } : {}),
      needsConfirmation: command,
      owner: input.owner,
      etag: "1",
      createdAt: String(server.links.length + 1).padStart(4, "0"),
      updatedAt: "",
      createdBy: "human:account:test",
      updatedBy: "human:account:test",
      access: "owner",
      usedBy: [],
      usedByHidden: 0,
    };
  };
  const linksApi = {
    list: async () => {
      record("links.list", {});
      return { links: server.links };
    },
    get: async (input: { id: string }) => {
      const l = server.links.find((x) => x.id === input.id);
      if (!l) throw linkError("NotFound", "no such link");
      return l;
    },
    create: async (input: api.LinkCreateInput) => {
      record("links.create", input);
      if (input.to.kind === "server") throw linkError("InvalidArgument", "nothing connects into this server");
      if (!linkFits(input.from, input.spec.method)) throw linkError("InvalidArgument", "the method does not fit the source");
      if (server.links.some((l) => nodeKey(l.from) === nodeKey(input.from) && nodeKey(l.to) === nodeKey(input.to))) throw linkError("FailedPrecondition", "already reaches");
      const view = linkView(input, ulid());
      server.links.push(view);
      return view;
    },
    update: async (input: api.LinkUpdateInput) => {
      record("links.update", input);
      const i = server.links.findIndex((x) => x.id === input.id);
      const current = server.links[i];
      if (!current) throw linkError("NotFound", "no such link");
      const next = linkView({ owner: current.owner, from: current.from, to: current.to, spec: input.spec }, current.id);
      const same = current.method === next.method && current.program === next.program && current.command === next.command && JSON.stringify(current.args) === JSON.stringify(next.args);
      server.links[i] = { ...next, createdAt: current.createdAt, etag: String(Number(current.etag) + 1), ...(same && current.confirmed ? { confirmed: current.confirmed } : {}) };
      return server.links[i]!;
    },
    delete: async (input: { id: string }) => {
      record("links.delete", input);
      const l = server.links.find((x) => x.id === input.id);
      if (l && l.usedBy.length > 0) throw linkError("FailedPrecondition", `this link is in use: ${l.usedBy.map((u) => u.name).join(", ")}`);
      server.links = server.links.filter((x) => x.id !== input.id);
      return {};
    },
    confirm: async (input: { id: string }) => {
      record("links.confirm", input);
      const i = server.links.findIndex((x) => x.id === input.id);
      const current = server.links[i];
      if (!current) throw linkError("NotFound", "no such link");
      server.links[i] = { ...current, confirmed: { by: "human:account:test", at: "2026-11-27T00:00:00Z" } };
      return server.links[i]!;
    },
  };
  const proxiesApi = {
    list: async () => {
      record("proxies.list", {});
      return { proxies: server.proxies };
    },
    get: async (input: { id: string }) => server.proxies.find((p) => p.id === input.id)!,
    create: async (input: api.ProxyCreateInput) => {
      record("proxies.create", { ...input, password: input.password ? "<typed>" : null });
      const scheme = input.fields.kind === "socks5" ? "socks5" : input.fields.tls ? "https" : "http";
      const view: api.ProxyView = { id: ulid(), name: input.name, fields: input.fields, url: `${scheme}://${input.fields.host}:${input.fields.port}`, owner: input.owner, etag: "1", createdAt: "", updatedAt: "", createdBy: "human:account:test", updatedBy: "human:account:test", access: "owner", secrets: input.password ? [{ field: "password", set: true, version: 1, setBy: "human:account:test", setAt: 0 }] : [], usedBy: [], usedByHidden: 0 };
      server.proxies.push(view);
      return view;
    },
    update: async (input: api.ProxyUpdateInput) => {
      record("proxies.update", { ...input, password: input.password ? "<typed>" : null });
      const i = server.proxies.findIndex((p) => p.id === input.id);
      const p = server.proxies[i]!;
      server.proxies[i] = { ...p, name: input.name ?? p.name, fields: input.fields ?? p.fields };
      return { proxy: server.proxies[i]!, removedSecrets: [] };
    },
    delete: async (input: { id: string; name: string }) => {
      record("proxies.delete", input);
      server.proxies = server.proxies.filter((p) => p.id !== input.id);
      return {};
    },
    import: async () => {
      throw new Error("proxies.import is not faked");
    },
  };

  // ---- SSH hosts (TSK-144): kept in `server.sshHosts`; secrets write-only.
  const hostGone = () => new RpcError("NotFound", "no such SSH host", { details: { kind: "NotFound", system: "profiles", message: "no such SSH host", retryable: false, resource: "sshHost" } });
  const hostView = (h: { view: api.SshHostView; secrets: Record<string, string> }): api.SshHostView => {
    const usedBy: api.SshHostUser[] = [];
    for (const r of storageSnapshot) if (r.fields["sshHostId"] === h.view.id) usedBy.push({ id: r.id, tool: r.tool, name: r.name });
    return { ...h.view, usedBy, secrets: Object.keys(h.secrets).map((field) => ({ field, set: true, version: 1, setBy: "human:account:test", setAt: 0 })) };
  };
  let storageSnapshot: ProfileRecord[] = [];
  const snapshot = async () => {
    storageSnapshot = await storage.listProfiles();
  };
  const hostOf = (id: string) => {
    const h = server.sshHosts.get(id);
    if (!h) throw hostGone();
    return h;
  };
  const sshHostsApi = {
    list: async () => {
      record("sshHosts.list", {});
      await snapshot();
      return { hosts: [...server.sshHosts.values()].map(hostView) };
    },
    get: async (input: api.SshHostIdInput) => {
      record("sshHosts.get", input);
      await snapshot();
      return hostView(hostOf(input.id));
    },
    create: async (input: api.SshHostCreateInput) => {
      record("sshHosts.create", { ...input, secrets: Object.keys(input.secrets ?? {}) });
      const id = ulid();
      const view: api.SshHostView = { id, name: input.name, fields: input.fields, owner: input.owner, etag: "1", createdAt: "", updatedAt: "", createdBy: "human:account:test", updatedBy: "human:account:test", access: "owner", secrets: [], usedBy: [], usedByHidden: 0 };
      server.sshHosts.set(id, { view, secrets: { ...(input.secrets ?? {}) } });
      await snapshot();
      return hostView(server.sshHosts.get(id)!);
    },
    update: async (input: api.SshHostUpdateInput) => {
      record("sshHosts.update", { ...input, secrets: Object.keys(input.secrets ?? {}) });
      const h = hostOf(input.id);
      if (input.etag !== h.view.etag) throw new RpcError("FailedPrecondition", "the SSH host changed since it was read: reload it", { details: { kind: "Conflict", system: "profiles", message: "stale", retryable: false } });
      h.view = { ...h.view, name: input.name ?? h.view.name, fields: input.fields ?? h.view.fields, etag: String(Number(h.view.etag) + 1) };
      h.secrets = { ...h.secrets, ...(input.secrets ?? {}) };
      await snapshot();
      return { host: hostView(h), removedSecrets: [] };
    },
    delete: async (input: api.SshHostDeleteInput) => {
      record("sshHosts.delete", input);
      await snapshot();
      const h = hostView(hostOf(input.id));
      if (h.usedBy.length > 0) throw new RpcError("FailedPrecondition", `${h.name} is in use`, { details: { kind: "Conflict", system: "profiles", message: "in use", retryable: false } });
      server.sshHosts.delete(input.id);
      return {};
    },
    test: async (input: api.SshHostTestInput) => {
      record("sshHosts.test", { ...input, secrets: Object.keys(input.secrets) });
      dockerHostKey({ name: "draft", host: input.fields.host, port: input.fields.port ?? 22, username: input.fields.username, auth: input.fields.auth ?? "privateKey", hostKey: input.fields.hostKey ?? null, socketPath: null });
      return { hostKey: FAKE_HOST_KEY, ms: 12 };
    },
  };

  const client = {
    profiles: profilesApi,
    admin: {
      users: {
        list: async (input: api.UsersListInput) => {
          record("admin.users.list", input);
          reachable();
          const text = (input.text ?? "").toLowerCase();
          const users = server.admin.users.filter((u) => (!text || `${u.displayName} ${u.email ?? ""} ${u.username ?? ""} ${u.id}`.toLowerCase().includes(text)) && (!input.role || u.roles.some((r) => r.role === input.role)) && (input.disabled === null || input.disabled === undefined || u.disabled === input.disabled) && (!input.group || (input.group.startsWith("local:") ? u.localGroups.includes(input.group.slice(6)) : u.groups.includes(input.group.slice(4)))));
          return { users, total: users.length };
        },
        get: async (input: api.UserIdInput) => {
          record("admin.users.get", input);
          return server.admin.users.find((u) => u.id === input.userId)!;
        },
        setRoles: async (input: api.SetRolesInput) => {
          record("admin.users.setRoles", input);
          const u = server.admin.users.find((x) => x.id === input.userId)!;
          if (u.defaultAdmin && !input.assignments.some((a) => a.role === "admin")) throw new RpcError("FailedPrecondition", "this would remove the last administrator", { details: { kind: "Conflict", system: "admin", message: "this would remove the last administrator", retryable: false } });
          u.roles = [...u.roles.filter((r) => r.via !== "direct"), ...input.assignments.map((a) => ({ role: a.role, scope: a.scope ?? null, via: "direct" }))];
          return {};
        },
        disable: async (input: api.UserIdInput) => {
          record("admin.users.disable", input);
          const u = server.admin.users.find((x) => x.id === input.userId)!;
          u.disabled = true;
          u.sessions = 0;
          return {};
        },
        enable: async (input: api.UserIdInput) => {
          record("admin.users.enable", input);
          server.admin.users.find((x) => x.id === input.userId)!.disabled = false;
          return {};
        },
        unlock: async (input: api.UserIdInput) => {
          record("admin.users.unlock", input);
          server.admin.users.find((x) => x.id === input.userId)!.locked = false;
          return {};
        },
        resetPassword: async (input: api.ResetPasswordInput) => {
          record("admin.users.resetPassword", input);
          return { userId: input.userId, url: "https://mc.test/auth/setup/abc123", expiresMs: Date.now() + 3_600_000 };
        },
        create: async (input: api.CreateUserInput) => {
          record("admin.users.create", input);
          const id = `human:account:${input.username}`;
          server.admin.users.push({ id, kind: "account", username: input.username, displayName: input.displayName ?? input.username, email: null, groups: [], localGroups: [], roles: (input.roles ?? []).map((a) => ({ role: a.role, scope: a.scope ?? null, via: "direct" })), disabled: false, locked: false, totp: false, defaultAdmin: false, createdMs: Date.now(), lastSeenMs: null, sessions: 0 });
          return { userId: id, url: "https://mc.test/auth/setup/new456", expiresMs: Date.now() + 3_600_000 };
        },
        delete: async (input: api.DeleteUserInput) => {
          record("admin.users.delete", input);
          server.admin.deleted.push(input.userId);
          server.admin.users = server.admin.users.filter((u) => u.id !== input.userId);
          return {};
        },
      },
      roles: {
        list: async () => {
          record("admin.roles.list", {});
          return { roles: server.admin.roles, catalogue: everyPermission().map((g) => ({ perm: g.perm, targetKind: "profile" })) };
        },
        create: async (input: api.RoleInput) => {
          record("admin.roles.create", input);
          const role = { id: input.id, name: input.name, description: input.description ?? "", builtIn: false, permissions: input.permissions };
          server.admin.roles.push(role);
          return role;
        },
        update: async (input: api.RoleInput) => {
          record("admin.roles.update", input);
          const role = server.admin.roles.find((r) => r.id === input.id)!;
          role.permissions = input.permissions;
          return role;
        },
        delete: async (input: api.RoleIdInput) => {
          record("admin.roles.delete", input);
          server.admin.roles = server.admin.roles.filter((r) => r.id !== input.roleId);
          return {};
        },
      },
      groups: {
        list: async () => {
          record("admin.groups.list", {});
          return { etag: server.admin.etag, mappings: server.admin.mappings, pinned: server.admin.pinned, localGroups: server.admin.localGroups, idpGroups: server.admin.idpGroups };
        },
        create: async (input: api.GroupCreateInput) => {
          record("admin.groups.create", input);
          if (server.admin.localGroups.some((g) => g.name === input.name)) throw conflict("a group with this name exists");
          server.admin.localGroups.push({ name: input.name, members: input.members ?? [], description: input.description ?? null, createdMs: Date.now(), createdBy: server.me.user, updatedMs: Date.now() });
          for (const id of input.members ?? []) server.admin.users.find((u) => u.id === id)?.localGroups.push(input.name);
          return {};
        },
        update: async (input: api.GroupUpdateInput) => {
          record("admin.groups.update", input);
          if (input.newName != null && server.admin.pinned.some((m) => m.group === input.group)) throw conflict("a pinned mapping names this group: rename it in the configuration");
          if (input.newName != null && server.admin.localGroups.some((g) => g.name === input.newName)) throw conflict("a group with this name exists");
          const local = server.admin.localGroups.find((g) => `local:${g.name}` === input.group);
          const record_ = local ?? server.admin.idpGroups.find((g) => `idp:${g.name}` === input.group)!;
          if (input.description != null) record_.description = input.description || null;
          if (local && input.newName != null) {
            const to = `local:${input.newName}`;
            server.admin.mappings = server.admin.mappings.map((m) => (m.group === input.group ? { ...m, group: to } : m));
            for (const u of server.admin.users) u.localGroups = u.localGroups.map((g) => (g === local.name ? input.newName! : g));
            local.name = input.newName;
          }
          return {};
        },
        delete: async (input: api.GroupNameInput) => {
          record("admin.groups.delete", input);
          const named = server.admin.workspaces.filter((w) => w.assignments.some((a) => a.who === `group:local:${input.name}`)).map((w) => w.name);
          if (named.length > 0) throw conflict(`assignments in ${named.join(", ")} name this group: remove them first`);
          server.admin.localGroups = server.admin.localGroups.filter((g) => g.name !== input.name);
          server.admin.mappings = server.admin.mappings.filter((m) => m.group !== `local:${input.name}`);
          for (const u of server.admin.users) u.localGroups = u.localGroups.filter((g) => g !== input.name);
          return {};
        },
        addMembers: async (input: api.GroupMembersInput) => {
          record("admin.groups.addMembers", input);
          const g = server.admin.localGroups.find((x) => x.name === input.name)!;
          for (const id of input.members) {
            if (!g.members.includes(id)) g.members.push(id);
            const u = server.admin.users.find((x) => x.id === id);
            if (u && !u.localGroups.includes(input.name)) u.localGroups.push(input.name);
          }
          return {};
        },
        removeMembers: async (input: api.GroupMembersInput) => {
          record("admin.groups.removeMembers", input);
          const g = server.admin.localGroups.find((x) => x.name === input.name)!;
          g.members = g.members.filter((id) => !input.members.includes(id));
          for (const u of server.admin.users) if (input.members.includes(u.id)) u.localGroups = u.localGroups.filter((x) => x !== input.name);
          return {};
        },
        set: async (input: api.GroupsSetInput) => {
          record("admin.groups.set", input);
          if (input.etag !== server.admin.etag) throw new RpcError("FailedPrecondition", "the mappings changed since they were read", { details: { kind: "Conflict", system: "admin", message: "stale", retryable: false } });
          server.admin.mappings = input.mappings;
          server.admin.etag += 1;
          return { etag: server.admin.etag, mappings: server.admin.mappings, pinned: server.admin.pinned, localGroups: [], idpGroups: [] };
        },
      },
      workspaces: {
        list: async () => {
          record("admin.workspaces.list", {});
          return { workspaces: server.admin.workspaces };
        },
        create: async (input: api.WorkspaceCreateInput) => {
          record("admin.workspaces.create", input);
          if (server.admin.workspaces.some((w) => w.name.toLowerCase() === input.name.toLowerCase())) throw conflict("another workspace has this name");
          const w: api.WorkspaceView = { id: `ws_${server.admin.workspaces.length + 1}`, name: input.name, description: input.description ?? null, admins: (input.admins ?? []).map((id) => ({ id, displayName: server.admin.users.find((u) => u.id === id)?.displayName ?? "" })), assignments: [], etag: 1, admin: false, createdMs: Date.now(), createdBy: server.me.user, updatedMs: Date.now(), connections: { profiles: 0, sshHosts: 0, routes: 0 } };
          server.admin.workspaces.push(w);
          return w;
        },
        update: async (input: api.WorkspaceUpdateInput) => {
          record("admin.workspaces.update", input);
          const w = server.admin.workspaces.find((x) => x.id === input.id)!;
          if (input.name != null && server.admin.workspaces.some((x) => x.id !== w.id && x.name.toLowerCase() === input.name!.toLowerCase())) throw conflict("another workspace has this name");
          if (input.name != null) w.name = input.name;
          if (input.description != null) w.description = input.description || null;
          if (input.admins != null) w.admins = input.admins.map((id) => ({ id, displayName: server.admin.users.find((u) => u.id === id)?.displayName ?? "" }));
          return w;
        },
        delete: async (input: api.WorkspaceDeleteInput) => {
          record("admin.workspaces.delete", input);
          const w = server.admin.workspaces.find((x) => x.id === input.id)!;
          const c = w.connections;
          if (c.profiles + c.sshHosts + c.routes > 0) throw conflict(`${w.name} owns connections, SSH hosts or routes: move or delete them first`);
          server.admin.workspaces = server.admin.workspaces.filter((x) => x.id !== input.id);
          return {};
        },
      },
      sessions: {
        list: async () => {
          record("admin.sessions.list", {});
          return { sessions: [{ id: "ls_bao", user: "human:oidc:bao", method: "oidc", createdMs: Date.now() - 7200_000, lastActivityMs: Date.now() - 60_000, idleExpiresMs: 0, absoluteExpiresMs: 0, client: "10.0.4.30", current: false }] };
        },
        revoke: async (input: api.SessionIdInput) => {
          record("admin.sessions.revoke", input);
          return { revoked: 1 };
        },
      },
    },
    audit: {
      list: async (input: api.AuditListInput) => {
        record("audit.list", input);
        const f = input.filter ?? {};
        const who = f.principal?.toLowerCase();
        const kept = server.audit.rows.filter(
          (r) =>
            (f.fromMs == null || r.timeMs >= f.fromMs) &&
            (f.toMs == null || r.timeMs <= f.toMs) &&
            (!who || r.user.toLowerCase().includes(who)) &&
            (!f.action || r.action.startsWith(f.action)) &&
            (!f.risk || r.risk === f.risk) &&
            (!f.outcome || r.outcome === f.outcome) &&
            (!f.sensitiveOnly || r.sensitive),
        );
        const start = input.cursor ? Number(input.cursor) : 0;
        const limit = input.limit ?? 100;
        const records = kept.slice(start, start + limit);
        return { records, next: start + limit < kept.length ? String(start + limit) : null };
      },
      get: async (input: api.AuditGetInput) => {
        record("audit.get", input);
        const view = server.audit.records.get(input.seq);
        if (!view) throw new RpcError("NotFound", `no audit entry ${input.seq}`, { details: { kind: "NotFound", system: "audit", message: "gone", retryable: false, resource: "entry" } });
        return view;
      },
      status: async () => {
        record("audit.status", {});
        return server.audit.status;
      },
      verify: async () => {
        record("audit.verify", {});
        await server.audit.verifyDelay;
        return server.audit.verify;
      },
    },
    secrets: secretsApi,
    sshHosts: sshHostsApi,
    lines: {
      adopt: async () => ({}),
      impact: async () => ({ affected: [], hidden: 0, total: 0 }),
      confirm: async () => ({}),
    },
    routes: routesApi,
    proxies: proxiesApi,
    links: linksApi,
    app: {
      info: async () => {
        record("app.info", {});
        reachable();
        return info();
      },
      events: () => {
        record("app.events", {});
        return events();
      },
      me: async () => {
        record("app.me", {});
        reachable();
        return { ...server.me };
      },
      preferences: {
        set: async (input: api.PreferencesSetInput) => {
          record("app.preferences.set", input);
          reachable();
          if (server.preferencesFail) throw new RpcError("Unavailable", "the store cannot be written", { correlation_id: "corr-prefs" });
          server.me = { ...server.me, locale: input.locale ?? null };
          return {};
        },
      },
      sessions: {
        list: async () => {
          record("app.sessions.list", {});
          reachable();
          return { sessions: server.sessions.map((row) => ({ ...row, current: row.id === server.me.session })) };
        },
        revoke: async (input: api.SessionIdInput) => {
          record("app.sessions.revoke", input);
          reachable();
          const before = server.sessions.length;
          server.sessions = server.sessions.filter((row) => row.id !== input.sessionId);
          return { revoked: before - server.sessions.length };
        },
      },
    },
    echo: {
      connect: async (input: api.EchoConnectInput) => {
        record("echo.connect", input);
        if (server.connectGate) await server.connectGate;
        reachable();
        if (server.connectDenied) throw new RpcError("PermissionDenied", "permission denied", { correlation_id: "corr-denied", details: server.connectDenied });
        const profile = fakeEcho(await stored(input.profileId));
        if (profile.token === "wrong") throw new RpcError("Unauthenticated", "the token was rejected", { correlation_id: "corr-1", details: { kind: "Auth", system: "echo", message: "the token was rejected", retryable: false } });
        const connId = `conn-${++ids}`;
        const greeting = profile.greeting ?? `hello from ${profile.name}`;
        server.handles.set(connId, { greeting });
        return { connId, greeting, schemaIssues: [] };
      },
      test: async (input: api.ToolTestInput) => {
        record("echo.test", { ...input, draft: { ...input.draft, secrets: Object.keys(input.draft.secrets) } });
        reachable();
        const profile = fakeEcho(await draftRecord("echo", input));
        if (profile.token === "wrong") throw new RpcError("Unauthenticated", "the token was rejected", { correlation_id: "corr-1", details: { kind: "Auth", system: "echo", message: "the token was rejected", retryable: false } });
        return {};
      },
      disconnect: async (input: api.EchoConnIdInput) => {
        record("echo.disconnect", input);
        reachable();
        server.handles.delete(input.connId);
        subscriber?.push({ kind: "ConnectionStatus", tool: "echo", connId: input.connId, status: "closed" });
        return {};
      },
      ping: async (input: api.EchoPingInput) => {
        record("echo.ping", input);
        reachable();
        const handle = server.handles.get(input.connId);
        if (!handle) throw new RpcError("NotFound", "this connection is closed; connect again", { details: { kind: "NotFound", system: "echo", message: "gone", retryable: false, resource: "connection" } });
        return { greeting: handle.greeting, text: input.text };
      },
      ticks: (input: api.EchoTicksInput) => {
        record("echo.ticks", input);
        return ticks(input);
      },
      messages: {
        tail: (input: api.EchoTailInput) => {
          record("echo.messages.tail", input);
          const chunks = server.messageChunks;
          let cancelled = false;
          return {
            chunks: async function* () {
              for (const c of chunks) {
                if (cancelled) return;
                yield c.slice();
              }
            },
            result: Promise.resolve({ scanned: 0, matched: 0, dropped: 0, decodeErrors: 0, endReason: "end", lastPositions: [] }),
            cancel: () => {
              cancelled = true;
            },
          } as unknown as StreamCall<api.TailSummary, Uint8Array>;
        },
        produce: async (input: api.EchoProduceInput) => {
          record("echo.messages.produce", input);
          server.produced.push(input);
          return { partition: input.partition ?? 0, offset: String(server.produced.length - 1), size: input.value.text.length };
        },
        get: async (input: api.EchoGetInput) => {
          record("echo.messages.get", input);
          return { partition: input.partition, offset: input.offset, payload: btoa("full"), size: 4 };
        },
      },
    },
    term: {
      write: async (input: api.TermWriteInput) => {
        record("term.write", input);
        const exec = server.dockerExec;
        if (!exec) throw new RpcError("NotFound", "this terminal has ended", { details: { kind: "NotFound", system: "term", message: "ended", retryable: false, resource: "terminal" } });
        exec.input += new TextDecoder().decode(Uint8Array.from(atob(input.data), (c) => c.charCodeAt(0)));
        return {};
      },
      resize: async (input: api.TermResizeInput) => {
        record("term.resize", input);
        server.dockerExec?.resizes.push({ cols: input.cols, rows: input.rows });
        return {};
      },
      signal: async (input: api.TermSignalInput) => {
        record("term.signal", input);
        return {};
      },
    },
    docker: {
      connect: async (input: api.DockerConnectInput) => {
        reachable();
        const profile = fakeDocker(await stored(input.profileId), server.sshHosts);
        // With the profile the server built: what the Docker tests check.
        record("docker.connect", { ...input, profile });
        dockerHostKey(profile);
        const connId = `d${++ids}`;
        server.handles.set(connId, { greeting: "docker" });
        server.dockerProfiles.set(connId, profile);
        return { connId, host: fakeHostInfo(profile) };
      },
      test: async (input: api.ToolTestInput) => {
        record("docker.test", { ...input, draft: { ...input.draft, secrets: Object.keys(input.draft.secrets) } });
        reachable();
        dockerHostKey(fakeDocker(await draftRecord("docker", input), server.sshHosts));
        return {};
      },
      disconnect: async (input: api.DockerConnIdInput) => {
        record("docker.disconnect", input);
        server.handles.delete(input.connId);
        return {};
      },
      images: {
        list: async (input: api.ImagesListInput) => {
          record("docker.images.list", input);
          dockerHandle(input.connId);
          return server.dockerImages.map((i) => ({ ...i }));
        },
        inspect: async (input: api.ImageRefInput) => {
          record("docker.images.inspect", input);
          dockerHandle(input.connId);
          const image = server.dockerImages.find((i) => i.id === input.id || i.repoTags.includes(input.id));
          if (!image) throw new RpcError("NotFound", `No such image: ${input.id}`, { details: { kind: "NotFound", system: "docker", message: `No such image: ${input.id}`, retryable: false, resource: "image" } });
          return { inspect: { Id: image.id, RepoTags: image.repoTags, Size: image.size } };
        },
        remove: async (input: api.ImagesRemoveInput) => {
          record("docker.images.remove", input);
          dockerHandle(input.connId);
          return input.ids.map((id): api.ImageRemoveResult => {
            const image = server.dockerImages.find((i) => i.id === id || i.repoTags.includes(id));
            if (!image) return { id, untagged: [], deleted: [], error: `No such image: ${id}` };
            if (image.usedBy.some((u) => u.state === "running")) return { id, untagged: [], deleted: [], error: `conflict: unable to delete ${id} (cannot be forced) - image is being used by running container` };
            if (image.repoTags.includes(id) && image.repoTags.length > 1) {
              image.repoTags = image.repoTags.filter((t) => t !== id);
              return { id, untagged: [id], deleted: [] };
            }
            if (image.usedBy.length > 0 && !input.force) return { id, untagged: [], deleted: [], error: `conflict: unable to delete ${id} (must be forced) - image is being used by stopped container` };
            server.dockerImages = server.dockerImages.filter((i) => i !== image);
            return { id, untagged: image.repoTags, deleted: [image.id] };
          });
        },
      },
      volumes: {
        list: async (input: api.VolumesListInput) => {
          record("docker.volumes.list", input);
          dockerHandle(input.connId);
          const volumes = server.dockerVolumes.map((v) => {
            const copy = { ...v };
            if (server.dockerDfError !== null) delete copy.size;
            return copy;
          });
          return { volumes, ...(server.dockerDfError !== null ? { sizeError: server.dockerDfError } : {}) };
        },
        inspect: async (input: api.VolumeNameInput) => {
          record("docker.volumes.inspect", input);
          dockerHandle(input.connId);
          return { inspect: { Name: input.name, Driver: "local" } };
        },
        remove: async (input: api.VolumesRemoveInput) => {
          record("docker.volumes.remove", input);
          dockerHandle(input.connId);
          return input.names.map((name): api.ContainerActionResult => {
            const volume = server.dockerVolumes.find((v) => v.name === name);
            if (!volume) return { id: name, error: `get ${name}: no such volume` };
            if (volume.usedBy.length > 0) return { id: name, error: `remove ${name}: volume is in use` };
            server.dockerVolumes = server.dockerVolumes.filter((v) => v !== volume);
            return { id: name };
          });
        },
      },
      networks: {
        list: async (input: api.NetworksListInput) => {
          record("docker.networks.list", input);
          dockerHandle(input.connId);
          return server.dockerNetworks.map((n) => ({ ...n }));
        },
        inspect: async (input: api.NetworkIdInput) => {
          record("docker.networks.inspect", input);
          dockerHandle(input.connId);
          const network = server.dockerNetworks.find((n) => n.id === input.id || n.name === input.id);
          return { inspect: { Id: network?.id ?? input.id, Name: network?.name ?? input.id } };
        },
        remove: async (input: api.NetworksRemoveInput) => {
          record("docker.networks.remove", input);
          dockerHandle(input.connId);
          return input.ids.map((id): api.ContainerActionResult => {
            const network = server.dockerNetworks.find((n) => n.id === id || n.name === id);
            if (!network) return { id, error: `network ${id} not found` };
            if (network.builtIn) return { id, error: `${network.name} is a pre-defined network and cannot be removed` };
            server.dockerNetworks = server.dockerNetworks.filter((n) => n !== network);
            return { id };
          });
        },
      },
      host: {
        info: async (input: api.DockerConnIdInput) => {
          record("docker.host.info", input);
          const p = server.dockerProfiles.get(input.connId);
          if (!p) throw new RpcError("NotFound", "this connection is closed; connect again", { details: { kind: "NotFound", system: "docker", message: "gone", retryable: false, resource: "connection" } });
          return fakeHostInfo(p);
        },
        df: async (input: api.DockerConnIdInput): Promise<api.DiskUsage> => {
          record("docker.host.df", input);
          dockerHandle(input.connId);
          if (server.dockerDfError) throw new RpcError("Unavailable", server.dockerDfError, { details: { kind: "Remote", system: "docker", message: server.dockerDfError, retryable: true } });
          return {
            images: { count: server.dockerImages.length, active: 3, size: 3_100_000_000, reclaimable: 1_200_000_000 },
            containers: { count: server.dockerContainers.length, active: server.dockerContainers.filter((r) => r.state === "running").length, size: 184_000_000, reclaimable: 31_000_000 },
            volumes: { count: server.dockerVolumes.length, active: 2, size: 12_500_000_000, reclaimable: 740_000_000 },
            buildCache: { count: 0, active: 0, size: 0, reclaimable: 0 },
          };
        },
        counts: async (input: api.DockerConnIdInput): Promise<api.HostCounts> => {
          record("docker.host.counts", input);
          dockerHandle(input.connId);
          return { images: server.dockerImages.length, volumes: server.dockerVolumes.length, networks: server.dockerNetworks.length };
        },
      },
      containers: {
        list: async (input: api.ContainersListInput) => {
          record("docker.containers.list", input);
          dockerHandle(input.connId);
          return server.dockerContainers.map((r) => ({ ...r }));
        },
        inspect: async (input: api.ContainerIdInput) => {
          record("docker.containers.inspect", input);
          dockerHandle(input.connId);
          return fakeInspect(dockerRow(input.id));
        },
        start: async (input: api.ContainersActionInput) =>
          dockerAct("docker.containers.start", input, (r) => {
            r.state = "running";
            r.status = "Up 1 second";
            delete r.exitCode;
          }),
        stop: async (input: api.ContainersActionInput) =>
          dockerAct("docker.containers.stop", input, (r) => {
            r.state = "exited";
            r.status = "Exited (0) 1 second ago";
            r.exitCode = 0;
          }),
        restart: async (input: api.ContainersActionInput) =>
          dockerAct("docker.containers.restart", input, (r) => {
            r.state = "running";
            r.status = "Up 1 second";
          }),
        remove: async (input: api.ContainersRemoveInput) => {
          const removed: string[] = [];
          const out = dockerAct("docker.containers.remove", input, (r) => removed.push(r.id));
          server.dockerContainers = server.dockerContainers.filter((r) => !removed.includes(r.id));
          return out;
        },
        files: {
          list: async (input: api.FilesPathInput): Promise<api.FilesListOutput> => {
            record("docker.containers.files.list", input);
            dockerHandle(input.connId);
            dockerRow(input.id);
            const file = FAKE_FILES.files[input.path];
            if (file) return { path: input.path, kind: file.kind, ...(file.linkTarget ? { linkTarget: file.linkTarget } : {}), entries: [] };
            const entries = FAKE_FILES.dirs[input.path];
            if (!entries) throw new RpcError("NotFound", `Could not find the file ${input.path} in container ${input.id}`, { details: { kind: "NotFound", system: "docker", message: `Could not find the file ${input.path}`, retryable: false, resource: "path" } });
            return { path: input.path, kind: "dir", entries, ...(input.path === "/big" ? { truncated: "entries" as const } : {}) };
          },
          read: async (input: api.FilesPathInput): Promise<api.FileReadOutput> => {
            record("docker.containers.files.read", input);
            dockerHandle(input.connId);
            const file = FAKE_FILES.files[input.path];
            if (!file) throw new RpcError("InvalidArgument", `${input.path} is a folder`, { details: { kind: "Invalid", system: "docker", message: `${input.path} is a folder`, retryable: false, field: "path" } });
            return { path: input.path, size: file.size, ...(file.text !== undefined ? { text: file.text } : {}), binary: file.text === undefined && file.size <= 1024 * 1024, tooLarge: file.size > 1024 * 1024 };
          },
          download: (input: api.FilesDownloadInput) => {
            record("docker.containers.files.download", input);
            const encoder = new TextEncoder();
            const bytes = encoder.encode(`tar of ${input.path}`);
            let given = false;
            return {
              result: Promise.resolve({ bytes: bytes.byteLength }),
              cancel: () => undefined,
              async *chunks() {
                if (!given) {
                  given = true;
                  yield bytes;
                }
              },
            } as unknown as ReturnType<MightyClient["docker"]["containers"]["files"]["download"]>;
          },
        },
        top: async (input: api.ContainerIdInput): Promise<api.ContainerTop> => {
          record("docker.containers.top", input);
          dockerHandle(input.connId);
          const row = dockerRow(input.id);
          if (row.state !== "running") throw new RpcError("FailedPrecondition", `Container ${row.id} is not running`, { details: { kind: "Conflict", system: "docker", message: `Container ${row.id} is not running`, retryable: false } });
          return {
            titles: ["UID", "PID", "PPID", "C", "STIME", "TTY", "TIME", "CMD"],
            processes: [
              ["app", "4121", "4100", "0", "07:12", "?", "00:00:01", "/usr/local/bin/python /usr/local/bin/gunicorn shop.wsgi"],
              ["app", "4188", "4121", "11", "07:12", "?", "00:02:13", "gunicorn: worker [shop.wsgi]"],
            ],
          };
        },
        stats: (input: api.ContainersStatsInput) => {
          record("docker.containers.stats", input);
          return jsonlCall(server.dockerStats, { samples: server.dockerStats.length, dropped: 0 }, statsPushers);
        },
        exec: (input: api.ContainersExecInput) => {
          record("docker.containers.exec", input);
          const encoder = new TextEncoder();
          const queue: Uint8Array[] = [];
          let wake: (() => void) | null = null;
          let resolve!: (v: api.ContainersExecSummary) => void;
          let reject!: (e: unknown) => void;
          const result = new Promise<api.ContainersExecSummary>((res, rej) => {
            resolve = res;
            reject = rej;
          });
          result.catch(() => {});
          let done = false;
          const out = (text: string) => {
            queue.push(Uint8Array.of(1, ...encoder.encode(text)));
            wake?.();
          };
          const exec = {
            input: "",
            resizes: [] as { cols: number; rows: number }[],
            output: out,
            exit(code: number) {
              done = true;
              server.dockerExec = null;
              wake?.();
              setTimeout(() => resolve({ exitCode: code }), 0);
            },
          };
          server.dockerExec = exec;
          out("$ ");
          return {
            result,
            cancel() {
              done = true;
              server.dockerExec = null;
              reject(new RpcError("Cancelled", "cancelled", { local: true }));
              wake?.();
            },
            async *chunks() {
              for (;;) {
                const next = queue.shift();
                if (next) {
                  yield next;
                  continue;
                }
                if (done) return;
                await new Promise<void>((r) => (wake = r));
                wake = null;
              }
            },
          } as unknown as StreamCall<api.ContainersExecSummary, Uint8Array>;
        },
        logs: (input: api.ContainersLogsInput) => {
          record("docker.containers.logs", input);
          const row = server.dockerContainers.find((r) => r.name === input.id || r.id === input.id);
          const lines = server.dockerLogs.get(input.id) ?? [];
          const tail = input.tail === null || input.tail === undefined ? lines : lines.slice(-input.tail);
          const since = input.since ?? null;
          const shown = since !== null && since.includes("T") ? tail.filter((l) => l.ts >= since) : tail;
          const follow = input.follow && server.dockerFollow.has(input.id);
          const pushers = server.dockerPush.logs.get(input.id) ?? [];
          server.dockerPush.logs.set(input.id, pushers);
          return jsonlCall(shown, { lines: shown.length, tty: row?.name === "tty", endReason: "end" }, follow ? pushers : undefined);
        },
      },
      events: (input: api.DockerEventsInput) => {
        record("docker.events", input);
        return jsonlCall([], {}, server.dockerPush.events);
      },
      compose: {
        projects: async (input: api.DockerConnIdInput) => {
          record("docker.compose.projects", input);
          dockerHandle(input.connId);
          return [];
        },
      },
    },
    messaging: {
      filter: {
        check: async (input: api.FilterCheckInput) => {
          record("messaging.filter.check", input);
          return { ok: true, errors: [] };
        },
      },
      encode: async (input: api.EncodeInput) => {
        record("messaging.encode", input);
        return { bytes: btoa(input.payload.text), size: input.payload.text.length };
      },
      schemas: {
        inspect: async (input: api.InspectInput) => {
          record("messaging.schemas.inspect", input);
          return { type: "jsonschema", messageTypes: [], jsonSchema: {}, example: "{}", text: "", errors: [] };
        },
      },
    },
    $close: () => {},
  } as unknown as MightyClient;

  const services: Services = { client, storage: browserStorage(storage, browser), decoder: inThreadArrowDecoder(), progress: new ProgressBus() };
  return {
    services,
    server,
    storage,
    /** The page's own browser records (IndexedDB), apart from the server's profiles. */
    browser,
    /** Stores an SSH host on the (fake) server; its id, for a Docker profile's `sshHostId`. */
    storeSshHost(name: string, fields: api.SshHostFields, secrets: Record<string, string> = {}): string {
      const id = ulid();
      server.sshHosts.set(id, { view: { id, name, fields, owner: { kind: "personal" }, etag: "1", createdAt: "", updatedAt: "", createdBy: "human:account:test", updatedBy: "human:account:test", access: "owner", secrets: [], usedBy: [], usedByHidden: 0 }, secrets });
      return id;
    },
    /** Stores a profile on the (fake) server; its id, for `<tool>.connect { profileId }`. */
    async storeProfile(tool: string, name: string, fields: Record<string, unknown>, secrets: Record<string, string> = {}): Promise<string> {
      const id = ulid();
      await storage.putProfile({ id, tool, version: 1, name, createdAt: "", updatedAt: "", fields, secrets, extras: {} });
      return id;
    },
    /** Pushes samples to the open `docker.containers.stats` streams. */
    pushStats(samples: object[]) {
      for (const push of [...statsPushers]) push(samples);
    },
    /** Pushes an event to the page's subscription. */
    emit(event: api.AppEvent) {
      subscriber?.push(event);
    },
    /** The server goes away: the subscription fails, the handles are released. */
    drop() {
      server.down = true;
      server.handles.clear();
      subscriber?.fail(unavailable());
      subscriber = null;
    },
    restore() {
      server.down = false;
    },
    /** The session ends (idle, revoked, restart): the subscription fails with Unauthenticated. */
    endSession() {
      server.signedOut = true;
      server.handles.clear();
      subscriber?.fail(new RpcError("Unauthenticated", "the session ended", { correlation_id: "corr-ended" }));
      subscriber = null;
    },
    /** Someone signed in again (the person, or `as` another one) at the other tab. */
    signInAgain(as?: Partial<api.Me>) {
      server.signedOut = false;
      server.me = { ...server.me, ...as };
    },
  };
}

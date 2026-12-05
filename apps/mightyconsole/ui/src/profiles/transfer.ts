// Export and import of profiles (Mightyconsole spec §4.3).
//
// Export writes `mightyconsole-profiles-<date>.json` with one profile, the selected ones or all;
// secrets are left out unless the user ticks "Include secrets". Import reads such a file,
// validates `format`, migrates each record, and lists every profile with what will happen; when
// the id or the name already exists the user chooses Replace, Keep both (a new id, the name
// suffixed " (2)") or Skip. A record of an unknown tool, or newer than the app knows, is listed
// and skipped with the reason. Nothing is written until the user presses Import.
import type { HopInput, LineInput, LineView, ProxyFields, ProxyView, RouteKind, RouteView, SshHostFields, SshHostView } from "@/gen/api";
import { hopsOf } from "./routes";
import { draftOfLine, lineInput } from "./tree";
import type { ProfileSchema } from "@/tools/types";
import { migrateRecord } from "./migrate";
import { type ProfileRecord, freeName, isRecord, ulid } from "./record";

export const EXPORT_FORMAT = "mightyconsole.profiles";
export const EXPORT_FORMAT_VERSION = 1;

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  exportedAt: string;
  app: string;
  includesSecrets: boolean;
  profiles: ProfileRecord[];
  /** The SSH hosts the profiles and their routes name (DOC-23 §8.1, TSK-144): never their secrets. */
  sshHosts?: ExportedHost[];
  /** The routes the profiles connect through (TSK-117): their hops, never a secret variable's value. */
  routes?: ExportedRoute[];
  /** The proxies those routes pass, never their passwords. */
  proxies?: ExportedProxy[];
}

/** A route in an export file: its hops name the file's proxies and SSH hosts by their ids. */
export interface ExportedRoute {
  id: string;
  name: string;
  kind: RouteKind;
  hops: HopInput[];
}

/** A proxy in an export file: its settings, never its password. */
export interface ExportedProxy {
  id: string;
  name: string;
  fields: ProxyFields;
  /** Its Reached from (DOC-29), naming the file's ids; never a secret variable's value. */
  line?: LineInput;
}

/** An SSH host in an export file: its settings, never a secret. */
export interface ExportedHost {
  id: string;
  name: string;
  fields: SshHostFields;
  line?: LineInput;
}

export function exportFile(
  records: readonly ProfileRecord[],
  options: { includeSecrets: boolean; app: string; now?: Date; hosts?: readonly SshHostView[]; routes?: readonly RouteView[]; proxies?: readonly ProxyView[] },
): ExportFile {
  const now = options.now ?? new Date();
  const routeIds = new Set(records.map((r) => r.fields["routeId"]).filter((id): id is string => typeof id === "string" && id !== ""));
  const routes = (options.routes ?? [])
    .filter((r) => routeIds.has(r.id))
    .map((r): ExportedRoute => ({ id: r.id, name: r.name, kind: r.kind, hops: hopsOf(r).map(withoutSecretValues) }));
  const named = new Set(records.map((r) => r.fields["sshHostId"]).filter((id): id is string => typeof id === "string" && id !== ""));
  const proxyIds = new Set<string>();
  for (const r of routes)
    for (const h of r.hops) {
      if (h.kind === "proxy") proxyIds.add(h.proxyId);
      if (h.kind === "ssh" || h.kind === "sshCommand") named.add(h.sshHostId);
    }
  // Each connection's chain: what it is reached from, and what that is reached from.
  const above: (LineView | undefined)[] = records.map((r) => r.line);
  for (const id of named) above.push(options.hosts?.find((h) => h.id === id)?.line);
  for (const id of proxyIds) above.push(options.proxies?.find((p) => p.id === id)?.line);
  for (let i = 0; i < above.length; i++) {
    const from = above[i]?.from;
    if (from?.kind === "sshHost" && !named.has(from.id)) {
      named.add(from.id);
      above.push(options.hosts?.find((h) => h.id === from.id)?.line);
    } else if (from?.kind === "proxy" && !proxyIds.has(from.id)) {
      proxyIds.add(from.id);
      above.push(options.proxies?.find((p) => p.id === from.id)?.line);
    }
  }
  const lineOf = (line: LineView | undefined) => (line ? { line: importedLine(line, new Map()) } : {});
  const hosts = (options.hosts ?? []).filter((h) => named.has(h.id)).map((h): ExportedHost => ({ id: h.id, name: h.name, fields: structuredClone(h.fields), ...lineOf(h.line) }));
  const proxies = (options.proxies ?? []).filter((p) => proxyIds.has(p.id)).map((p): ExportedProxy => ({ id: p.id, name: p.name, fields: structuredClone(p.fields), ...lineOf(p.line) }));
  return {
    ...(hosts.length > 0 ? { sshHosts: hosts } : {}),
    ...(routes.length > 0 ? { routes } : {}),
    ...(proxies.length > 0 ? { proxies } : {}),
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: now.toISOString(),
    app: options.app,
    includesSecrets: options.includeSecrets,
    profiles: records.map((r) => ({ ...structuredClone(r), secrets: options.includeSecrets ? structuredClone(r.secrets) : {} })),
  };
}

export function exportFileName(now: Date = new Date()): string {
  return `mightyconsole-profiles-${now.toISOString().slice(0, 10)}.json`;
}

export type ImportChoice = "replace" | "keepBoth" | "skip";

export interface ImportRow {
  /** The record as it will be written (migrated), or as read when skipped. */
  record: ProfileRecord;
  /** The stored profile with the same id, or else the same name, in the same tool. */
  conflict: ProfileRecord | null;
  /** Why the row cannot be imported, when it cannot. */
  skipReason: SkipReason | null;
  choice: ImportChoice;
}

export interface ImportPlan {
  includesSecrets: boolean;
  rows: ImportRow[];
  /** The SSH hosts the file carries, imported before the profiles that name them. */
  hosts: ExportedHost[];
  /** The routes and proxies it carries (TSK-117): proxies and hosts first, then routes, then profiles. */
  routes: ExportedRoute[];
  proxies: ExportedProxy[];
}

/** Why a file is not a profiles export, as a code the import dialog words. */
export class ImportError extends Error {
  constructor(readonly code: "notJson" | "notExport" | "newer" | "noProfiles") {
    super(code);
  }
}

/** Why a record of the file is skipped. `message` is the migration's own, verbatim. */
export type SkipReason =
  | { code: "invalid" }
  | { code: "unknownTool"; tool: string }
  | { code: "newer"; version: number }
  | { code: "migrate"; message: string };

/** Parses and plans an import against the stored profiles. Writes nothing. */
export function planImport(text: string, stored: readonly ProfileRecord[], schemas: (tool: string) => ProfileSchema | undefined): ImportPlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ImportError("notJson");
  }
  const file = parsed as Partial<ExportFile> | null;
  if (typeof file !== "object" || file === null || file.format !== EXPORT_FORMAT) throw new ImportError("notExport");
  if (typeof file.formatVersion !== "number" || file.formatVersion > EXPORT_FORMAT_VERSION) throw new ImportError("newer");
  if (!Array.isArray(file.profiles)) throw new ImportError("noProfiles");
  const rows: ImportRow[] = file.profiles.map((raw: unknown): ImportRow => {
    if (!isRecord(raw)) {
      const name = typeof (raw as { name?: unknown })?.name === "string" ? (raw as { name: string }).name : "(unnamed)";
      return skipped(placeholder(name), { code: "invalid" });
    }
    const schema = schemas(raw.tool);
    if (!schema) return skipped(raw, { code: "unknownTool", tool: raw.tool });
    if (raw.version > schema.version) return skipped(raw, { code: "newer", version: raw.version });
    let record: ProfileRecord;
    try {
      record = migrateRecord(raw, schema);
    } catch (e) {
      return skipped(raw, { code: "migrate", message: e instanceof Error ? e.message : String(e) });
    }
    const conflict = stored.find((s) => s.id === record.id) ?? stored.find((s) => s.tool === record.tool && s.name === record.name) ?? null;
    return { record, conflict, skipReason: null, choice: conflict ? "keepBoth" : "replace" };
  });
  const hosts = (Array.isArray(file.sshHosts) ? file.sshHosts : []).filter(
    (h): h is ExportedHost => typeof h === "object" && h !== null && typeof h.id === "string" && typeof h.name === "string" && typeof h.fields === "object" && h.fields !== null && typeof h.fields.host === "string" && typeof h.fields.username === "string",
  );
  const routes = (Array.isArray(file.routes) ? file.routes : []).filter(
    (r): r is ExportedRoute => typeof r === "object" && r !== null && typeof r.id === "string" && typeof r.name === "string" && (r.kind === "path" || r.kind === "system") && Array.isArray(r.hops),
  );
  const proxies = (Array.isArray(file.proxies) ? file.proxies : []).filter(
    (p): p is ExportedProxy => typeof p === "object" && p !== null && typeof p.id === "string" && typeof p.name === "string" && typeof p.fields === "object" && p.fields !== null && typeof p.fields.host === "string",
  );
  return { includesSecrets: file.includesSecrets === true, rows, hosts, routes, proxies };
}

/** A hop as an export file keeps it: a secret variable's value never leaves the server. */
function withoutSecretValues(h: HopInput): HopInput {
  return h.kind === "command" ? { ...h, env: h.env.map((v) => (v.secret ? { name: v.name, secret: true, value: null } : v)) } : h;
}

/** A hop of an imported route with the file's ids replaced by those the import made. */
export function remapHop(h: HopInput, ids: ReadonlyMap<string, string>): HopInput {
  const map = (id: string) => ids.get(id) ?? id;
  switch (h.kind) {
    case "proxy":
      return { ...h, proxyId: map(h.proxyId) };
    case "ssh":
    case "sshCommand":
      return { ...h, sshHostId: map(h.sshHostId) };
    default:
      return h;
  }
}

/**
 * A line of a file as an import sends it: the file's ids replaced by those the import made. A
 * secret variable has no value in a file, so it is left out; its command arrives not confirmed.
 */
export function importedLine(line: LineView | LineInput, ids: ReadonlyMap<string, string>): LineInput {
  const from = line.from && line.from.kind !== "server" ? { ...line.from, id: ids.get(line.from.id) ?? line.from.id } : (line.from ?? null);
  const env = (line.env ?? []).filter((v) => !v.secret).map((v) => ({ name: v.name, secret: false, value: v.value ?? "", set: true }));
  const view: LineView = { from, method: line.method, program: line.program ?? "", args: line.args ?? [], env, cwd: line.cwd ?? "", command: line.command ?? "", needsConfirmation: false, etag: "" };
  return lineInput(draftOfLine(view));
}

/** The file's SSH hosts and proxies, each after the one it is reached from. */
export function parentsFirst(plan: Pick<ImportPlan, "hosts" | "proxies">): ({ kind: "sshHost"; item: ExportedHost } | { kind: "proxy"; item: ExportedProxy })[] {
  const all = [...plan.hosts.map((item) => ({ kind: "sshHost" as const, item })), ...plan.proxies.map((item) => ({ kind: "proxy" as const, item }))];
  const byId = new Map(all.map((x) => [x.item.id, x]));
  const out: typeof all = [];
  const seen = new Set<string>();
  const visit = (x: (typeof all)[number]) => {
    if (seen.has(x.item.id)) return;
    seen.add(x.item.id);
    const from = x.item.line?.from;
    const parent = from && from.kind !== "server" ? byId.get(from.id) : undefined;
    if (parent) visit(parent);
    out.push(x);
  };
  all.forEach(visit);
  return out;
}

function skipped(record: ProfileRecord, reason: SkipReason): ImportRow {
  return { record, conflict: null, skipReason: reason, choice: "skip" };
}

function placeholder(name: string): ProfileRecord {
  return { id: "", tool: "", version: 0, name, createdAt: "", updatedAt: "", fields: {}, secrets: {}, extras: {} };
}

/**
 * The records to write for a plan: Replace keeps the stored profile's id (so its tabs still
 * point at it) and its secrets when the file has none; Keep both gets a new id and a free name.
 */
export function applyImport(plan: ImportPlan, stored: readonly ProfileRecord[], now: Date = new Date()): { writes: ProfileRecord[]; deletes: string[] } {
  const writes: ProfileRecord[] = [];
  const deletes: string[] = [];
  const names = new Map<string, Set<string>>();
  const namesOf = (tool: string) => {
    let set = names.get(tool);
    if (!set) {
      set = new Set(stored.filter((s) => s.tool === tool).map((s) => s.name));
      names.set(tool, set);
    }
    return set;
  };
  for (const row of plan.rows) {
    if (row.skipReason !== null || row.choice === "skip") continue;
    const record = structuredClone(row.record);
    if (row.conflict === null) {
      namesOf(record.tool).add(record.name);
      writes.push(record);
    } else if (row.choice === "replace") {
      const target = row.conflict;
      if (target.id !== record.id) deletes.push(target.id);
      writes.push({
        ...record,
        id: target.id,
        secrets: Object.keys(record.secrets).length > 0 ? record.secrets : target.secrets,
        createdAt: target.createdAt,
        updatedAt: now.toISOString(),
      });
    } else {
      const taken = namesOf(record.tool);
      const name = freeName(record.name, taken);
      taken.add(name);
      writes.push({ ...record, id: ulid(now.getTime()), name, createdAt: now.toISOString(), updatedAt: now.toISOString() });
    }
  }
  return { writes, deletes: deletes.filter((id) => !writes.some((w) => w.id === id)) };
}

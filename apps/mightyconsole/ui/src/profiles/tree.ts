// The connection tree as the screens read it (DOC-29, TSK-213): every SSH host, proxy and
// connection has one line into it, and its path is the walk up to this server. Pure: the server
// keeps the lines and checks every save again (`server/src/profiles/tree.rs`); this module only
// says what to show and what not to offer.
import type { EnvInput, LineInput, LineMethod, LineView, Parent, Thing } from "@/gen/api";

export const thingKey = (t: Thing): string => `${t.kind}/${t.id}`;
export const SERVER_KEY = "server";
export const parentKey = (p: Parent): string => (p.kind === "server" ? SERVER_KEY : `${p.kind}/${p.id}`);

/** The thing a parent is; `null` for this server. */
export const parentThing = (p: Parent): Thing | null => (p.kind === "server" ? null : { kind: p.kind, id: p.id });

export interface TreeNode {
  thing: Thing;
  name: string;
  /** What a picker says of it instead of where it is reached from (a proxy's kind). */
  detail?: string | undefined;
  /** Where it is, as the map says it under the name. */
  address?: string | undefined;
  /** Whose it is (`personal`, `shared`, `workspace:<id>`): a line never joins two owners. */
  owner: string;
  /** Its Reached from; none: the server did not send one (metadata access, or not migrated). */
  line?: LineView | undefined;
}

export type Tree = ReadonlyMap<string, TreeNode>;

export const treeOf = (nodes: readonly TreeNode[]): Tree => new Map(nodes.map((n) => [thingKey(n.thing), n]));

export interface Path {
  /** `unreached`: somewhere up the walk is reached from nothing; `gone`: a parent is not in the tree. */
  status: "ok" | "unreached" | "loop" | "gone";
  /** The things from the one below this server down to the thing itself (as far as the walk got). */
  steps: TreeNode[];
}

export function pathOf(tree: Tree, key: string): Path {
  const steps: TreeNode[] = [];
  const seen = new Set<string>();
  let at: string = key;
  for (;;) {
    if (seen.has(at)) return { status: "loop", steps };
    seen.add(at);
    const node = tree.get(at);
    if (!node) return { status: "gone", steps };
    steps.unshift(node);
    const from = node.line?.from;
    if (!from) return { status: "unreached", steps };
    if (from.kind === "server") return { status: "ok", steps };
    at = parentKey(from);
  }
}

/** The keys of everything reached through `key`, directly or further down. */
export function belowOf(tree: Tree, key: string): string[] {
  const children = new Map<string, string[]>();
  for (const [k, node] of tree) {
    const from = node.line?.from;
    if (!from) continue;
    const p = parentKey(from);
    children.set(p, [...(children.get(p) ?? []), k]);
  }
  const out: string[] = [];
  const seen = new Set([key]);
  const stack = [...(children.get(key) ?? [])];
  for (let at = stack.pop(); at !== undefined; at = stack.pop()) {
    if (seen.has(at)) continue;
    seen.add(at);
    out.push(at);
    stack.push(...(children.get(at) ?? []));
  }
  return out;
}

export const unconfirmed = (line: LineView | undefined): boolean => line !== undefined && line.needsConfirmation && !line.confirmed;

/** The first thing on the path whose command nobody confirmed; nothing below it can connect. */
export function waitingAt(tree: Tree, key: string): TreeNode | undefined {
  return pathOf(tree, key).steps.find((n) => unconfirmed(n.line));
}

export function methodsFrom(from: Parent): LineMethod[] {
  switch (from.kind) {
    case "server":
      return ["tcp", "command", "systemProxy"];
    case "sshHost":
      return ["sshChannel", "sshCommand"];
    case "proxy":
      return ["connect"];
  }
}

/** A local command or the system proxy: they run or read something on the server's machine. */
export const needsHostAccess = (method: LineMethod): boolean => method === "command" || method === "systemProxy";

/** What the thing being edited is, as far as its line is concerned. */
export type Kind = { kind: "sshHost" | "proxy" } | { kind: "connection"; tool: string; fields: Record<string, unknown> };

/**
 * Why the line `from` + `method` cannot go into a thing of this kind, or `null`:
 * `directOnly` (the tool cannot follow a path yet), `socketProxy` (a proxy cannot open a unix
 * socket), `socketMethod` (a socket is local or over an SSH channel).
 */
export function lineRefusal(kind: Kind, from: Parent, method: LineMethod): "directOnly" | "socketProxy" | "socketMethod" | null {
  if (kind.kind !== "connection") return null;
  if (kind.tool === "docker" && kind.fields["transport"] === "socket") {
    if (from.kind === "proxy") return "socketProxy";
    const fits = (from.kind === "server" && method === "tcp") || (from.kind === "sshHost" && method === "sshChannel");
    return fits ? null : "socketMethod";
  }
  if ((kind.tool === "nats" || kind.tool === "echo") && !(from.kind === "server" && method === "tcp")) return "directOnly";
  return null;
}

/** Whether a connection of `tool` can be reached any other way than from this server over TCP. */
export const takesPath = (tool: string): boolean => tool !== "nats" && tool !== "echo";

export interface ParentChoice {
  node: TreeNode;
  /** Choosing it would make a loop. */
  loop: boolean;
}

/** The SSH hosts and proxies of `owner` a thing may be reached from; `key` is absent for a new thing. */
export function parentChoices(tree: Tree, owner: string, key?: string): ParentChoice[] {
  const below = new Set(key ? [key, ...belowOf(tree, key)] : []);
  return [...tree.values()]
    .filter((n) => n.thing.kind !== "connection" && n.owner === owner && thingKey(n.thing) !== key)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((node) => ({ node, loop: below.has(thingKey(node.thing)) }));
}

// ---- the form's draft -----------------------------------------------------------------------------

export interface LineDraft {
  /** `null`: reached from nothing. */
  from: Parent | null;
  method: LineMethod;
  program: string;
  /** One argument a line, no shell. */
  args: string;
  env: EnvInput[];
  cwd: string;
  command: string;
}

/** A new thing's line: this server over TCP. */
export const directDraft = (): LineDraft => ({ from: { kind: "server" }, method: "tcp", program: "", args: "", env: [], cwd: "", command: "" });

export function draftOfLine(line: LineView | undefined): LineDraft {
  if (!line) return directDraft();
  return {
    from: line.from,
    method: line.method,
    program: line.program ?? "",
    args: line.args.join("\n"),
    env: line.env.map((v): EnvInput => (v.secret ? { name: v.name, secret: true, value: null } : { name: v.name, secret: false, value: v.value ?? "" })),
    cwd: line.cwd ?? "",
    command: line.command ?? "",
  };
}

/** The draft with another method; a command method starts with something to edit. */
export function withMethod(d: LineDraft, method: LineMethod): LineDraft {
  if (method === "command" && d.program === "") return { ...d, method, program: "cloudflared", args: "access\nssh\n--hostname\n{host}" };
  if (method === "sshCommand" && d.command === "") return { ...d, method, command: "nc {host} {port}" };
  return { ...d, method };
}

/** The draft with another parent, keeping the method when the new parent has it. */
export function withFrom(d: LineDraft, from: Parent): LineDraft {
  const methods = methodsFrom(from);
  return withMethod({ ...d, from }, methods.includes(d.method) ? d.method : methods[0]!);
}

const argLines = (args: string) => args.split("\n").filter((l) => l !== "");

export function lineInput(d: LineDraft): LineInput {
  const command = d.method === "command";
  return {
    from: d.from,
    method: d.method,
    program: command ? d.program.trim() : null,
    args: command ? argLines(d.args) : null,
    env: command ? d.env : null,
    cwd: command && d.cwd.trim() !== "" ? d.cwd.trim() : null,
    command: d.method === "sshCommand" ? d.command.trim() : null,
  };
}

/** Whether saving the draft takes another way than the stored line (a thing without one was Direct). */
export function changesWay(line: LineView | undefined, d: LineDraft): boolean {
  const before = draftOfLine(line);
  if ((before.from ? parentKey(before.from) : "") !== (d.from ? parentKey(d.from) : "") || before.method !== d.method) return true;
  if (d.method === "sshCommand") return before.command !== d.command.trim();
  if (d.method !== "command") return false;
  const env = (e: EnvInput[]) => JSON.stringify(e.map((v) => [v.name, v.secret, v.value ?? null]));
  return before.program !== d.program.trim() || argLines(before.args).join("\n") !== argLines(d.args).join("\n") || before.cwd !== d.cwd.trim() || env(before.env) !== env(d.env);
}

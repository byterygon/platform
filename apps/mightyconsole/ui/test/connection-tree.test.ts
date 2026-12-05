import { describe, expect, it } from "vitest";
import type { LineView, Parent, SshHostView, Thing } from "@/gen/api";
import type { ProfileRecord } from "@/profiles/record";
import { exportFile, parentsFirst } from "@/profiles/transfer";
import { belowOf, changesWay, draftOfLine, lineInput, lineRefusal, parentChoices, pathOf, treeOf, waitingAt, withFrom } from "@/profiles/tree";

const line = (from: Parent | null, extra: Partial<LineView> = {}): LineView => ({ from, method: from?.kind === "sshHost" ? "sshChannel" : "tcp", args: [], env: [], needsConfirmation: false, etag: "1", ...extra });
const host = (id: string, from: Parent | null, extra?: Partial<LineView>, owner = "personal") => ({ thing: { kind: "sshHost", id } as Thing, name: id, owner, line: line(from, extra) });
const server: Parent = { kind: "server" };
const via = (id: string): Parent => ({ kind: "sshHost", id });

const tree = treeOf([
  host("b", server),
  host("c", via("b"), { method: "sshCommand", command: "ssh -W {host}:{port} c", needsConfirmation: true }),
  host("other", server, undefined, "shared"),
  host("lost", null),
  { thing: { kind: "connection", id: "n" }, name: "n", owner: "personal", line: line(via("c")) },
]);

describe("the connection tree", () => {
  it("walks a path from this server down, and says what is unreached, gone or looping", () => {
    expect(pathOf(tree, "connection/n")).toMatchObject({ status: "ok", steps: [{ name: "b" }, { name: "c" }, { name: "n" }] });
    expect(pathOf(tree, "sshHost/lost").status).toBe("unreached");
    expect(pathOf(treeOf([host("x", via("y"))]), "sshHost/x").status).toBe("gone");
    expect(pathOf(treeOf([host("x", via("y")), host("y", via("x"))]), "sshHost/x").status).toBe("loop");
  });

  it("lists what hangs below and what waits for a confirmation", () => {
    expect(belowOf(tree, "sshHost/b").sort()).toEqual(["connection/n", "sshHost/c"]);
    expect(waitingAt(tree, "connection/n")?.name).toBe("c");
    expect(waitingAt(tree, "sshHost/b")).toBeUndefined();
  });

  it("offers only the same owner's hosts and proxies, and marks the ones that would loop", () => {
    expect(parentChoices(tree, "personal", "sshHost/b").map((c) => [c.node.name, c.loop])).toEqual([["c", true], ["lost", false]]);
  });

  it("refuses what the server refuses", () => {
    const socket = { kind: "connection", tool: "docker", fields: { transport: "socket" } } as const;
    expect(lineRefusal(socket, { kind: "proxy", id: "p" }, "connect")).toBe("socketProxy");
    expect(lineRefusal(socket, via("b"), "sshCommand")).toBe("socketMethod");
    expect(lineRefusal(socket, via("b"), "sshChannel")).toBeNull();
    expect(lineRefusal({ kind: "connection", tool: "nats", fields: {} }, via("b"), "sshChannel")).toBe("directOnly");
    expect(lineRefusal({ kind: "sshHost" }, server, "command")).toBeNull();
  });

  it("sends only the fields of its method, and knows when the way changes", () => {
    const stored = tree.get("sshHost/c")!.line;
    const draft = draftOfLine(stored);
    expect(changesWay(stored, draft)).toBe(false);
    expect(changesWay(stored, { ...draft, command: "nc {host} {port}" })).toBe(true);
    const moved = withFrom(draft, { kind: "proxy", id: "p" });
    expect(changesWay(stored, moved)).toBe(true);
    expect(lineInput(moved)).toEqual({ from: { kind: "proxy", id: "p" }, method: "connect", program: null, args: null, env: null, cwd: null, command: null });
    expect(changesWay(undefined, draftOfLine(undefined))).toBe(false);
  });
});

describe("export and import", () => {
  it("a file carries each connection's whole chain, parents first, never a secret variable", () => {
    const view = (id: string, from: Parent, over: Partial<LineView> = {}) => ({ id, name: id, fields: { host: id, username: "u" }, line: line(from, over) }) as unknown as SshHostView;
    const secret = { name: "TOKEN", secret: true, set: true };
    const record = { id: "n", tool: "temporal", name: "n", fields: {}, secrets: {}, extras: {}, line: line(via("c")) } as unknown as ProfileRecord;
    const file = exportFile([record], { includeSecrets: false, app: "x", hosts: [view("c", via("b"), { method: "sshCommand", command: "x" }), view("b", server, { method: "command", program: "p", env: [secret] }), view("unused", server)] });
    expect(file.sshHosts?.map((h) => h.id).sort()).toEqual(["b", "c"]);
    expect(JSON.stringify(file.sshHosts)).not.toContain("TOKEN");
    expect(parentsFirst({ hosts: file.sshHosts!, proxies: [] }).map((x) => x.item.id)).toEqual(["b", "c"]);
  });
});

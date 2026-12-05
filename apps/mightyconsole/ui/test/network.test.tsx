// The connection tree's screens (DOC-29, TSK-213; mockup connection-tree): Settings → Network (a
// thing's Reached from edited in place, the impact check, a connection's password going with its
// way, reading a command, delete refused while something hangs below) and the field itself.
import { afterEach, describe, expect, test } from "vitest";
import { NetworkSection } from "@/app/network/NetworkSection";
import type { MightyClient } from "@/app/client";
import { ErrorState } from "@/app/states";
import type { LineView, Parent, SshHostView } from "@/gen/api";
import type { ProfileRecord } from "@/profiles/record";
import { resetRoutes } from "@/profiles/routes";
import { resetSshHosts } from "@/profiles/ssh-hosts";
import { axeViolations, byRole, byText, cleanup, click, render, settle, type, useLanguage, waitFor } from "./support/render";

afterEach(() => {
  cleanup();
  resetSshHosts();
  resetRoutes();
  localStorage.clear();
});

const line = (from: Parent | null, over: Partial<LineView> = {}): LineView => ({ from, method: from?.kind === "sshHost" ? "sshChannel" : "tcp", args: [], env: [], needsConfirmation: false, etag: "7", ...over });
const server: Parent = { kind: "server" };
const host = (id: string, name: string, from: Parent, over: Partial<LineView> = {}, createdBy = "human:account:test"): SshHostView => ({ id, name, fields: { host: `${name}.internal`, port: 22, username: "ops", auth: "agent", keepaliveSec: null, hostKey: null }, owner: { kind: "personal" }, etag: "1", createdAt: "", updatedAt: "", createdBy, updatedBy: "", access: "owner", secrets: [], usedBy: [], usedByHidden: 0, line: line(from, over) });
const connection: ProfileRecord = { id: "N", tool: "temporal", version: 1, name: "orders", createdAt: "", updatedAt: "", fields: {}, secrets: {}, extras: {}, etag: "3", owner: { kind: "personal" }, access: "owner", storedSecrets: ["password"], line: line({ kind: "sshHost", id: "C" }) };

function setup(hosts: SshHostView[]) {
  const calls: { name: string; input: unknown }[] = [];
  const rec = (name: string, out: (input: never) => unknown) => async (input: never) => {
    calls.push({ name, input });
    return out(input);
  };
  const client = {
    sshHosts: { list: rec("sshHosts.list", () => ({ hosts })), update: rec("sshHosts.update", (i: { id: string }) => ({ host: hosts.find((h) => h.id === i.id), removedSecrets: [] })) },
    routes: { list: rec("routes.list", () => ({ routes: [] })) },
    proxies: { list: rec("proxies.list", () => ({ proxies: [] })) },
    profiles: { update: rec("profiles.update", () => ({})) },
    lines: { impact: rec("lines.impact", () => ({ affected: [{ thing: { kind: "connection", id: "N" }, name: "orders", tool: "temporal" }], hidden: 2, total: 3 })), confirm: rec("lines.confirm", () => ({})) },
  } as unknown as MightyClient;
  render(<NetworkSection client={client} profiles={[connection]} />);
  return { calls, sent: (name: string) => calls.find((c) => c.name === name)?.input };
}

const open = async (name: RegExp) => {
  await waitFor(() => byRole("button", name) !== null, "the node");
  await click(byRole("button", name));
};
const reachFrom = async (option: RegExp) => {
  await click(byRole("combobox", "Reached from"));
  await waitFor(() => byRole("option", option) !== null, "the options");
  await click(byRole("option", option));
};

describe("Settings → Network", () => {
  test("a change above others lists what it reaches and saves with what was seen", async () => {
    const { sent } = setup([host("B", "jump-b", server), host("C", "host-c", { kind: "sshHost", id: "B" })]);
    await open(/^host-c/);
    await reachFrom(/This server/);
    await click(byRole("button", "Save"));
    await waitFor(() => byText("Change how host-c is reached?") !== null, "the impact check");
    expect(byText("and 2 more you cannot see")).not.toBeNull();
    expect(sent("sshHosts.update")).toBeUndefined();
    expect(await axeViolations()).toEqual([]);
    await click(byRole("button", "Change for all"));
    await waitFor(() => sent("sshHosts.update") !== undefined, "the save");
    expect(sent("sshHosts.update")).toMatchObject({ id: "C", impactSeen: 3, line: { from: { kind: "server" }, method: "tcp" } });
  });

  test("a connection's own way takes its password, which can be set in the same step", async () => {
    const { sent } = setup([host("C", "host-c", server)]);
    await open(/^orders/);
    await reachFrom(/This server/);
    await click(byRole("button", "Save"));
    await waitFor(() => byText("Change how orders is reached?") !== null, "the question");
    await type(document.querySelector<HTMLInputElement>('input[type="password"]')!, "s3cret");
    await click(byRole("button", "Move"));
    await waitFor(() => sent("profiles.update") !== undefined, "the save");
    expect(sent("profiles.update")).toMatchObject({ id: "N", etag: "3", secrets: { password: "s3cret" }, line: { from: { kind: "server" } } });
  });

  test("a command is read before it is confirmed, by the etag shown", async () => {
    const { sent } = setup([host("B", "jump-b", server), host("C", "host-c", { kind: "sshHost", id: "B" }, { method: "sshCommand", command: "nc {host} {port}", needsConfirmation: true })]);
    await open(/^host-c/);
    expect((byRole("button", /Test/) as HTMLButtonElement).disabled).toBe(true);
    await click(byRole("button", "Read and confirm…"));
    await waitFor(() => byText("nc host-c.internal 22") !== null, "the command, filled in");
    await click(byRole("button", "Confirm"));
    await waitFor(() => sent("lines.confirm") !== undefined, "the confirmation");
    expect(sent("lines.confirm")).toEqual({ thing: { kind: "sshHost", id: "C" }, etag: "7" });
  });

  test("a thing with something below it is not deleted; the copies of the migration are told once", async () => {
    setup([host("B", "jump-b", server), host("C", "host-c", { kind: "sshHost", id: "B" }, {}, "system:migration")]);
    await waitFor(() => byText("Routes are now lines on this map") !== null, "the notice");
    await click(byRole("button", "Dismiss"));
    expect(byText("Routes are now lines on this map")).toBeNull();
    await open(/^jump-b/);
    await click(byRole("button", "Delete"));
    await waitFor(() => byText("jump-b cannot be deleted") !== null, "the refusal");
    expect(byText("2 things are reached from it. Give them another Reached from, or delete them first.")).not.toBeNull();
  });

  test("in Vietnamese and in the pseudo-language", async () => {
    await useLanguage("vi");
    setup([host("C", "host-c", server)]);
    await open(/^host-c/);
    await settle();
    expect(byText("Truy cập từ")).not.toBeNull();
    cleanup();
    await useLanguage("pseudo");
    setup([host("C", "host-c", server)]);
    await settle();
    expect(byText("Reached from")).toBeNull();
    expect(byRole("button", "SSH host")).toBeNull();
    await useLanguage("en");
  });
});

describe("a failing hop", () => {
  test("the path names the machine and marks the step that failed", async () => {
    render(<ErrorState error={{ title: "Connect failed", description: "No route to host", hop: { index: 0, kind: "sshCommand", label: "host-c" } }} path={[{ name: "jump-b", method: "tcp" }, { name: "host-c", method: "sshCommand" }, { name: "orders", method: "sshChannel" }]} />);
    await settle();
    expect(document.querySelector('[data-testid="error-path"]')?.textContent).toContain("Through jump-b");
    expect(document.querySelector('[data-state="failed"]')?.textContent).toBe("host-c");
  });
});

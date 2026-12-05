// Workspaces in the UI (DOC-27 §3.4, §3.7; TSK-168 batch 3b, mockup docs/mockups/mightyconsole/
// workspaces): the sidebar's sections and each person's folders, the Workspace settings dialog for a
// workspace admin, a tenant administrator and someone with only an assignment, the owner choice,
// Move to…, the owner filter of Settings → SSH hosts, and the area in Vietnamese and pseudo.
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AccessProvider } from "@/app/access-ui";
import type { MightyClient, Services } from "@/app/client";
import { ServicesContext } from "@/app/client";
import { OwnerMoveDialog } from "@/app/dialogs/OwnerMoveDialog";
import { ConnectionList } from "@/app/sidebar/ConnectionList";
import { HostsSection } from "@/app/ssh-hosts/HostsSection";
import { addFolder, fileProfile, folderNameProblem, paneSections, renameFolder, resetFolders } from "@/app/workspaces/folders";
import { creatableOwners, ownerKey, ownerWire } from "@/app/workspaces/owners";
import { WorkspaceSettingsDialog, openWorkspaceSettings, useOpenWorkspace } from "@/app/workspaces/WorkspaceSettingsDialog";
import type { Folder, Me, PermissionGrant, SshHostView, WorkspaceView } from "@/gen/api";
import type { ProfileRecord } from "@/profiles/record";
import { resetRoutes } from "@/profiles/routes";
import { resetSshHosts } from "@/profiles/ssh-hosts";
import { echoTool } from "@/tools/echo";
import { DATA, leftovers } from "./support/pseudo";
import { act, axeViolations, byRole, byText, cleanup, click, render, type as typeText, useLanguage, waitFor } from "./support/render";

afterEach(() => {
  cleanup();
  resetFolders();
  resetSshHosts();
  resetRoutes();
  openWorkspaceSettings(null);
});
beforeEach(() => vi.useRealTimers());

const grant = (perm: string): PermissionGrant => ({ perm, everywhere: true, scope: [] });
const meOf = (over: Partial<Me> = {}): Me => ({
  user: "human:account:01B",
  session: "ls_1",
  method: "password",
  account: true,
  username: "bob",
  displayName: "Bob Nguyen",
  totp: false,
  mustChangePassword: false,
  mustEnrolTotp: false,
  idleExpiresMs: 0,
  absoluteExpiresMs: 0,
  email: null,
  tenant: "default",
  roles: [],
  permissions: [grant("profiles.personal"), grant("echo.read")],
  locale: null,
  groups: [],
  workspaces: [
    { id: "W1", name: "payments", admin: true, roles: [], permissions: [] },
    { id: "W2", name: "support", admin: false, roles: [], permissions: [] },
  ],
  ...over,
});
const rec = (id: string, name: string, owner: NonNullable<ProfileRecord["owner"]>, over: Partial<ProfileRecord> = {}): ProfileRecord => ({ id, tool: "echo", version: 1, name, createdAt: "", updatedAt: "", fields: {}, secrets: {}, extras: {}, owner, access: "owner", ...over });
const PROFILES = [rec("P1", "lab-echo", { kind: "personal" }), rec("P2", "pay-echo", { kind: "workspace", id: "W1" }), rec("P3", "support-echo", { kind: "workspace", id: "W2" }, { access: "use" }), rec("P4", "team-echo", { kind: "shared" }, { access: "use" })];

/** A client with only what these screens call; each call is recorded. */
function fakeClient(view: WorkspaceView | null = null) {
  const calls: { name: string; input: unknown }[] = [];
  const rec = (name: string, out: (input: never) => unknown) => async (input: never) => {
    calls.push({ name, input });
    return out(input);
  };
  let current = view;
  const client = {
    app: { preferences: { set: rec("app.preferences.set", () => ({})) } },
    workspaces: {
      get: rec("workspaces.get", () => current),
      update: rec("workspaces.update", (i: { description: string }) => (current = { ...current!, description: i.description })),
      setAdmins: rec("workspaces.setAdmins", (i: { admins: string[] }) => (current = { ...current!, admins: current!.admins.filter((a) => i.admins.includes(a.id)) })),
      directory: rec("workspaces.directory", (i: { query: string }) =>
        i.query === "human:account:01C" ? { people: [{ id: "human:account:01C", displayName: "Carol Diaz" }], groups: [] } : i.query.startsWith("ha") ? { people: [{ id: "human:account:01H", displayName: "Hana Sato" }], groups: [{ group: "local:hackers" }] } : { people: [], groups: [] },
      ),
      assignments: { set: rec("workspaces.assignments.set", (i: { assignments: WorkspaceView["assignments"] }) => (current = { ...current!, assignments: i.assignments, etag: current!.etag + 1 })) },
    },
    admin: {
      roles: { list: rec("admin.roles.list", () => ({ roles: [{ id: "viewer", permissions: ["echo.read"] }, { id: "operator", permissions: ["echo.read", "echo.write"] }, { id: "admin", permissions: ["admin.roles.write"] }, { id: "maintainer", permissions: ["echo.read"] }] })) },
      workspaces: { update: rec("admin.workspaces.update", (i: { name: string }) => (current = { ...current!, name: i.name })), delete: rec("admin.workspaces.delete", () => ({})) },
    },
    profiles: { move: rec("profiles.move", () => ({})) },
    sshHosts: { move: rec("sshHosts.move", () => ({})), list: rec("sshHosts.list", () => ({ hosts: [] })) },
    routes: { move: rec("routes.move", () => ({})), list: rec("routes.list", () => ({ routes: [] })) },
    proxies: { list: rec("proxies.list", () => ({ proxies: [] })) },
  } as unknown as MightyClient;
  return { client, calls };
}

const VIEW: WorkspaceView = {
  id: "W1",
  name: "payments",
  description: "Payment streams.",
  admins: [{ id: "human:account:01B", displayName: "Bob Nguyen", sinceMs: Date.parse("2026-11-28T10:00:00Z"), by: { id: "human:account:01A", displayName: "Alice Martin" } }],
  assignments: [
    { who: "group:local:payments-dev", role: "viewer", where: "workspace", givenBy: { id: "human:account:01B", displayName: "Bob Nguyen" }, givenMs: Date.parse("2026-11-29T09:00:00Z") },
    { who: "user:human:account:01C", role: "operator", where: "profile:P2" },
  ],
  etag: 7,
  admin: true,
  createdMs: Date.parse("2026-11-28T10:00:00Z"),
  createdBy: "human:account:01B",
  updatedMs: 0,
  connections: { profiles: 1, sshHosts: 0, routes: 0 },
};

describe("owners and folders (the model)", () => {
  test("owner keys and what a person may create", () => {
    expect(ownerKey({ kind: "workspace", id: "W1" })).toBe("workspace:W1");
    expect(ownerKey(undefined)).toBe("personal");
    expect(ownerWire("workspace:W1")).toEqual({ kind: "workspace", id: "W1" });
    expect(ownerWire("shared")).toEqual({ kind: "shared" });
    // Personal, each workspace they run (not one they are only assigned in), Shared with profiles.manage.
    expect(creatableOwners(meOf())).toEqual(["personal", "workspace:W1"]);
    expect(creatableOwners(meOf({ permissions: [grant("profiles.personal"), grant("profiles.manage")] }))).toEqual(["personal", "workspace:W1", "shared"]);
  });

  test("sections in order, folders inside their own section, a moved profile loose in its new one", () => {
    let list: Folder[] = addFolder([], "echo", "workspace:W1", " On call ", ["P2"]);
    list = addFolder(list, "echo", "personal", "Experiments");
    list = fileProfile(list, "P1", list[1]!);
    // A folder still naming a profile that moved to another owner: the profile shows loose.
    list = [...list, { name: "Old", tool: "echo", section: "shared", profiles: ["P1"] }];
    const sections = paneSections(PROFILES, list, "echo", (k) => k);
    expect(sections.map((s) => s.key)).toEqual(["personal", "workspace:W1", "workspace:W2", "shared"]);
    expect(sections[0]!.folders[0]!.profiles.map((p) => p.id)).toEqual(["P1"]);
    expect(sections[1]!.folders[0]!.folder.name).toBe("On call");
    expect(sections[3]!.loose.map((p) => p.id)).toEqual(["P4"]);
    expect(folderNameProblem(list, "echo", "personal", "experiments")).toBe("taken");
    expect(folderNameProblem(list, "echo", "shared", "experiments")).toBeNull();
    expect(folderNameProblem(list, "echo", "personal", "x".repeat(65))).toBe("long");
    expect(folderNameProblem(list, "echo", "personal", "  ")).toBe("empty");
    expect(renameFolder(list, list[0]!, "On call (EU)")[0]!.name).toBe("On call (EU)");
    // Out of every folder.
    expect(fileProfile(list, "P2", null)[0]!.profiles).toEqual([]);
  });
});

function Opened() {
  return <span data-testid="opened">{useOpenWorkspace() ?? ""}</span>;
}

function Pane({ me = meOf(), client }: { me?: Me; client: MightyClient }) {
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <AccessProvider value={{ me, admins: null, openMyAccess: () => undefined }}>
      <ServicesContext value={{ client } as Services}>
        <Opened />
        <ConnectionList
          tool={echoTool}
          profiles={PROFILES}
          recordStates={{}}
          conns={{}}
          selected={selected}
          onSelect={setSelected}
          onConnect={async () => true}
          onDisconnect={() => undefined}
          onOpenResource={() => undefined}
          onAdd={() => undefined}
          onImport={() => undefined}
          onEdit={() => undefined}
          onDuplicate={() => undefined}
          onExport={() => undefined}
          onDelete={() => undefined}
          onUpdateProfile={async () => undefined}
        />
      </ServicesContext>
    </AccessProvider>
  );
}

const rows = () => [...document.querySelectorAll<HTMLElement>("[role=treeitem]")].map((n) => n.textContent ?? "");

describe("the sidebar", () => {
  test("Personal, each workspace, Shared; the gear for a workspace's admin, the info button for the assigned", async () => {
    const { client } = fakeClient();
    render(<Pane client={client} />);
    await waitFor(() => rows().length === 8, "the rows");
    expect(rows()[0]).toContain("Personal");
    expect(rows()[1]).toContain("lab-echo");
    expect(rows()[2]).toContain("payments");
    expect(rows()[3]).toContain("pay-echo");
    expect(rows()[4]).toContain("support");
    expect(rows()[6]).toContain("Shared");
    expect(byRole("button", "support settings")).toBeNull();
    expect(byRole("button", "About support")).not.toBeNull();
    await click(byRole("button", "payments settings"));
    expect(document.querySelector('[data-testid="opened"]')?.textContent).toBe("W1");
    expect(await axeViolations()).toEqual([]);
  });

  test("a new folder is the person's own: kept on the account, shown in its section", async () => {
    const { client, calls } = fakeClient();
    render(<Pane client={client} />);
    await waitFor(() => rows().length === 8, "the rows");
    await click(byRole("button", "New folder in Personal"));
    await waitFor(() => byRole("button", "Create") !== null, "the folder dialog");
    const input = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
    await typeText(input, "Experiments");
    await click(byRole("button", "Create"));
    await waitFor(() => calls.some((c) => c.name === "app.preferences.set"), "the save");
    expect(calls.find((c) => c.name === "app.preferences.set")!.input).toEqual({ folders: [{ name: "Experiments", tool: "echo", section: "personal", profiles: [] }] });
    await waitFor(() => rows().some((r) => r.startsWith("Experiments")), "the folder row");
    expect(rows()[1]).toContain("Experiments");
  });

  test("folders from the account file their connections; one outside its section is loose", async () => {
    const { client } = fakeClient();
    render(<Pane client={client} me={meOf({ folders: [{ name: "On call", tool: "echo", section: "workspace:W1", profiles: ["P2", "P1"] }] })} />);
    await waitFor(() => rows().some((r) => r.startsWith("On call")), "the folder");
    const r = rows();
    const at = r.findIndex((x) => x.startsWith("On call"));
    expect(r[at + 1]).toContain("pay-echo");
    // P1 is personal: it stays in Personal, not in payments' folder.
    expect(r[1]).toContain("lab-echo");
  });

  test("the filter keeps a matching connection with its section", async () => {
    const { client } = fakeClient();
    render(<Pane client={client} />);
    await waitFor(() => rows().length === 8, "the rows");
    await typeText(document.querySelector<HTMLInputElement>('input[aria-label="Filter connections"]')!, "pay-echo");
    await waitFor(() => rows().length === 2, "the filtered rows");
    expect(rows()[0]).toContain("payments");
    expect(rows()[1]).toContain("pay-echo");
  });

  test("a workspace section's menu: New folder, Workspace settings, Collapse; a connection's: Move to folder", async () => {
    const { client } = fakeClient();
    render(<Pane client={client} />);
    await waitFor(() => rows().length === 8, "the rows");
    const contextMenu = (label: string) => {
      const row = [...document.querySelectorAll<HTMLElement>("[role=treeitem]")].find((n) => n.textContent?.startsWith(label))!;
      row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    };
    await act(async () => contextMenu("payments"));
    await waitFor(() => byRole("menuitem", "Workspace settings") !== null, "the section's menu");
    expect([...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent)).toEqual(["New folder", "Workspace settings", "Collapse section"]);
    expect(await axeViolations()).toEqual([]);
    await click(byRole("menuitem", "Workspace settings"));
    expect(document.querySelector('[data-testid="opened"]')?.textContent).toBe("W1");
    await act(async () => contextMenu("pay-echo"));
    await waitFor(() => byRole("menuitem", "Move to folder") !== null, "the connection's menu");
  });

  test("the sections in the pseudo-language have no text outside a message", async () => {
    await useLanguage("pseudo");
    const { client } = fakeClient();
    render(<Pane client={client} />);
    await waitFor(() => rows().length === 8, "the rows");
    const tree = document.querySelector<HTMLElement>("[role=tree]")!;
    expect(leftovers(tree, [...DATA, "lab-echo", "pay-echo", "support-echo", "team-echo", "payments", "support", "disconnected"])).toEqual([]);
  });

  test("one section and no folder: the flat list of before", async () => {
    const { client } = fakeClient();
    render(
      <AccessProvider value={{ me: meOf({ workspaces: [] }), admins: null, openMyAccess: () => undefined }}>
        <ConnectionList tool={echoTool} profiles={[PROFILES[0]!]} recordStates={{}} conns={{}} selected={null} onSelect={() => undefined} onConnect={async () => true} onDisconnect={() => undefined} onOpenResource={() => undefined} onAdd={() => undefined} onImport={() => undefined} onEdit={() => undefined} onDuplicate={() => undefined} onExport={() => undefined} onDelete={() => undefined} onUpdateProfile={async () => undefined} />
      </AccessProvider>,
    );
    void client;
    await waitFor(() => rows().length === 1, "the row");
    expect(rows()[0]).toContain("lab-echo");
  });
});

function Settings({ me = meOf(), client, profiles = PROFILES, ...rest }: { me?: Me; client: MightyClient; profiles?: ProfileRecord[]; onMoveProfile?: (id: string) => void }) {
  const [open, setOpen] = useState(true);
  return (
    <AccessProvider value={{ me, admins: null, openMyAccess: () => undefined }}>
      <WorkspaceSettingsDialog open={open} onOpenChange={setOpen} client={client} workspaceId="W1" profiles={profiles} tools={[echoTool]} onEditProfile={() => undefined} onDeleteProfile={() => undefined} {...rest} />
    </AccessProvider>
  );
}
const tabs = () => [...document.querySelectorAll<HTMLElement>('[data-testid="workspace-settings"] [role=tab]')].map((t) => t.textContent);
const openTab = async (name: string) => {
  await click([...document.querySelectorAll<HTMLElement>("[role=tab]")].find((t) => t.textContent === name)!);
};

describe("Workspace settings", () => {
  test("a workspace admin: four tabs, the assignments with names, remove one with the etag", async () => {
    const { client, calls } = fakeClient(VIEW);
    render(<Settings client={client} />);
    await waitFor(() => tabs().length === 4, "the tabs");
    expect(tabs()).toEqual(["General", "Access", "Connections", "SSH hosts"]);
    // The name is text (only tenant administrators rename); the description is editable.
    expect(byRole("button", "Rename…")).toBeNull();
    expect(byText("Only tenant administrators rename it.")).not.toBeNull();
    await openTab("Access");
    await waitFor(() => byText("Carol Diaz") !== null, "the person's name from the directory");
    const table = document.querySelector<HTMLElement>('table[aria-label="Assignments"]')!;
    expect(table.textContent).toContain("payments-dev");
    expect(table.textContent).toContain("Local");
    expect(table.textContent).toContain("Whole workspace");
    expect(table.textContent).toContain("pay-echo");
    // Given by: the person who made it (an assignment from an older store: a dash); Since: when and by whom.
    const dev = table.querySelector<HTMLElement>('[data-assignment="group:local:payments-dev"]')!;
    expect(dev.textContent).toContain("Bob Nguyen");
    expect(table.querySelector<HTMLElement>('[data-assignment="user:human:account:01C"]')!.textContent).toContain("—");
    const admins = document.querySelector<HTMLElement>('table[aria-label="Workspace admins"]')!;
    expect(admins.textContent).toMatch(/28 Nov 2026 · by Alice Martin/);
    expect(await axeViolations()).toEqual([]);
    const carol = table.querySelector<HTMLElement>('[data-assignment="user:human:account:01C"]')!;
    await click(carol.querySelector<HTMLElement>('button[aria-label="Remove the assignment"]'));
    await waitFor(() => calls.some((c) => c.name === "workspaces.assignments.set"), "the change");
    // Only who, role and where go back: the server stamps who gave it.
    expect(calls.find((c) => c.name === "workspaces.assignments.set")!.input).toEqual({ id: "W1", etag: 7, assignments: [{ who: "group:local:payments-dev", role: "viewer", where: "workspace" }] });
  });

  test("Add assignment: a person from the directory, viewer on the whole workspace by default", async () => {
    const { client, calls } = fakeClient(VIEW);
    render(<Settings client={client} />);
    await waitFor(() => tabs().length === 4, "the tabs");
    await openTab("Access");
    await click(byRole("button", "Add assignment"));
    await waitFor(() => document.querySelector('[data-testid="assignment-dialog"]') !== null, "the dialog");
    const dialog = document.querySelector<HTMLElement>('[data-testid="assignment-dialog"]')!;
    // The chevron opens the list; what is typed then asks the directory (2 or more letters).
    await click(dialog.querySelector<HTMLElement>("[data-slot=combobox-trigger]"));
    await typeText(dialog.querySelector<HTMLInputElement>('input[aria-label="Who"]')!, "ha");
    await waitFor(() => document.querySelector('[data-pick="user:human:account:01H"]') !== null, "the directory's answer", 3000);
    expect(document.querySelector('[data-pick="group:local:hackers"]')?.textContent).toContain("Local group");
    await click(document.querySelector('[data-pick="user:human:account:01H"]'));
    const add = [...dialog.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Add assignment")!;
    await waitFor(() => !add.disabled, "a person picked");
    await click(add);
    await waitFor(() => calls.some((c) => c.name === "workspaces.assignments.set"), "the change");
    expect((calls.find((c) => c.name === "workspaces.assignments.set")!.input as { assignments: unknown[] }).assignments).toEqual([...VIEW.assignments.map(({ who, role, where }) => ({ who, role, where })), { who: "user:human:account:01H", role: "viewer", where: "workspace" }]);
  });

  test("someone with only an assignment: General with their access, Connections with their role, nothing else", async () => {
    const { client } = fakeClient({ ...VIEW, admin: false, admins: [], assignments: [VIEW.assignments[0]!] });
    render(<Settings client={client} me={meOf({ workspaces: [{ id: "W1", name: "payments", admin: false, roles: [], permissions: [] }] })} />);
    await waitFor(() => tabs().length === 2, "the tabs");
    expect(tabs()).toEqual(["General", "Connections"]);
    expect(document.querySelector('[data-testid="your-access"]')?.textContent).toContain("viewer · Whole workspace · from payments-dev");
    expect(byText("Description")).toBeNull();
    await openTab("Connections");
    const table = document.querySelector<HTMLElement>('table[aria-label="Connections"]')!;
    expect(table.querySelector('[data-connection="P2"]')?.textContent).toContain("viewer");
    expect(table.querySelector('button[aria-label="Edit pay-echo"]')).toBeNull();
  });

  test("a tenant administrator: rename, and delete only once the workspace holds nothing", async () => {
    const tenant = meOf({ permissions: [grant("admin.roles.write"), grant("profiles.manage")], workspaces: [] });
    const { client, calls } = fakeClient({ ...VIEW, admin: false });
    render(<Settings client={client} me={tenant} />);
    await waitFor(() => tabs().length === 4, "the tabs");
    expect(byRole("button", "Rename…")).not.toBeNull();
    await typeText(document.querySelector<HTMLInputElement>('input[aria-label="Type payments"]')!, "payments");
    const del = byRole("button", "Delete workspace") as HTMLButtonElement;
    expect(del.disabled).toBe(true);
    expect(byText(/payments still holds 1 connections/)).not.toBeNull();
    await openTab("Connections");
    expect(byText("Metadata only")).not.toBeNull();
    cleanup();
    const empty = fakeClient({ ...VIEW, admin: false, connections: { profiles: 0, sshHosts: 0, routes: 0 } });
    render(<Settings client={empty.client} me={tenant} profiles={[]} />);
    await waitFor(() => tabs().length === 4, "the tabs");
    await typeText(document.querySelector<HTMLInputElement>('input[aria-label="Type payments"]')!, "payments");
    await click(byRole("button", "Delete workspace"));
    await waitFor(() => empty.calls.some((c) => c.name === "admin.workspaces.delete"), "the delete");
    expect(empty.calls.find((c) => c.name === "admin.workspaces.delete")!.input).toEqual({ id: "W1", name: "payments" });
    void calls;
  });
});

function Move({ profile, me = meOf(), client, onDuplicatePersonal }: { profile: ProfileRecord; me?: Me; client: MightyClient; onDuplicatePersonal?: (p: ProfileRecord) => void }) {
  return (
    <AccessProvider value={{ me, admins: null, openMyAccess: () => undefined }}>
      <OwnerMoveDialog open onOpenChange={() => undefined} client={client} profile={profile} onMoved={() => undefined} {...(onDuplicatePersonal ? { onDuplicatePersonal } : {})} />
    </AccessProvider>
  );
}
const target = (key: string) => document.querySelector<HTMLElement>(`[data-move-target="${key}"]`)!;

describe("Move to…", () => {
  test("personal → a workspace the person runs; what it is reached from cannot follow and is chosen again", async () => {
    resetSshHosts([host("H1", "lab-jump", { kind: "personal" }), host("H2", "bastion-pay", { kind: "workspace", id: "W1" })]);
    const { client, calls } = fakeClient();
    const line = { from: { kind: "sshHost" as const, id: "H1" }, method: "sshChannel" as const, args: [], env: [], needsConfirmation: false, etag: "1" };
    render(<Move client={client} profile={rec("P1", "lab-temporal", { kind: "personal" }, { tool: "temporal", line })} />);
    await waitFor(() => document.querySelector('[data-testid="owner-move"]') !== null, "the dialog");
    expect(target("personal")).toBeNull();
    expect(target("workspace:W2").textContent).toContain("You are not its workspace admin.");
    expect(target("shared").textContent).toContain("A personal connection is not shared by a move.");
    expect(byText("No way back to Personal")).not.toBeNull();
    const move = byRole("button", "Move to payments") as HTMLButtonElement;
    expect(move.disabled).toBe(true);
    expect(await axeViolations()).toEqual([]);
    await click(byRole("combobox", "Reached from"));
    await waitFor(() => byRole("option", /bastion-pay/) !== null, "the workspace's hosts");
    expect(byRole("option", /lab-jump/)).toBeNull();
    await click(byRole("option", /bastion-pay/));
    await waitFor(() => !move.disabled, "a host picked");
    await click(move);
    await waitFor(() => calls.some((c) => c.name === "profiles.move"), "the move");
    expect(calls.find((c) => c.name === "profiles.move")!.input).toEqual({ id: "P1", owner: { kind: "workspace", id: "W1" }, line: { from: { kind: "sshHost", id: "H2" }, method: "sshChannel", program: null, args: null, env: null, cwd: null, command: null } });
  });

  test("a workspace's connection never goes back to Personal: Duplicate as personal instead", async () => {
    const { client } = fakeClient();
    const onDuplicatePersonal = vi.fn();
    render(<Move client={client} profile={PROFILES[1]!} onDuplicatePersonal={onDuplicatePersonal} />);
    await waitFor(() => document.querySelector('[data-testid="move-nowhere"]') !== null, "nowhere to move it");
    expect(target("personal").textContent).toContain("Team credentials stay with the team.");
    expect(target("shared").textContent).toContain("Needs profiles.manage.");
    await click(byRole("button", "Duplicate as personal"));
    expect(onDuplicatePersonal).toHaveBeenCalledWith(PROFILES[1]);
  });
});

const host = (id: string, name: string, owner: SshHostView["owner"]): SshHostView => ({ id, name, fields: { host: `${name}.example`, port: 22, username: "deploy" }, owner, etag: "1", createdAt: "", updatedAt: "", createdBy: "", updatedBy: "", access: "owner", secrets: [], usedBy: [], usedByHidden: 0 });

describe("Settings → SSH hosts", () => {
  test("every owner with an Owner column; a workspace's settings list its own only", async () => {
    resetSshHosts([host("H1", "lab-jump", { kind: "personal" }), host("H2", "bastion-pay", { kind: "workspace", id: "W1" }), host("H3", "bastion-prod", { kind: "shared" })]);
    const { client } = fakeClient();
    const wrap = (owner?: string) => (
      <AccessProvider value={{ me: meOf(), admins: null, openMyAccess: () => undefined }}>
        <HostsSection client={client} {...(owner ? { owner } : {})} />
      </AccessProvider>
    );
    render(wrap());
    const cells = () => [...document.querySelectorAll<HTMLElement>("[data-owner-cell]")].map((c) => c.textContent);
    expect(new Set(cells())).toEqual(new Set(["Personal", "payments", "Shared"]));
    expect(byRole("combobox", "Owner filter")).not.toBeNull();
    cleanup();
    render(wrap("workspace:W1"));
    expect(document.querySelectorAll("[data-owner-cell]").length).toBe(0);
    expect(document.querySelector('table[aria-label="SSH hosts"]')?.textContent).toContain("bastion-pay");
    expect(document.querySelector('table[aria-label="SSH hosts"]')?.textContent).not.toContain("lab-jump");
  });
});

describe("moving SSH hosts (TSK-198)", () => {
  const wrap = (child: React.ReactNode, me = meOf()) => <AccessProvider value={{ me, admins: null, openMyAccess: () => undefined }}>{child}</AccessProvider>;

  test("a host something uses stays where it is; Move… is offered only where it can go", async () => {
    const used = { ...host("H1", "lab-jump", { kind: "personal" }), usedBy: [{ id: "P1", name: "lab-docker", tool: "docker" }] };
    resetSshHosts([used, host("H2", "spare", { kind: "personal" }), host("H3", "bastion-prod", { kind: "shared" })] as never);
    const { client, calls } = fakeClient();
    render(wrap(<HostsSection client={client} />));
    // A shared host goes nowhere for someone without profiles.manage in a workspace; personal ones go to payments.
    expect(byRole("button", "Move bastion-prod…")).toBeNull();
    await click(byRole("button", "Move lab-jump…"));
    await waitFor(() => document.querySelector('[data-testid="move-nowhere"]') !== null, "nowhere while in use");
    expect(byText("In use: it stays where it is")).not.toBeNull();
    expect(byText(/lab-docker/)).not.toBeNull();
    cleanup();
    render(wrap(<HostsSection client={client} />));
    await click(byRole("button", "Move spare…"));
    await click(byRole("button", "Move to payments"));
    await waitFor(() => calls.some((c) => c.name === "sshHosts.move"), "the move");
    expect(calls.find((c) => c.name === "sshHosts.move")!.input).toEqual({ id: "H2", owner: { kind: "workspace", id: "W1" } });
  });

  test("the Connections tab adds an SSH host, owned by the workspace", async () => {
    resetSshHosts([]);
    resetRoutes([]);
    const { client } = fakeClient(VIEW);
    render(<Settings client={client} />);
    await waitFor(() => tabs().length === 4, "the tabs");
    await openTab("Connections");
    await click(byRole("button", /^Add/));
    await waitFor(() => byRole("menuitem", "SSH host…") !== null, "the Add menu");
    expect(byRole("menuitem", "Route…")).toBeNull();
    expect(document.querySelector('[data-testid="owner-choice"]')).toBeNull();
    await click(byRole("menuitem", "SSH host…"));
    const radio = () => document.querySelector('[data-testid="owner-choice"] [data-owner-option="workspace:W1"] [role=radio]');
    await waitFor(() => radio()?.getAttribute("aria-checked") === "true", "the host editor, owned by payments");
  });
});

describe("in Vietnamese and in the pseudo-language", () => {
  test("Workspace settings in Vietnamese", async () => {
    await useLanguage("vi");
    const { client } = fakeClient(VIEW);
    render(<Settings client={client} />);
    await waitFor(() => tabs().length === 4, "the tabs");
    expect(tabs()).toEqual(["Chung", "Quyền truy cập", "Kết nối", "Máy SSH"]);
  });

  test("Workspace settings have no text outside a message", async () => {
    await useLanguage("pseudo");
    const { client } = fakeClient(VIEW);
    render(<Settings client={client} />);
    await waitFor(() => tabs().length === 4, "the tabs");
    const dialog = document.querySelector<HTMLElement>('[data-testid="workspace-settings"]')!;
    expect(leftovers(dialog, [...DATA, "payments", "Payment", "streams.", "Bob", "Nguyen", "Close"])).toEqual([]);
  });
});

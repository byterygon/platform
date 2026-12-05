// Workspace settings (DOC-27 §3.7; mockup ws-general, ws-access, ws-assign, ws-conns, ws-hosts,
// ws-routes, ws-readonly, adm-ws-tenant, adm-ws-delete): a Dialog built like Settings (one size,
// full height, vertical tabs, one SettingRow per setting). Its admins get General, Access,
// Connections, SSH hosts and Routes; a tenant administrator the same, with Rename and Delete and
// the connections as metadata; someone with only an assignment a read-only General (the name and
// their own access) and Connections (their role on each). Every call is checked by the server;
// what is offered here only follows `workspaces.get`.
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { InfoHint } from "@/components/ui/info-hint";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AssignmentWire, Me, WorkspaceView } from "@/gen/api";
import { useFormat } from "@/i18n/format";
import { Add, ArrowExport, ChevronDown, Clock, Cube, Delete, Document, Edit, Person, Shield } from "@/lib/icons";
import type { ProfileRecord } from "@/profiles/record";
import { toolIcon } from "@/tools/registry";
import type { DescribedError, ToolModule } from "@/tools/types";
import { useAccess } from "../access-ui";
import type { MightyClient } from "../client";
import { SettingRow } from "../dialogs/SettingsDialog";
import { describeError } from "../messages";
import { HostEditor } from "../ssh-hosts/HostEditor";
import { HostsSection } from "../ssh-hosts/HostsSection";
import { useHopTree } from "../network/useHopTree";
import { parentKey } from "@/profiles/tree";
import { ErrorState, LoadingRows } from "../states";
import { AssignmentDialog, PersonPicker, groupKind, nameOf, rememberNames, resolveNames, useNames } from "./AssignmentDialog";
import { type OwnerKey, ownerKey } from "./owners";

// ---- Who opens it: the sidebar, the section menu, and (batch 3a) the account menu and Users and roles.

let opened: string | null = null;
const openListeners = new Set<() => void>();

/** Opens a workspace's settings (its id), or closes them with `null`. */
export function openWorkspaceSettings(id: string | null) {
  opened = id;
  for (const l of openListeners) l();
}

/** The workspace whose settings are open, now. */
export function openedWorkspace(): string | null {
  return opened;
}

/** The workspace whose settings are open. */
export function useOpenWorkspace(): string | null {
  return useSyncExternalStore(
    (l) => {
      openListeners.add(l);
      return () => openListeners.delete(l);
    },
    () => opened,
    () => opened,
  );
}

/** Whether the person is a tenant administrator: `admin.roles.write` everywhere (the server's rule). */
export function isTenantAdmin(me: Pick<Me, "permissions"> | null): boolean {
  return me?.permissions.some((g) => g.perm === "admin.roles.write" && g.everywhere) ?? false;
}

export interface WorkspaceSettingsProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: MightyClient;
  workspaceId: string;
  /** The profiles the person sees: the workspace's are listed in Connections. */
  profiles: readonly ProfileRecord[];
  tools: readonly ToolModule[];
  onEditProfile?: (profileId: string, tool: string) => void;
  onMoveProfile?: (profileId: string) => void;
  onDeleteProfile?: (profileId: string) => void;
  /** Add connection, owned by this workspace. */
  onAddProfile?: (tool: string, owner: OwnerKey) => void;
}

/** Where an assignment applies, in words. */
function whereText(t: TFunction<"workspaces">, at: string, profiles: readonly ProfileRecord[]): string {
  if (at === "workspace") return t(($) => $.where.workspace);
  const id = at.replace(/^profile:/, "").split("/")[0] ?? "";
  const rest = at.slice(`profile:${id}`.length);
  const name = profiles.find((p) => p.id === id)?.name ?? id;
  return rest ? `${name} ${rest.replace(/^\//, "")}` : name;
}

export function WorkspaceSettingsDialog({ open, onOpenChange, client, workspaceId, profiles, tools, onEditProfile, onMoveProfile, onDeleteProfile, onAddProfile }: WorkspaceSettingsProps) {
  const { t } = useTranslation("workspaces");
  const { me } = useAccess();
  const format = useFormat();
  const [tab, setTab] = useState("general");
  const [view, setView] = useState<WorkspaceView | null>(null);
  const [error, setError] = useState<DescribedError | null>(null);
  const [actionError, setActionError] = useState<DescribedError | null>(null);
  const [busy, setBusy] = useState(false);
  const [description, setDescription] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  const [assigning, setAssigning] = useState<{ index: number | null } | null>(null);
  const [appointing, setAppointing] = useState(false);
  const [filter, setFilter] = useState("");
  const [roles, setRoles] = useState<string[]>(["viewer", "operator"]);
  const names = useNames();
  const hops = useHopTree();

  const tenant = isTenantAdmin(me);
  const admin = view?.admin === true;
  const runs = admin || tenant;
  const owner = `workspace:${workspaceId}`;
  // Add SSH host from the Connections tab (TSK-198); the new one shows in its own tab.
  const [adding, setAdding] = useState<"host" | null>(null);
  const connections = useMemo(() => profiles.filter((p) => ownerKey(p.owner) === owner).sort((a, b) => a.name.localeCompare(b.name)), [profiles, owner]);

  const load = async () => {
    setError(null);
    try {
      const out = await client.workspaces.get({ id: workspaceId });
      rememberNames(out.admins);
      setView(out);
      setDescription(out.description ?? "");
      if (out.admin || tenant) void resolveNames(client, workspaceId, [out.createdBy, ...out.assignments.filter((a) => a.who.startsWith("user:")).map((a) => a.who.slice(5))]);
    } catch (e) {
      setError(describeError(e));
    }
  };
  useEffect(() => {
    if (!open) return;
    setTab("general");
    setView(null);
    setRenaming(null);
    setConfirm("");
    setActionError(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, workspaceId]);
  // The roles a workspace may hand out: viewer and operator, and the custom ones without an
  // administration permission where the person may read roles (tenant administrators).
  useEffect(() => {
    if (!open || !tenant) return;
    let live = true;
    client.admin.roles.list({}).then(
      (out) => live && setRoles(out.roles.filter((r) => r.id !== "admin" && r.id !== "member" && !r.permissions.some((p) => p.startsWith("admin."))).map((r) => r.id)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [client, open, tenant]);

  /** Runs a change and takes the view it answers. */
  const change = async (call: () => Promise<WorkspaceView | null>) => {
    setBusy(true);
    setActionError(null);
    try {
      const out = await call();
      if (out) {
        rememberNames(out.admins);
        setView(out);
        setDescription(out.description ?? "");
      }
      return true;
    } catch (e) {
      setActionError(describeError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  // Only who, role and where go back: who gave each and when is the server's to stamp, and it refuses other fields.
  const setAssignments = (next: AssignmentWire[]) => view && change(() => client.workspaces.assignments.set({ id: workspaceId, etag: view.etag, assignments: next.map(({ who, role, where }) => ({ who, role, where })) }));
  const setAdmins = (next: string[]) => change(() => client.workspaces.setAdmins({ id: workspaceId, admins: next }));

  const whoLabel = (who: string): ReactNode => {
    if (who.startsWith("group:")) {
      const group = who.slice("group:".length);
      return (
        <span className="inline-flex items-center gap-inline-xs">
          <b>{group.replace(/^(local|idp):/, "")}</b>
          <Badge size="sm" variant={groupKind(group) === "idp" ? "info" : "neutral"}>
            {groupKind(group) === "idp" ? t(($) => $.who.idp) : t(($) => $.who.local)}
          </Badge>
        </span>
      );
    }
    const id = who.slice("user:".length);
    return (
      <span className="inline-flex items-center gap-inline-xs">
        <Icon icon={Person} tone="muted" />
        {nameOf(id, names)}
        {id === me?.user ? <span className="text-fg-muted">{t(($) => $.who.you)}</span> : null}
      </span>
    );
  };

  const name = view?.name ?? "";
  const roleOn = (p: ProfileRecord) => [...new Set((view?.assignments ?? []).filter((a) => a.where === "workspace" || a.where === `profile:${p.id}` || a.where.startsWith(`profile:${p.id}/`)).map((a) => a.role))].join(", ");
  const shownAssignments = (view?.assignments ?? [])
    .map((a, index) => ({ a, index }))
    .filter(({ a }) => {
      const f = filter.trim().toLowerCase();
      if (f === "") return true;
      const who = a.who.startsWith("user:") ? nameOf(a.who.slice(5), names) : a.who;
      return [who, a.role, whereText(t, a.where, profiles)].some((s) => s.toLowerCase().includes(f));
    });
  const counts = view?.connections;
  const holds = counts ? counts.profiles + counts.sshHosts + counts.routes : 0;

  const general = view ? (
    <TabsContent value="general" className="flex flex-col gap-stack-sm">
      <SettingRow icon={Cube} label={t(($) => $.general.name)} description={tenant ? t(($) => $.general.nameTenant) : t(($) => $.general.nameOther)}>
        {renaming !== null ? (
          <span className="flex items-center gap-inline-sm">
            <Input aria-label={t(($) => $.general.newName)} value={renaming} onValueChange={setRenaming} className="w-panel-xs" autoComplete="off" />
            <Button appearance="secondary" onClick={() => setRenaming(null)}>
              {t(($) => $.action.cancel, { ns: "common" })}
            </Button>
            <Button appearance="primary" loading={busy} disabled={renaming.trim() === "" || renaming.trim() === name} onClick={() => void change(() => client.admin.workspaces.update({ id: workspaceId, name: renaming.trim() })).then((ok) => ok && setRenaming(null))}>
              {t(($) => $.general.rename)}
            </Button>
          </span>
        ) : (
          <span className="flex items-center gap-inline-sm">
            <b>{name}</b>
            {tenant ? (
              <Button size="small" appearance="secondary" onClick={() => setRenaming(name)}>
                <Icon icon={Edit} /> {t(($) => $.general.renameMore)}
              </Button>
            ) : null}
          </span>
        )}
      </SettingRow>
      {runs ? (
        <SettingRow icon={Document} label={t(($) => $.general.description)} description={t(($) => $.general.descriptionLine)}>
          <span className="flex items-center gap-inline-sm">
            <Input aria-label={t(($) => $.general.description)} value={description} onValueChange={setDescription} className="w-panel-sm" maxLength={500} />
            <Button appearance="secondary" loading={busy} disabled={description === (view.description ?? "")} onClick={() => void change(() => client.workspaces.update({ id: workspaceId, description }))}>
              {t(($) => $.general.save)}
            </Button>
          </span>
        </SettingRow>
      ) : null}
      {runs ? (
        <SettingRow icon={Shield} label={t(($) => $.general.admins)} description={t(($) => $.general.adminsLine)}>
          <span className="flex flex-wrap items-center gap-inline-xs">
            {view.admins.length === 0 ? <span className="text-fg-muted">{t(($) => $.general.noAdmins)}</span> : view.admins.map((p) => <Badge key={p.id}>{p.displayName}</Badge>)}
            <Button size="small" appearance="secondary" onClick={() => setTab("access")}>
              {t(($) => $.general.change)}
            </Button>
          </span>
        </SettingRow>
      ) : (
        <SettingRow icon={Person} label={t(($) => $.general.yourAccess)} description={t(($) => $.general.yourAccessLine)}>
          <span className="flex flex-wrap items-center gap-inline-xs" data-testid="your-access">
            {view.assignments.length === 0 ? <span className="text-fg-muted">{t(($) => $.general.noAccess)}</span> : null}
            {view.assignments.map((a) => (
              <Badge key={`${a.who}|${a.role}|${a.where}`}>
                {a.who.startsWith("group:")
                  ? t(($) => $.general.accessFromGroup, { role: a.role, where: whereText(t, a.where, profiles), group: a.who.slice(6).replace(/^(local|idp):/, "") })
                  : t(($) => $.general.access, { role: a.role, where: whereText(t, a.where, profiles) })}
              </Badge>
            ))}
          </span>
        </SettingRow>
      )}
      {runs ? <SettingRow icon={Clock} label={t(($) => $.general.created)} description={t(($) => $.general.createdLine, { by: nameOf(view.createdBy, names), date: format.date(new Date(view.createdMs)) })}>{null}</SettingRow> : null}
      {tenant ? (
        <Field className="flex flex-col gap-stack-sm rounded-md border border-border-subtle bg-layer-alt px-inset-md py-inset-sm">
          <div className="flex items-center gap-inline-lg">
            <Icon icon={Delete} size="lg" tone="danger" />
            <div className="flex min-w-0 flex-1 flex-col gap-stack-xs">
              <FieldLabel>{t(($) => $.general.delete)}</FieldLabel>
              <FieldDescription>
                {t(($) => $.general.deleteLine)} <InfoHint label={t(($) => $.general.deleteAbout)}>{t(($) => $.general.deleteHint)}</InfoHint>
              </FieldDescription>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-inline-sm">
            <Input aria-label={t(($) => $.general.typeName, { name })} placeholder={t(($) => $.general.typeName, { name })} value={confirm} onValueChange={setConfirm} autoComplete="off" />
            <Button
              appearance="danger"
              disabled={confirm !== name || holds > 0}
              loading={busy}
              onClick={() =>
                void change(async () => {
                  await client.admin.workspaces.delete({ id: workspaceId, name });
                  onOpenChange(false);
                  return null;
                })
              }
            >
              {t(($) => $.general.deleteButton)}
            </Button>
            {holds > 0 && counts ? <span className="text-caption-1 text-fg-muted">{t(($) => $.general.stillHolds, { name, profiles: counts.profiles, hosts: counts.sshHosts, routes: counts.routes })}</span> : null}
          </div>
        </Field>
      ) : null}
    </TabsContent>
  ) : null;

  const access = view && runs ? (
    <TabsContent value="access" className="flex min-w-0 flex-col gap-stack-sm">
      <div className="flex items-start gap-inline-md">
        <div className="flex min-w-0 flex-1 flex-col gap-stack-xs">
          <h3 className="text-subtitle-2">{t(($) => $.access.title)}</h3>
          <p className="text-body-1 text-fg-muted">{t(($) => $.access.line, { count: view.assignments.length })}</p>
        </div>
        <Button appearance="primary" onClick={() => setAssigning({ index: null })}>
          <Icon icon={Add} /> {t(($) => $.access.add)}
        </Button>
      </div>
      <Input aria-label={t(($) => $.access.filter)} placeholder={t(($) => $.access.filter)} value={filter} onValueChange={setFilter} className="w-panel-xs" />
      <Table aria-label={t(($) => $.access.table)} size="small">
        <TableHeader>
          <TableRow>
            <TableHead>{t(($) => $.access.who)}</TableHead>
            <TableHead>{t(($) => $.access.role)}</TableHead>
            <TableHead>{t(($) => $.access.where)}</TableHead>
            <TableHead>{t(($) => $.access.givenBy)}</TableHead>
            <TableHead align="end">
              <span className="sr-only">{t(($) => $.actions)}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {shownAssignments.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5} className="text-fg-muted">
                {view.assignments.length === 0 ? t(($) => $.access.none) : t(($) => $.access.noMatch)}
              </TableCell>
            </TableRow>
          ) : (
            shownAssignments.map(({ a, index }) => (
              <TableRow key={`${a.who}|${a.role}|${a.where}`} data-assignment={a.who}>
                <TableCell>{whoLabel(a.who)}</TableCell>
                <TableCell>
                  <b>{a.role}</b>
                </TableCell>
                <TableCell>
                  <span className="inline-flex items-center gap-inline-xs">
                    {a.where === "workspace" ? <Icon icon={Cube} tone="muted" /> : null}
                    {whereText(t, a.where, profiles)}
                  </span>
                </TableCell>
                <TableCell className="text-fg-muted" {...(a.givenMs != null ? { title: format.dateTime(new Date(a.givenMs)) } : {})}>
                  {a.givenBy ? a.givenBy.displayName || a.givenBy.id : t(($) => $.unknown)}
                </TableCell>
                <TableCell align="end">
                  <span className="inline-flex gap-inline-xs">
                    <IconButton aria-label={t(($) => $.access.changeRole)} title={t(($) => $.access.changeRole)} size="small" appearance="subtle" onClick={() => setAssigning({ index })}>
                      <Icon icon={Edit} />
                    </IconButton>
                    <IconButton aria-label={t(($) => $.access.remove)} title={t(($) => $.access.remove)} size="small" appearance="subtle" disabled={busy} onClick={() => void setAssignments(view.assignments.filter((_, i) => i !== index))}>
                      <Icon icon={Delete} />
                    </IconButton>
                  </span>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      <p className="text-caption-1 text-fg-muted">
        {t(($) => $.access.caption)} <InfoHint label={t(($) => $.access.captionAbout)}>{t(($) => $.access.captionHint, { name })}</InfoHint>
      </p>
      <div className="mt-stack-md flex items-start gap-inline-md">
        <div className="flex min-w-0 flex-1 flex-col gap-stack-xs">
          <h3 className="text-subtitle-2">{t(($) => $.admins.title)}</h3>
          <p className="text-body-1 text-fg-muted">{t(($) => $.admins.line)}</p>
        </div>
        <Button appearance="secondary" onClick={() => setAppointing(true)}>
          <Icon icon={Add} /> {t(($) => $.admins.appoint)}
        </Button>
      </div>
      <Table aria-label={t(($) => $.admins.title)} size="small">
        <TableHeader>
          <TableRow>
            <TableHead>{t(($) => $.admins.person)}</TableHead>
            <TableHead>{t(($) => $.admins.since)}</TableHead>
            <TableHead align="end">
              <span className="sr-only">{t(($) => $.actions)}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {view.admins.length === 0 ? (
            <TableRow>
              <TableCell colSpan={3} className="text-fg-muted">
                {t(($) => $.admins.none)}
              </TableCell>
            </TableRow>
          ) : (
            view.admins.map((p) => (
              <TableRow key={p.id}>
                <TableCell>{whoLabel(`user:${p.id}`)}</TableCell>
                <TableCell className="text-fg-muted">{p.sinceMs != null ? (p.by ? t(($) => $.admins.sinceBy, { date: format.date(new Date(p.sinceMs)), name: p.by.displayName || p.by.id }) : format.date(new Date(p.sinceMs))) : t(($) => $.unknown)}</TableCell>
                <TableCell align="end">
                  <IconButton aria-label={t(($) => $.admins.remove, { name: p.displayName })} title={t(($) => $.admins.remove, { name: p.displayName })} size="small" appearance="subtle" disabled={busy} onClick={() => void setAdmins(view.admins.filter((x) => x.id !== p.id).map((x) => x.id))}>
                    <Icon icon={Delete} />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </TabsContent>
  ) : null;

  const reachedFrom = (p: ProfileRecord) => {
    const from = p.line?.from;
    if (!from) return t(($) => $.conns.nothing);
    return from.kind === "server" ? t(($) => $.conns.server) : (hops.get(parentKey(from))?.name ?? t(($) => $.unknown));
  };
  const conns = view ? (
    <TabsContent value="connections" className="flex min-w-0 flex-col gap-stack-sm">
      <div className="flex items-start gap-inline-md">
        <div className="flex min-w-0 flex-1 flex-col gap-stack-xs">
          <h3 className="text-subtitle-2">{t(($) => $.conns.title)}</h3>
          <p className="text-body-1 text-fg-muted">{runs ? t(($) => $.conns.line, { count: connections.length }) : t(($) => $.conns.lineMember, { count: connections.length })}</p>
        </div>
        {admin ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button appearance="primary" />}>
              <Icon icon={Add} /> {t(($) => $.conns.add)} <Icon icon={ChevronDown} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" aria-label={t(($) => $.conns.add)}>
              {onAddProfile
                ? tools.map((tool) => (
                    <DropdownMenuItem
                      key={tool.id}
                      onClick={() => {
                        onOpenChange(false);
                        onAddProfile(tool.id, owner);
                      }}
                    >
                      <Icon icon={toolIcon(tool)} /> {t(($) => $.conns.addTool, { tool: tool.label })}
                    </DropdownMenuItem>
                  ))
                : null}
              {onAddProfile ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem onClick={() => setAdding("host")}>{t(($) => $.conns.addHost)}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {tenant && !admin ? (
        <Alert intent="info">
          <AlertTitle>{t(($) => $.conns.metadata)}</AlertTitle>
          <AlertDescription>{t(($) => $.conns.metadataLine)}</AlertDescription>
        </Alert>
      ) : null}
      <Table aria-label={t(($) => $.conns.title)} size="small">
        <TableHeader>
          <TableRow>
            <TableHead>{t(($) => $.conns.name)}</TableHead>
            <TableHead>{t(($) => $.conns.tool)}</TableHead>
            <TableHead>{t(($) => $.conns.target)}</TableHead>
            <TableHead>{t(($) => $.conns.route)}</TableHead>
            <TableHead>{t(($) => $.conns.secrets)}</TableHead>
            <TableHead align="end">{runs ? <span className="sr-only">{t(($) => $.actions)}</span> : t(($) => $.conns.yourRole)}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {connections.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className="text-fg-muted">
                {t(($) => $.conns.none)}
              </TableCell>
            </TableRow>
          ) : (
            connections.map((p) => {
              const tool = tools.find((x) => x.id === p.tool);
              const secrets = p.storedSecrets?.length ?? 0;
              return (
                <TableRow key={p.id} data-connection={p.id}>
                  <TableCell>
                    <b>{p.name}</b>
                  </TableCell>
                  <TableCell>
                    <span className="inline-flex items-center gap-inline-xs">
                      {tool ? <Icon icon={toolIcon(tool)} /> : null}
                      {tool?.label ?? p.tool}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono">{tool?.targetOf?.(p) ?? ""}</TableCell>
                  <TableCell>{reachedFrom(p)}</TableCell>
                  <TableCell className="text-fg-muted">{secrets === 0 ? "—" : t(($) => $.conns.secretsSet, { count: secrets })}</TableCell>
                  <TableCell align="end">
                    {runs ? (
                      <span className="inline-flex gap-inline-xs">
                        {admin && onEditProfile ? (
                          <IconButton aria-label={t(($) => $.conns.edit, { name: p.name })} title={t(($) => $.conns.edit, { name: p.name })} size="small" appearance="subtle" onClick={() => onEditProfile(p.id, p.tool)}>
                            <Icon icon={Edit} />
                          </IconButton>
                        ) : null}
                        {onMoveProfile ? (
                          <IconButton aria-label={t(($) => $.conns.move, { name: p.name })} title={t(($) => $.conns.move, { name: p.name })} size="small" appearance="subtle" onClick={() => onMoveProfile(p.id)}>
                            <Icon icon={ArrowExport} />
                          </IconButton>
                        ) : null}
                        {onDeleteProfile ? (
                          <IconButton aria-label={t(($) => $.conns.delete, { name: p.name })} title={t(($) => $.conns.delete, { name: p.name })} size="small" appearance="subtle" onClick={() => onDeleteProfile(p.id)}>
                            <Icon icon={Delete} />
                          </IconButton>
                        ) : null}
                      </span>
                    ) : (
                      <span className="text-fg-muted">{roleOn(p)}</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
      <p className="text-caption-1 text-fg-muted">
        {t(($) => $.conns.caption)} <InfoHint label={t(($) => $.conns.captionAbout)}>{t(($) => $.conns.captionHint)}</InfoHint>
      </p>
    </TabsContent>
  ) : null;

  const editing = assigning && view ? (assigning.index === null ? null : (view.assignments[assigning.index] ?? null)) : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="xl">
      <DialogContent className="h-full max-w-none" data-testid="workspace-settings">
        <DialogHeader>
          <DialogTitle>
            <span className="inline-flex items-center gap-inline-sm">
              <Icon icon={Cube} /> {view?.name ?? t(($) => $.title)}
            </span>
          </DialogTitle>
          <DialogDescription>
            {admin ? t(($) => $.lead.admin) : tenant ? t(($) => $.lead.tenant) : t(($) => $.lead.member)}{" "}
            <InfoHint label={t(($) => $.lead.about)}>{admin ? t(($) => $.lead.adminHint) : tenant ? t(($) => $.lead.tenantHint) : t(($) => $.lead.memberHint, { name })}</InfoHint>
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {actionError ? <ErrorState error={actionError} /> : null}
          {error ? (
            <ErrorState error={error} onRetry={() => void load()} />
          ) : !view ? (
            <LoadingRows label={t(($) => $.loading)} />
          ) : (
            <Tabs value={tab} onValueChange={(v) => setTab(String(v))} orientation="vertical" className="min-h-panel-xs">
              <TabsList aria-label={t(($) => $.sections)}>
                <TabsTrigger value="general">{t(($) => $.tab.general)}</TabsTrigger>
                {runs ? <TabsTrigger value="access">{t(($) => $.tab.access)}</TabsTrigger> : null}
                <TabsTrigger value="connections">{t(($) => $.tab.connections)}</TabsTrigger>
                {runs ? <TabsTrigger value="sshHosts">{t(($) => $.tab.sshHosts)}</TabsTrigger> : null}
              </TabsList>
              {general}
              {access}
              {conns}
              {runs ? (
                <TabsContent value="sshHosts" className="flex min-w-0 flex-col gap-stack-sm">
                  <HostsSection client={client} owner={owner} canAdd={admin} />
                </TabsContent>
              ) : null}
            </Tabs>
          )}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button appearance="primary" />}>{t(($) => $.action.close, { ns: "common" })}</DialogClose>
        </DialogFooter>
        {view && assigning ? (
          <AssignmentDialog
            open
            onOpenChange={(o) => !o && setAssigning(null)}
            client={client}
            workspace={view}
            connections={connections}
            roles={[...new Set([...roles, ...view.assignments.map((a) => a.role)])]}
            initial={editing}
            onSave={async (a) => {
              const next = assigning.index === null ? [...view.assignments, a] : view.assignments.map((x, i) => (i === assigning.index ? a : x));
              const ok = await setAssignments(next);
              if (ok) setAssigning(null);
            }}
          />
        ) : null}
        {adding === "host" ? (
          <HostEditor
            open
            onOpenChange={(o) => !o && setAdding(null)}
            client={client}
            ownerByDefault={owner}
            onSaved={() => {
              setAdding(null);
              setTab("sshHosts");
            }}
          />
        ) : null}
        {view && appointing ? (
          <PersonPicker
            open
            onOpenChange={(o) => !o && setAppointing(false)}
            client={client}
            workspace={view}
            onPick={async (id) => {
              const ok = await setAdmins([...new Set([...view.admins.map((x) => x.id), id])]);
              if (ok) setAppointing(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** The workspace settings the app has open (mounted once in the shell). */
export function WorkspaceSettingsHost(props: Omit<WorkspaceSettingsProps, "open" | "onOpenChange" | "workspaceId">) {
  const id = useOpenWorkspace();
  if (id === null) return null;
  return <WorkspaceSettingsDialog {...props} open workspaceId={id} onOpenChange={(o) => !o && openWorkspaceSettings(null)} />;
}

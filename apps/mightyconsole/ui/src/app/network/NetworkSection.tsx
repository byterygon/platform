// Settings → Network (DOC-29, mockup connection-tree part 1): the map is the editor. A thing is
// selected to see and change how it is reached; a line dragged onto a thing moves it (never a
// second way in). Changes high in the tree are listed first; a connection's own change takes its
// saved secrets.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogBody, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectItem } from "@/components/ui/select";
import type { ImpactOutput, LineView, ProxyKind, Thing } from "@/gen/api";
import { Add, ChevronDown, Delete, Edit, Play } from "@/lib/icons";
import { Icon } from "@/components/ui/icon";
import type { ProfileRecord } from "@/profiles/record";
import { deleteProxy, proxyDraftOf, reloadRoutes, saveProxy, useProxies } from "@/profiles/routes";
import { serverSecrets, testProfile } from "@/profiles/server";
import { addressOf, deleteHost, draftOf, reloadSshHosts, saveHost, testHost, useSshHosts } from "@/profiles/ssh-hosts";
import { type Kind, type LineDraft, SERVER_KEY, type Tree, type TreeNode, belowOf, changesWay, draftOfLine, lineInput, lineRefusal, parentKey, pathOf, takesPath, thingKey, treeOf, unconfirmed, withFrom } from "@/profiles/tree";
import { toolById, toolIcon } from "@/tools/registry";
import type { DescribedError, ToolModule } from "@/tools/types";
import type { MightyClient } from "../client";
import { describeError } from "../messages";
import { HostEditor } from "../ssh-hosts/HostEditor";
import { ErrorState } from "../states";
import { useAccess } from "../access-ui";
import { ownerKey, ownerLabel, workspaceNames } from "../workspaces/owners";
import { ConfirmCommand } from "./ConfirmCommand";
import { ImpactDialog } from "./ImpactDialog";
import { ProxyForm } from "./ProxyForm";
import { LinePath } from "./LinePath";
import { type MapLocal, layout, loadLocal, saveLocal } from "./layout";
import { ReachedFrom, draftRefusal } from "./ReachedFrom";
import { TreeMap } from "./TreeMap";
import { draftSteps, storedSteps, useHopTree, useHostAccess } from "./useHopTree";

const ALL = "all";
const DIRECT_LINE: LineView = { from: { kind: "server" }, method: "tcp", args: [], env: [], needsConfirmation: false, etag: "" };
const NO_TOOLS: readonly ToolModule[] = [];

export interface NetworkSectionProps {
  client: MightyClient;
  profiles: readonly ProfileRecord[];
  onOpenProfile?: (profileId: string, tool: string) => void;
  /** Reads the profiles again after one's line changed. */
  onProfilesChanged?: () => void;
  onUnsavedChange?: (unsaved: boolean) => void;
  /** The tools, for each connection's mark and address. */
  tools?: readonly ToolModule[];
  /** Opens Add connection for a tool. */
  onAddProfile?: (tool: string, owner?: string) => void;
}

/** What a connection's fields say it connects to: its address, URL, first server, host or socket. */
function addressOfProfile(fields: Record<string, unknown>): string | undefined {
  const first = Array.isArray(fields["servers"]) ? fields["servers"][0] : undefined;
  const host = typeof fields["host"] === "string" && fields["host"] !== "" ? `${fields["host"]}${typeof fields["port"] === "number" ? `:${fields["port"]}` : ""}` : undefined;
  return [fields["address"], fields["url"], first, host, fields["socketPath"]].find((v): v is string => typeof v === "string" && v !== "");
}

/** A change of one thing's line that is about to be saved. */
interface Change {
  key: string;
  line: LineDraft;
}

export function NetworkSection({ client, profiles, onOpenProfile, onProfilesChanged, onUnsavedChange, tools = NO_TOOLS, onAddProfile }: NetworkSectionProps) {
  const { t } = useTranslation("network");
  const { me } = useAccess();
  const names = workspaceNames(me);
  const hosts = useSshHosts();
  const proxies = useProxies();
  const hops = useHopTree();
  const hostAccess = useHostAccess();
  const all: Tree = useMemo(
    () =>
      treeOf([
        ...hops.values(),
        ...profiles
          .filter((p) => p.etag !== undefined)
          .map((p): TreeNode => ({ thing: { kind: "connection", id: p.id }, name: p.name, owner: ownerKey(p.owner), line: p.line ?? (p.access === "metadata" || p.fields["routeId"] ? undefined : DIRECT_LINE), address: addressOfProfile(p.fields) ?? toolById(tools, p.tool)?.targetOf?.(p) ?? p.tool })),
      ]),
    [hops, profiles, tools],
  );
  const marks = useMemo(
    () =>
      Object.fromEntries(
        profiles.flatMap((p) => {
          const tool = toolById(tools, p.tool);
          return tool ? [[`connection/${p.id}`, toolIcon(tool)] as const] : [];
        }),
      ),
    [profiles, tools],
  );
  const owners = [...new Set(["personal", ...[...all.values()].map((n) => n.owner)])].sort();
  const [owner, setOwner] = useState("personal");
  const tree = useMemo(() => (owner === ALL ? all : treeOf([...all.values()].filter((n) => n.owner === owner))), [all, owner]);

  const [local, setLocal] = useState<MapLocal>(loadLocal);
  useEffect(() => saveLocal(local), [local]);
  // Hosts and proxies whose connections are folded into one chip.
  const [folded, setFolded] = useState<readonly string[]>([]);
  const shown = useMemo(
    () => treeOf([...tree.values()].filter((n) => !(n.thing.kind === "connection" && n.line?.from && folded.includes(parentKey(n.line.from))))),
    [tree, folded],
  );
  const positions = useMemo(() => layout(shown, local.positions), [shown, local.positions]);
  const connectionsOf = (key: string) => [...tree.values()].filter((n) => n.thing.kind === "connection" && n.line?.from && parentKey(n.line.from) === key).length;

  const [selected, setSelected] = useState<string | null>(null);
  const node = selected ? tree.get(selected) : undefined;
  // The panel's edits; `null` while nothing differs from the stored line.
  const [edit, setEdit] = useState<LineDraft | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [impact, setImpact] = useState<ImpactOutput | null>(null);
  const [password, setPassword] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState<null | "sshHost" | ProxyKind>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<DescribedError | null>(null);

  useEffect(() => {
    void Promise.all([reloadSshHosts(client), reloadRoutes(client)]).catch((e) => setError(describeError(e)));
  }, [client]);
  const dirty = node !== undefined && edit !== null && changesWay(node.line, edit);
  useEffect(() => {
    onUnsavedChange?.(dirty);
    return () => onUnsavedChange?.(false);
  }, [dirty, onUnsavedChange]);

  const select = useCallback((key: string | null) => {
    setSelected(key);
    setEdit(null);
    setMessage("");
    setError(null);
  }, []);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const reload = async () => {
    await Promise.all([reloadSshHosts(client), reloadRoutes(client)]);
    onProfilesChanged?.();
  };

  const profileOf = (key: string) => profiles.find((p) => `connection/${p.id}` === key);
  const hostOf = (key: string) => hosts.find((h) => `sshHost/${h.id}` === key);
  const proxyOf = (key: string) => proxies.find((p) => `proxy/${p.id}` === key);
  const kindOf = (key: string): Kind => {
    const p = profileOf(key);
    return p ? { kind: "connection", tool: p.tool, fields: p.fields } : { kind: hostOf(key) ? "sshHost" : "proxy" };
  };
  const addressOfThing = (key: string): string => {
    const h = hostOf(key);
    if (h) return addressOf(h.fields);
    const x = proxyOf(key);
    return x ? `${x.fields.host}:${x.fields.port}` : "";
  };

  /** Writes `c`; `impactSeen` or `password` when a dialog asked first. */
  const write = (c: Change, impactSeen?: number, secret?: string) =>
    run(async () => {
      const h = hostOf(c.key);
      const x = proxyOf(c.key);
      const p = profileOf(c.key);
      if (h) await saveHost(client, { ...draftOf(h), line: c.line }, h, impactSeen);
      else if (x) await saveProxy(client, { ...proxyDraftOf(x), line: c.line }, x, impactSeen);
      else if (p) await client.profiles.update({ id: p.id, etag: p.etag ?? "", line: lineInput(c.line), ...(secret ? { secrets: serverSecrets(p.tool, { password: secret }) } : {}) });
      await reload();
      setChange(null);
      setEdit(null);
      setMessage(t(($) => $.map.saved));
    });

  /** Asks first when others hang below, or when a connection's secrets would go. */
  const save = (c: Change) => {
    setPassword("");
    const p = profileOf(c.key);
    if (p) {
      if ((p.storedSecrets?.length ?? 0) > 0) return setChange(c);
      return void write(c);
    }
    const target = tree.get(c.key);
    if (!target) return;
    void run(async () => {
      const below = await client.lines.impact({ thing: target.thing as Thing });
      if (below.total === 0) return write(c);
      setChange(c);
      setImpact(below);
    });
  };

  /** The line a drop from `from` onto `to` would make, or why it cannot. */
  const drop = (from: string, to: string): { line: LineDraft } | { why: string } | null => {
    const target = tree.get(to);
    const source = from === SERVER_KEY ? undefined : tree.get(from);
    if (!target || (from !== SERVER_KEY && (!source || source.thing.kind === "connection"))) return null;
    if (source && source.owner !== target.owner) return { why: t(($) => $.map.otherOwner) };
    if (source && (from === to || belowOf(tree, to).includes(from))) return { why: t(($) => $.map.loop) };
    const kind = kindOf(to);
    const parent = source ? ({ kind: source.thing.kind, id: source.thing.id } as { kind: "sshHost" | "proxy"; id: string }) : ({ kind: "server" } as const);
    const line = withFrom(draftOfLine(target.line), parent);
    if (kind.kind === "connection" && !takesPath(kind.tool) && source) return { why: t(($) => $.refusal.directOnly) };
    const refusal = lineRefusal(kind, parent, line.method);
    if (refusal === "socketProxy") return { why: t(($) => $.refusal.socketProxy) };
    if (refusal) return { why: t(($) => $.refusal.socketMethod) };
    return { line };
  };
  const link = (from: string, to: string) => {
    const made = drop(from, to);
    if (!made) return;
    if ("why" in made) return setMessage(made.why);
    select(to);
    if (changesWay(tree.get(to)?.line, made.line)) save({ key: to, line: made.line });
  };

  // ---- the panel -----------------------------------------------------------------------------------

  const draft = node ? (edit ?? draftOfLine(node.line)) : null;
  const test = () =>
    node &&
    draft &&
    run(async () => {
      const key = thingKey(node.thing);
      const h = hostOf(key);
      const p = profileOf(key);
      if (h) await testHost(client, { ...draftOf(h), line: draft }, h);
      else if (p) await testProfile(client, p, p.id, dirty ? draft : undefined);
      setMessage(t(($) => $.map.tested, { name: node.name }));
    });

  const below = (key: string) => belowOf(all, key).map((k) => all.get(k)?.name ?? k);
  const waiting = node && unconfirmed(node.line);

  const panel = node && draft && selected ? (
    <>
      <Button appearance="subtle" size="small" className="self-start" onClick={() => select(null)}>
        {t(($) => $.map.back)}
      </Button>
      <h3 className="text-subtitle-2">{node.name}</h3>
      <p className="text-caption-1 text-fg-muted">
        {node.address} · {ownerLabel(node.owner as Parameters<typeof ownerLabel>[0], names)}
      </p>
      <ReachedFrom tree={all} owner={node.owner} selfKey={selected} name={node.name} kind={kindOf(selected)} draft={draft} stored={node.line?.env} hostAccess={hostAccess} onChange={setEdit} />
      {waiting ? (
        <Alert intent="warning">
          <AlertTitle>{t(($) => $.map.notConfirmed)}</AlertTitle>
          <AlertDescription>
            {t(($) => $.map.waitingLine, { name: node.name })}
            <Button size="small" appearance="primary" className="ms-inline-sm" onClick={() => setConfirming(selected)}>
              {t(($) => $.confirm.open)}
            </Button>
          </AlertDescription>
        </Alert>
      ) : node.line?.confirmed ? (
        <p className="text-caption-1 text-fg-muted">{t(($) => $.confirm.by, { who: node.line.confirmed.by, when: node.line.confirmed.at.slice(0, 10) })}</p>
      ) : null}
      {connectionsOf(selected) > 0 ? (
        <Button size="small" appearance="subtle" className="self-start" onClick={() => setFolded((f) => (f.includes(selected) ? f.filter((k) => k !== selected) : [...f, selected]))}>
          {folded.includes(selected) ? t(($) => $.map.unfold) : t(($) => $.map.fold)}
        </Button>
      ) : null}
      {below(selected).length > 0 ? <p className="text-caption-1">{t(($) => $.map.below, { names: below(selected).join(", ") })}</p> : null}
      <div className="flex flex-wrap gap-inline-sm">
        {dirty ? (
          <Button appearance="primary" size="small" loading={busy} disabled={draftRefusal(kindOf(selected), draft) !== null} onClick={() => save({ key: selected, line: draft })}>
            {t(($) => $.map.save)}
          </Button>
        ) : null}
        {node.thing.kind !== "proxy" ? (
          <Button size="small" appearance="secondary" disabled={busy || waiting} onClick={() => void test()}>
            <Icon icon={Play} /> {t(($) => $.map.test)}
          </Button>
        ) : null}
        <Button
          size="small"
          appearance="secondary"
          onClick={() => {
            const p = profileOf(selected);
            if (p) onOpenProfile?.(p.id, p.tool);
            else setEditing(selected);
          }}
        >
          <Icon icon={Edit} /> {t(($) => $.map.edit)}
        </Button>
        {node.thing.kind !== "connection" ? (
          <Button size="small" appearance="subtle" onClick={() => setRemoving(selected)}>
            <Icon icon={Delete} /> {t(($) => $.map.delete)}
          </Button>
        ) : null}
      </div>
    </>
  ) : (
    <>
      {(["sshHost", "proxy"] as const).map((kind) => (
        <section key={kind} className="flex flex-col gap-stack-xs">
          <h3 className="text-subtitle-2">{kind === "sshHost" ? t(($) => $.from.hosts) : t(($) => $.from.proxies)}</h3>
          <ul className="flex flex-col gap-stack-xs">
            {[...tree.values()]
              .filter((n) => n.thing.kind === kind)
              .map((n) => (
                <li key={n.thing.id}>
                  <Button appearance="subtle" className="w-full justify-start" onClick={() => select(thingKey(n.thing))}>
                    {n.name}
                    <span className="ms-auto text-caption-1 text-fg-muted">{t(($) => $.map.belowCount, { count: belowOf(all, thingKey(n.thing)).length })}</span>
                  </Button>
                </li>
              ))}
          </ul>
        </section>
      ))}
      <p className="text-caption-1 text-fg-muted">{t(($) => $.map.connections)}</p>
    </>
  );

  // Hosts and proxies the migration copied because one machine was reached two ways (mockup migrate).
  const copies = [...hosts, ...proxies].filter((x) => x.createdBy === "system:migration").map((x) => x.name);
  const changing = change ? tree.get(change.key) : undefined;
  const confirmNode = confirming ? all.get(confirming) : undefined;
  const confirmFrom = confirmNode?.line?.from;
  const removed = removing ? all.get(removing) : undefined;
  const hanging = removing ? belowOf(all, removing) : [];
  const editedHost = editing ? hostOf(editing) : undefined;
  const editedProxy = editing ? proxyOf(editing) : undefined;

  return (
    <div data-testid="network-map" className="flex min-h-0 min-w-0 flex-1 flex-col gap-stack-sm">
      {copies.length > 0 && !local.noticed ? (
        <Alert intent="info">
          <AlertTitle>{t(($) => $.notice.title)}</AlertTitle>
          <AlertDescription>
            {t(($) => $.notice.line, { names: copies.join(", ") })}
            <Button size="small" appearance="subtle" className="ms-inline-sm" onClick={() => setLocal((l) => ({ ...l, noticed: true }))}>
              {t(($) => $.notice.dismiss)}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-inline-sm">
        <Select aria-label={t(($) => $.map.owner)} items={[{ value: ALL, label: t(($) => $.map.allOwners) }, ...owners.map((o) => ({ value: o, label: ownerLabel(o as Parameters<typeof ownerLabel>[0], names) }))]} value={owner} onValueChange={(v) => { setOwner(String(v)); select(null); }} className="w-panel-xs">
          <SelectItem value={ALL}>{t(($) => $.map.allOwners)}</SelectItem>
          {owners.map((o) => (
            <SelectItem key={o} value={o}>
              {ownerLabel(o as Parameters<typeof ownerLabel>[0], names)}
            </SelectItem>
          ))}
        </Select>
        <Button size="small" appearance="secondary" onClick={() => setAdding("sshHost")}>
          <Icon icon={Add} /> {t(($) => $.map.addHost)}
        </Button>
        <Button size="small" appearance="secondary" onClick={() => setAdding("httpConnect")}>
          <Icon icon={Add} /> {t(($) => $.map.addHttpProxy)}
        </Button>
        <Button size="small" appearance="secondary" onClick={() => setAdding("socks5")}>
          <Icon icon={Add} /> {t(($) => $.map.addSocksProxy)}
        </Button>
        {folded
          .filter((key) => connectionsOf(key) > 0)
          .map((key) => (
            <Button key={key} size="small" appearance="subtle" onClick={() => setFolded((f) => f.filter((k) => k !== key))}>
              {t(($) => $.map.chip, { name: all.get(key)?.name ?? t(($) => $.from.server), count: connectionsOf(key) })}
            </Button>
          ))}
        {onAddProfile && tools.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button size="small" appearance="secondary" />}>
              <Icon icon={Add} /> {t(($) => $.map.addConnection)} <Icon icon={ChevronDown} />
            </DropdownMenuTrigger>
            <DropdownMenuContent aria-label={t(($) => $.map.addConnection)}>
              {tools.map((tool) => (
                <DropdownMenuItem key={tool.id} onClick={() => onAddProfile(tool.id, owner === ALL ? undefined : owner)}>
                  <Icon icon={toolIcon(tool)} /> {tool.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        <span role="status" className="ms-auto text-caption-1 text-fg-muted">
          {message || t(($) => $.map.help)}
        </span>
      </div>
      {error ? <ErrorState error={error} /> : null}
      <div className="flex min-h-0 flex-1 gap-inline-md">
        <TreeMap marks={marks} tree={shown} positions={positions} selected={selected} onSelect={select} onMove={(key, to) => setLocal((l) => ({ ...l, positions: { ...l.positions, [key]: to } }))} onLink={link} canDrop={(from, to) => { const made = drop(from, to); return made !== null && "line" in made; }} />
        <aside aria-label={t(($) => $.map.details)} className="flex w-panel-sm shrink-0 flex-col gap-stack-sm overflow-y-auto">
          {panel}
        </aside>
      </div>

      <ImpactDialog
        impact={impact}
        name={changing?.name ?? ""}
        now={change ? storedSteps(all, change.key) : []}
        after={change && changing ? draftSteps(all, changing.name, change.line) : []}
        onCancel={() => {
          setImpact(null);
          setChange(null);
        }}
        onConfirm={() => {
          const seen = impact?.total;
          setImpact(null);
          if (change) void write(change, seen);
        }}
      />
      <AlertDialog open={change !== null && impact === null && profileOf(change.key) !== undefined} onOpenChange={(open) => !open && setChange(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t(($) => $.drop.title, { name: changing?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t(($) => $.drop.lead)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogBody className="flex flex-col gap-stack-sm">
            {change && changing ? <LinePath steps={draftSteps(all, changing.name, change.line)} /> : null}
            {change && profileOf(change.key)?.storedSecrets?.includes("password") ? (
              <Field>
                <FieldLabel>{t(($) => $.drop.password)}</FieldLabel>
                <PasswordInput value={password} onValueChange={setPassword} autoComplete="off" />
              </Field>
            ) : null}
          </AlertDialogBody>
          <AlertDialogFooter>
            <AlertDialogCancel>{t(($) => $.impact.cancel)}</AlertDialogCancel>
            <Button appearance="primary" loading={busy} onClick={() => change && void write(change, undefined, password)}>
              {t(($) => $.drop.move)}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ConfirmCommand
        line={confirmNode?.line ?? null}
        name={confirmNode?.name ?? ""}
        runsOn={confirmFrom && confirmFrom.kind !== "server" ? (all.get(parentKey(confirmFrom))?.name ?? "") : t(($) => $.from.server)}
        address={confirming ? addressOfThing(confirming) : ""}
        below={confirming ? below(confirming) : []}
        busy={busy}
        onCancel={() => setConfirming(null)}
        onConfirm={() =>
          confirmNode?.line &&
          void run(async () => {
            try {
              await client.lines.confirm({ thing: confirmNode.thing, etag: confirmNode.line!.etag });
            } finally {
              setConfirming(null);
              await reload();
            }
          })
        }
      />
      <AlertDialog open={removed !== undefined} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{hanging.length > 0 ? t(($) => $.delete.refused, { name: removed?.name ?? "" }) : t(($) => $.delete.title, { name: removed?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{hanging.length > 0 ? t(($) => $.delete.refusedLine, { count: hanging.length }) : t(($) => $.delete.line)}</AlertDialogDescription>
          </AlertDialogHeader>
          {hanging.length > 0 ? (
            <AlertDialogBody>
              <ul className="flex flex-col gap-stack-xs">
                {hanging.map((key) => (
                  <li key={key} className="flex items-center gap-inline-sm">
                    <span>{all.get(key)?.name}</span>
                    <Button
                      size="small"
                      appearance="secondary"
                      className="ms-auto"
                      onClick={() => {
                        setRemoving(null);
                        setOwner(ALL);
                        select(key);
                      }}
                    >
                      {t(($) => $.delete.open)}
                    </Button>
                  </li>
                ))}
              </ul>
            </AlertDialogBody>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel>{hanging.length > 0 ? t(($) => $.delete.close) : t(($) => $.impact.cancel)}</AlertDialogCancel>
            {hanging.length === 0 ? (
              <Button
                appearance="danger"
                loading={busy}
                onClick={() => {
                  const key = removing!;
                  setRemoving(null);
                  void run(async () => {
                    const h = hostOf(key);
                    const x = proxyOf(key);
                    if (h) await deleteHost(client, h);
                    else if (x) await deleteProxy(client, x);
                    select(null);
                  });
                }}
              >
                {t(($) => $.map.delete)}
              </Button>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {adding === "sshHost" || editedHost ? (
        <HostEditor
          open
          onOpenChange={(open) => {
            if (!open) {
              setAdding(null);
              setEditing(null);
            }
          }}
          client={client}
          host={editedHost}
          {...(owner !== ALL ? { ownerByDefault: owner as Parameters<typeof ownerLabel>[0] } : {})}
          onSaved={() => void reload()}
        />
      ) : null}
      <Dialog
        open={editedProxy !== undefined || (adding !== null && adding !== "sshHost")}
        onOpenChange={(open) => {
          if (!open) {
            setAdding(null);
            setEditing(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editedProxy ? editedProxy.name : t(($) => $.map.newProxy)}</DialogTitle>
          </DialogHeader>
          <DialogBody>
            {editedProxy || (adding && adding !== "sshHost") ? (
              <ProxyForm
                client={client}
                kind={editedProxy?.fields.kind ?? (adding as ProxyKind)}
                owner={editedProxy ? ownerKey(editedProxy.owner) : owner === ALL ? "personal" : (owner as Parameters<typeof ownerLabel>[0])}
                base={editedProxy}
                onSaved={() => {
                  setAdding(null);
                  setEditing(null);
                  void reload();
                }}
              />
            ) : null}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </div>
  );
}

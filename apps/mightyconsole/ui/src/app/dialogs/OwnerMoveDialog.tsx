// Move to… (DOC-27 §3.4; mockup move-menu, move-to-ws, move-refused, move-shared, decisions 11
// and 12): a connection changes owner with `profiles.move`. Personal → a workspace only by its
// owner when they are a workspace admin there; a workspace → Shared with `profiles.manage`; a
// workspace → another workspace with admin rights in both; never back to Personal (Duplicate as
// personal copies the settings, never the secrets). A thing reached from a host or proxy the new
// owner does not own is given a Reached from of theirs (DOC-29). The server decides each case
// again; this dialog only says what it would. SSH hosts move the same way (`sshHosts.move`), only
// while nothing is reached through them.
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { InfoHint } from "@/components/ui/info-hint";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type { Me, SshHostView } from "@/gen/api";
import { Copy } from "@/lib/icons";
import { type LineDraft, draftOfLine, lineInput, parentKey, directDraft } from "@/profiles/tree";
import { ReachedFrom, draftRefusal } from "../network/ReachedFrom";
import { useHopTree, useHostAccess } from "../network/useHopTree";
import type { ProfileRecord } from "@/profiles/record";
import { reloadSshHosts } from "@/profiles/ssh-hosts";
import { holdsAnywhere } from "../access";
import { useAccess } from "../access-ui";
import type { MightyClient } from "../client";
import { describeError } from "../messages";
import { ErrorState } from "../states";
import type { DescribedError } from "@/tools/types";
import { OwnerIcon } from "../workspaces/OwnerChoice";
import { type OwnerKey, PERSONAL, SHARED, ownerKey, ownerLabel, ownerWire, workspaceNames, workspaceOf } from "../workspaces/owners";

/** Why the person cannot move `profile` to `to`, or `null` when they may (the server's rules, DOC-27 §3.4). */
export type MoveRefusal = "personal" | "notAdmin" | "notEditable" | "manage" | "personalToShared" | null;

export function moveRefusal(me: Pick<Me, "permissions" | "workspaces"> | null, profile: { owner?: ProfileRecord["owner"]; access?: string | undefined }, to: OwnerKey): MoveRefusal {
  const from = ownerKey(profile.owner);
  if (to === PERSONAL) return "personal";
  const editable = profile.access === undefined || profile.access === "owner" || profile.access === "edit";
  const ws = workspaceOf(to);
  if (ws) {
    if (!me?.workspaces.some((w) => w.id === ws && w.admin)) return "notAdmin";
    // A shared one also needs profiles.manage, as the server asks (`may_move`).
    if (from === SHARED && !holdsAnywhere(me, "profiles.manage")) return "manage";
    return editable ? null : "notEditable";
  }
  if (from === PERSONAL) return "personalToShared";
  return me && holdsAnywhere(me, "profiles.manage") ? null : "manage";
}

/** Whether the person may move `item` anywhere at all: Move… is offered only then. */
export function movable(me: Pick<Me, "permissions" | "workspaces"> | null, item: { owner?: ProfileRecord["owner"]; access?: string | undefined }): boolean {
  const from = ownerKey(item.owner);
  return [PERSONAL, ...(me?.workspaces ?? []).map((w) => `workspace:${w.id}`), SHARED].some((o) => o !== from && moveRefusal(me, item, o) === null);
}

export interface OwnerMoveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: MightyClient;
  /** What moves: a connection or an SSH host (exactly one). */
  profile?: ProfileRecord;
  host?: SshHostView;
  onMoved?: () => Promise<void> | void;
  /** Opens Add connection with this one's settings, owned by the person (no secrets). */
  onDuplicatePersonal?: (profile: ProfileRecord) => void;
}

export function OwnerMoveDialog({ open, onOpenChange, client, profile, host: movingHost, onMoved, onDuplicatePersonal }: OwnerMoveDialogProps) {
  const { t } = useTranslation("workspaces");
  const { me } = useAccess();
  const names = workspaceNames(me);
  const tree = useHopTree();
  const hostAccess = useHostAccess();
  const item = (profile ?? movingHost)!;
  const from = ownerKey(item.owner);
  const targets = useMemo(() => [PERSONAL, ...(me?.workspaces ?? []).map((w) => `workspace:${w.id}`), SHARED].filter((o) => o !== from), [me, from]);
  // A host something names stays where it is (the server refuses it, DOC-27 OQ 17 d).
  const hostInUse = movingHost !== undefined && movingHost.usedBy.length + movingHost.usedByHidden > 0;
  const firstAllowed = hostInUse ? null : (targets.find((o) => moveRefusal(me, item, o) === null) ?? null);
  const [to, setTo] = useState<OwnerKey | null>(firstAllowed);
  const [line, setLine] = useState<LineDraft>(directDraft);
  // What it is reached from stays only when the new owner owns it too: else one of theirs is chosen.
  const stored = (profile ?? movingHost)?.line;
  const above = stored?.from && stored.from.kind !== "server" ? tree.get(parentKey(stored.from)) : undefined;
  const needsLine = to !== null && stored?.from !== undefined && stored.from !== null && stored.from.kind !== "server" && above?.owner !== to;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<DescribedError | null>(null);
  useEffect(() => {
    if (!open) return;
    setTo(firstAllowed);
    setLine({ ...draftOfLine(stored), from: null });
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item.id]);

  const reasonText = (r: MoveRefusal, target: OwnerKey): string => {
    switch (r) {
      case "personal":
        return t(($) => $.move.refusedPersonal);
      case "notAdmin":
        return t(($) => $.move.refusedNotAdmin);
      case "notEditable":
        return t(($) => $.move.refusedNotEditable);
      case "manage":
        return t(($) => $.move.refusedManage);
      case "personalToShared":
        return t(($) => $.move.refusedPersonalToShared);
      default:
        return target === SHARED ? t(($) => $.move.toShared) : t(($) => $.move.toWorkspace);
    }
  };

  const kind = profile ? ({ kind: "connection", tool: profile.tool, fields: profile.fields } as const) : ({ kind: "sshHost" } as const);
  const ready = to !== null && (!needsLine || (line.from !== null && draftRefusal(kind, line) === null));
  const fromLabel = ownerLabel(from, names);

  const move = async () => {
    if (!to) return;
    setBusy(true);
    setError(null);
    try {
      const moved = needsLine ? { line: lineInput(line) } : {};
      if (profile) {
        await client.profiles.move({ id: profile.id, owner: ownerWire(to), ...moved });
      } else if (movingHost) {
        await client.sshHosts.move({ id: movingHost.id, owner: ownerWire(to), ...moved });
        await reloadSshHosts(client);
      }
      await onMoved?.();
      onOpenChange(false);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const nowhere = firstAllowed === null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="md">
      <DialogContent data-testid="owner-move">
        <DialogHeader>
          <DialogTitle>{t(($) => $.move.title, { name: item.name })}</DialogTitle>
          <DialogDescription>{from === PERSONAL ? (profile ? t(($) => $.move.fromPersonal) : t(($) => $.move.fromYours)) : t(($) => $.move.from, { owner: fromLabel })}</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-stack-md">
          <RadioGroup aria-label={t(($) => $.move.to)} value={to ?? ""} onValueChange={(v) => setTo(String(v))}>
            {targets.map((o) => {
              const refusal = moveRefusal(me, item, o);
              return (
                <label key={o} className="flex items-start gap-inline-sm" data-move-target={o} aria-disabled={refusal !== null || undefined}>
                  <RadioGroupItem value={o} disabled={refusal !== null} />
                  <span className="flex flex-col">
                    <span className={`flex items-center gap-inline-xs text-body-1 ${refusal ? "text-fg-disabled" : ""}`}>
                      <OwnerIcon owner={o} />
                      {ownerLabel(o, names)}
                      {refusal === "personal" && from !== PERSONAL ? <InfoHint label={t(($) => $.move.personalAbout)}>{t(($) => $.move.personalHint)}</InfoHint> : null}
                    </span>
                    <span className="text-caption-1 text-fg-muted">{reasonText(refusal, o)}</span>
                  </span>
                </label>
              );
            })}
          </RadioGroup>
          {nowhere ? (
            <Alert intent="info" data-testid="move-nowhere">
              <AlertTitle>{hostInUse ? t(($) => $.move.hostInUse) : t(($) => $.move.nowhere)}</AlertTitle>
              <AlertDescription>{hostInUse ? t(($) => $.move.hostInUseLine, { users: movingHost.usedBy.map((u) => u.name).join(", ") || String(movingHost.usedByHidden) }) : from === PERSONAL ? t(($) => $.move.nowherePersonal) : profile ? t(($) => $.move.nowhereLine) : t(($) => $.move.nowhereOther)}</AlertDescription>
            </Alert>
          ) : null}
          {!nowhere && needsLine ? (
            <ReachedFrom tree={tree} owner={to} name={item.name} kind={kind} draft={line} hostAccess={hostAccess} onChange={setLine} />
          ) : null}
          {!nowhere && to !== null && from === PERSONAL ? (
            <Alert intent="warning">
              <AlertTitle>{t(($) => $.move.noWayBack)}</AlertTitle>
              <AlertDescription>{t(($) => $.move.secretsMove)}</AlertDescription>
            </Alert>
          ) : null}
          {!nowhere && to !== null && from !== PERSONAL && profile ? (
            <Alert intent="warning">
              <AlertTitle>{t(($) => $.move.assignmentsGo)}</AlertTitle>
              <AlertDescription>{t(($) => $.move.assignmentsGoLine, { name: profile.name, owner: fromLabel })}</AlertDescription>
            </Alert>
          ) : null}
          {error ? <ErrorState error={error} /> : null}
        </DialogBody>
        <DialogFooter>
          {nowhere && from !== PERSONAL && profile && onDuplicatePersonal && me && holdsAnywhere(me, "profiles.personal") ? (
            <Button
              appearance="secondary"
              className="me-auto"
              onClick={() => {
                onOpenChange(false);
                onDuplicatePersonal(profile);
              }}
            >
              <Icon icon={Copy} /> {t(($) => $.move.duplicatePersonal)}
            </Button>
          ) : null}
          {nowhere ? (
            <Button appearance="primary" onClick={() => onOpenChange(false)}>
              {t(($) => $.action.close, { ns: "common" })}
            </Button>
          ) : (
            <>
              <Button appearance="secondary" onClick={() => onOpenChange(false)}>
                {t(($) => $.action.cancel, { ns: "common" })}
              </Button>
              <Button appearance="primary" loading={busy} disabled={!ready} onClick={() => void move()}>
                {t(($) => $.move.button, { owner: ownerLabel(to ?? from, names) })}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Profile dialogs (Mightyconsole spec §4): add, edit and duplicate in a Sheet with the tool's
// connection form; delete; export with "Include secrets" off by default; import with a choice per
// conflicting profile (Replace, Keep both, Skip); the confirmation for closing a busy tab.
import { useTranslation } from "react-i18next";
import { draftRefusal, ReachedFrom } from "../network/ReachedFrom";
import { useHopTree, useHostAccess } from "../network/useHopTree";
import { type LineDraft, changesWay, draftOfLine, directDraft } from "@/profiles/tree";
import { useContext, useEffect, useMemo, useState } from "react";
import { ServicesContext } from "@/app/client";
import { useSheetGuard } from "@/app/leave-guard";
import { SecretsProvider, useSecretsState, useShownSecrets, whenText, whoText } from "@/app/secret-control";
import { audienceText } from "@/app/sharing";
import { useAccess } from "@/app/access-ui";
import { OwnerChoice } from "@/app/workspaces/OwnerChoice";
import { type OwnerKey, PERSONAL, SHARED, ownerKey, ownerLabel, workspaceNames } from "@/app/workspaces/owners";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { FileInput } from "@/components/ui/file-input";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectItem } from "@/components/ui/select";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { RecordState } from "@/profiles/migrate";
import { type ProfileRecord, ulid } from "@/profiles/record";
import { testProfile } from "@/profiles/server";
import { secretsLostByTarget } from "@/profiles/targets";
import { type ImportChoice, type ImportPlan, ImportError, type SkipReason } from "@/profiles/transfer";
import type { TFunction } from "i18next";
import type { DescribedError, FieldErrors, ToolModule } from "@/tools/types";
import { describeError } from "@/app/messages";
import { ErrorState } from "@/app/states";
import { Icon } from "@/components/ui/icon";
import { PlugConnected } from "@/lib/icons";
import { HostKeyDialog } from "./HostKeyDialog";
import { HintLabel } from "@/app/form-parts";
import { InfoHint } from "@/components/ui/info-hint";
import { useFormat } from "@/i18n/format";

/** Label colours: the eight categorical colour roles of the tokens (spec §4.2), so every theme has them. */
export const PROFILE_COLORS = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5", "chart-6", "chart-7", "chart-8"] as const;

/** The text class of a label colour (spelled out so Tailwind sees every class). */
export const COLOR_CLASS: Record<string, string> = {
  "chart-1": "text-chart-1",
  "chart-2": "text-chart-2",
  "chart-3": "text-chart-3",
  "chart-4": "text-chart-4",
  "chart-5": "text-chart-5",
  "chart-6": "text-chart-6",
  "chart-7": "text-chart-7",
  "chart-8": "text-chart-8",
};

export interface ProfileSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tool: ToolModule;
  /** The record being edited or duplicated; a new profile without it. */
  base?: ProfileRecord;
  mode: "add" | "edit" | "duplicate";
  /** Names already used by this tool's other profiles. */
  takenNames: ReadonlySet<string>;
  /** The base record's load state; `newer` makes the sheet read-only. */
  recordState?: RecordState;
  /** Saves the form's record (its `secrets`: what was typed), removing the stored secrets named
   * in `remove`; `owner` is a new profile's owner. */
  onSave: (record: ProfileRecord, options: { remove: string[]; owner: OwnerKey; line: LineDraft }) => Promise<void>;
  /** A new profile's name, filled in (a link's missing profile). */
  name?: string;
  /** The signed-in person's id, so "Set by you" can be said. */
  self?: string;
  /** The owners a new profile may have (DOC-27 §3.7): no choice is shown with one. */
  owners?: readonly OwnerKey[];
  /** A new profile's owner when the sheet opens (Add connection to a workspace). */
  defaultOwner?: OwnerKey;
  /** How many people a shared profile of this tool reaches today, when known. */
  audience?: number | null;
}

/** A copy as a new profile (Duplicate as personal, DOC-27 §3.4) leaves the source's route and SSH host: they are its owner's. */
function withoutOwnerLinks(fields: Record<string, unknown>): Record<string, unknown> {
  const { routeId: _route, sshHostId: _host, ...rest } = structuredClone(fields);
  return rest;
}

/** A stored record's fields as the tree reads them: no route, and a Docker socket where a record still says SSH. */
function treeFields(tool: string, fields: Record<string, unknown>): Record<string, unknown> {
  const { routeId: _route, ...rest } = structuredClone(fields);
  if (tool !== "docker" || (rest["transport"] ?? "ssh") !== "ssh") return rest;
  const { sshHostId: _host, ...docker } = rest;
  return { ...docker, transport: "socket" };
}

/** The result of "Test connection". */
type TestState = { status: "idle" } | { status: "running" } | { status: "ok" } | { status: "failed"; error: DescribedError };

export function ProfileSheet({ open, onOpenChange, tool, base, mode, takenNames, recordState, onSave, name = "", self, owners = [PERSONAL], defaultOwner, audience = null }: ProfileSheetProps) {
  const services = useContext(ServicesContext);
  const { me } = useAccess();
  const { t } = useTranslation("dialogs");
  const { locale } = useFormat();
  // "Test connection" runs the tool's connect on the draft and disconnects.
  const client = services?.client;
  const fresh = () => {
    const defaults = tool.profile.defaults();
    if (!base) return { name, color: "", fields: defaults.fields, secrets: {} as Record<string, unknown>, extras: defaults.extras, line: directDraft() };
    return { name: mode === "edit" ? base.name : t(($) => $.profile.copyName, { name: base.name }), color: base.color ?? "", fields: mode === "add" ? withoutOwnerLinks(base.fields) : treeFields(tool.id, base.fields), secrets: {} as Record<string, unknown>, extras: structuredClone(base.extras), line: mode === "add" ? directDraft() : draftOfLine(base.line) };
  };
  const [draft, setDraft] = useState(fresh);
  const releaseGuard = useSheetGuard(open, draft);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const firstOwner = () => defaultOwner ?? owners[0] ?? PERSONAL;
  const [owner, setOwner] = useState<OwnerKey>(firstOwner);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState<TestState>({ status: "idle" });
  const [trusting, setTrusting] = useState(false);
  useEffect(() => {
    if (open) {
      setDraft(fresh());
      setErrors({});
      setRemoved(new Set());
      setOwner(firstOwner());
      setTest({ status: "idle" });
      setTrusting(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, base?.id, mode, name, defaultOwner]);
  const readOnly = recordState?.kind === "newer";
  // The secrets the server holds (never their values), less those the person removes.
  const stored = useMemo(() => new Set(base && mode !== "add" ? (base.storedSecrets ?? []).filter((k) => !removed.has(k)) : []), [base, mode, removed]);
  const tree = useHopTree();
  const hostAccess = useHostAccess();
  const lineOwner = mode === "add" ? owner : ownerKey(base?.owner);
  const kind = { kind: "connection" as const, tool: tool.id, fields: draft.fields };
  const refused = draftRefusal(kind, draft.line) !== null;
  // Another way takes the connection's secrets with it, unless they are typed again (DOC-29).
  const moved = base !== undefined && mode === "edit" && changesWay(base.line, draft.line);
  // A changed target takes the secrets sent to it unless they are entered again (DOC-25 §3.4.8): said before the save.
  const typedKeys = useMemo(() => new Set(Object.entries(draft.secrets).filter(([, v]) => typeof v === "string" && v !== "").map(([k]) => k)), [draft.secrets]);
  const lost = useMemo(
    () => new Set(moved ? [...stored].filter((k) => !typedKeys.has(k)) : base && mode === "edit" ? secretsLostByTarget(tool.id, base.fields, draft.fields, stored, typedKeys) : []),
    [base, mode, moved, tool.id, draft.fields, stored, typedKeys],
  );
  const { keys: shownKeys, shown } = useShownSecrets();
  const secretsState = useSecretsState({
    stored,
    info: base?.secretInfo ?? {},
    removed,
    ...(self ? { self } : {}),
    lost,
    shown,
    remove: (key) => setRemoved((r) => new Set([...r, key])),
    keep: (key) => setRemoved((r) => new Set([...r].filter((k) => k !== key))),
  });
  const hidden = (base && mode === "edit" ? (base.storedSecrets ?? []) : []).filter((k) => !shownKeys.has(k));

  const build = (): ProfileRecord => {
    const now = new Date().toISOString();
    const typed = Object.fromEntries(Object.entries(draft.secrets).filter(([, v]) => v !== "" && v !== undefined));
    return {
      id: mode === "edit" && base ? base.id : ulid(),
      tool: tool.id,
      version: tool.profile.version,
      name: draft.name.trim(),
      ...(draft.color ? { color: draft.color } : {}),
      createdAt: mode === "edit" && base ? base.createdAt : now,
      updatedAt: now,
      fields: draft.fields,
      secrets: typed,
      extras: draft.extras,
      storedSecrets: [...stored],
      ...(draft.line.from ? { line: { from: draft.line.from, method: draft.line.method, args: [], env: [], needsConfirmation: false, etag: "" } } : {}),
      ...(base?.etag && mode === "edit" ? { etag: base.etag } : {}),
    };
  };

  const save = async () => {
    const record = build();
    const next: FieldErrors = { ...tool.profile.validate(record) };
    if (record.name === "") next["name"] = t(($) => $.profile.nameRequired);
    else if (takenNames.has(record.name)) next["name"] = t(($) => $.profile.nameTaken, { tool: tool.label, name: record.name });
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    try {
      await onSave(record, { remove: [...removed], owner, line: draft.line });
      releaseGuard();
    } finally {
      setSaving(false);
    }
  };

  /** Checks the fields, then connects with the draft and disconnects at once. */
  const runTest = async (record = build()) => {
    if (!client) return;
    const next: FieldErrors = { ...tool.profile.validate(record) };
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setTest({ status: "running" });
    try {
      await testProfile(client, record, base && mode !== "add" ? base.id : undefined, mode === "add" || changesWay(base?.line, draft.line) ? draft.line : undefined);
      setTest({ status: "ok" });
    } catch (e) {
      const error = describeError(e);
      setTest({ status: "failed", error });
      if (error.hostKey && tool.trustHostKey) setTrusting(true);
    }
  };
  const failedKey = test.status === "failed" ? test.error.hostKey : undefined;

  const title = mode === "add" ? t(($) => $.profile.addTitle, { tool: tool.label }) : mode === "duplicate" ? t(($) => $.profile.duplicateTitle, { name: base?.name ?? "" }) : t(($) => $.profile.editTitle, { name: base?.name ?? "" });
  const sharedProfile = mode === "edit" && base?.owner?.kind === "shared";
  return (
    <Sheet open={open} onOpenChange={onOpenChange} size="md">
      <SheetContent>
        <SheetHeader>
          <SheetTitle>
            {title}
            {sharedProfile ? (
              <Badge variant="neutral" className="ms-inline-sm align-middle">
                {t(($) => $.profile.shared)}
              </Badge>
            ) : null}
            {mode === "edit" && base?.owner?.kind === "workspace" ? (
              <Badge variant="neutral" className="ms-inline-sm align-middle" data-testid="workspace-badge">
                {ownerLabel(ownerKey(base.owner), workspaceNames(me))}
              </Badge>
            ) : null}
          </SheetTitle>
          <SheetDescription>
            {t(($) => $.profile.lead)}{" "}
            <InfoHint label={t(($) => $.profile.aboutLabel)}>{t(($) => $.profile.about)}</InfoHint>
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          <form
            id="profile-form"
            className="flex flex-col gap-stack-md"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            {readOnly ? (
              <Alert intent="warning">
                <AlertTitle>{t(($) => $.profile.newerTitle)}</AlertTitle>
                <AlertDescription>{t(($) => $.profile.newerLine, { version: recordState.kind === "newer" ? recordState.version : "" })}</AlertDescription>
              </Alert>
            ) : null}
            <Field invalid={errors["name"] !== undefined}>
              <FieldLabel>{t(($) => $.profile.name)}</FieldLabel>
              <Input value={draft.name} onValueChange={(name) => setDraft((d) => ({ ...d, name }))} disabled={readOnly} required />
              {errors["name"] ? <FieldError match>{errors["name"]}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel>{t(($) => $.profile.colour)}</FieldLabel>
              <Select aria-label={t(($) => $.profile.colour)} items={[{ value: "none", label: t(($) => $.profile.colourNone) }, ...PROFILE_COLORS.map((c) => ({ value: c, label: t(($) => $.profile.colourN, { n: c.slice(6) }) }))]} value={draft.color || "none"} onValueChange={(v) => setDraft((d) => ({ ...d, color: v === "none" ? "" : String(v) }))} disabled={readOnly}>
                <SelectItem value="none">{t(($) => $.profile.colourNone)}</SelectItem>
                {PROFILE_COLORS.map((c) => (
                  <SelectItem key={c} value={c}>
                    <span className="flex items-center gap-inline-xs"><span aria-hidden="true" className={`${COLOR_CLASS[c]} text-body-1`}>●</span>{t(($) => $.profile.colourN, { n: c.slice(6) })}</span>
                  </SelectItem>
                ))}
              </Select>
            </Field>
            <SecretsProvider value={secretsState}>
            <tool.ConnectionForm
              fields={draft.fields}
              secrets={draft.secrets}
              storedSecrets={stored}
              errors={errors}
              disabled={readOnly}
              {...(mode === "edit" && base ? { profileId: base.id } : {})}
              {...(services ? { client: services.client } : {})}
              owner={lineOwner}
              reachedFrom={draft.line.from}
              draft={build}
              onFields={(patch) => setDraft((d) => ({ ...d, fields: { ...d.fields, ...patch } }))}
              onSecrets={(patch) => setDraft((d) => ({ ...d, secrets: { ...d.secrets, ...patch } }))}
            />
            </SecretsProvider>
            <ReachedFrom
              tree={tree}
              owner={lineOwner}
              name={draft.name.trim() || tool.label}
              kind={kind}
              draft={draft.line}
              stored={base?.line?.env}
              hostAccess={hostAccess}
              disabled={readOnly}
              onChange={(line) => setDraft((d) => ({ ...d, line }))}
            />
            {lost.size > 0 ? (
              <Alert intent="warning" data-testid="secrets-lost">
                <AlertTitle>{t(($) => $.profile.lostTitle, { keys: [...lost].join(", ") })}</AlertTitle>
                <AlertDescription>{t(($) => $.profile.lostLine)}</AlertDescription>
              </Alert>
            ) : null}
            {hidden.length > 0 ? (
              <Field>
                <HintLabel hint={t(($) => $.profile.other.hint)}>{t(($) => $.profile.other.label)}</HintLabel>
                <FieldDescription>{t(($) => $.profile.other.lead)}</FieldDescription>
                <ul className="flex flex-col gap-stack-xs">
                  {hidden.map((key) => (
                    <li key={key} className="flex items-center gap-inline-sm" data-secret-other={key}>
                      <span className="text-body-1">{key}</span>
                      <span className="text-caption-1 text-fg-muted">
                        {removed.has(key) ? t(($) => $.profile.other.removedOnSave) : base?.secretInfo?.[key] ? (base.secretInfo[key]!.setBy === self ? t(($) => $.profile.other.setByYou, { when: whenText(base.secretInfo[key]!.setAt, locale) }) : t(($) => $.profile.other.setBy, { who: whoText(base.secretInfo[key]!.setBy), when: whenText(base.secretInfo[key]!.setAt, locale) })) : t(($) => $.profile.other.set)}
                      </span>
                      <Button appearance="secondary" size="small" className="ms-auto" disabled={readOnly} onClick={() => setRemoved((r) => (r.has(key) ? new Set([...r].filter((k) => k !== key)) : new Set([...r, key])))}>
                        {removed.has(key) ? t(($) => $.profile.other.keep) : t(($) => $.profile.other.remove)}
                      </Button>
                    </li>
                  ))}
                </ul>
              </Field>
            ) : null}
            {mode === "add" ? <OwnerChoice what="connection" owners={owners.includes(owner) ? owners : [owner, ...owners]} value={owner} onChange={(o) => { setOwner(o); setDraft((d) => ({ ...d, line: directDraft() })); }} disabled={readOnly} describe={(o) => (o === SHARED && audience !== null ? audienceText(audience) : undefined)} /> : null}
            {test.status === "ok" ? (
              <Alert intent="success">
                <AlertTitle>{t(($) => $.profile.test.worksTitle)}</AlertTitle>
                <AlertDescription>{draft.name.trim() ? t(($) => $.profile.test.worksNamed, { name: draft.name.trim() }) : t(($) => $.profile.test.works)}</AlertDescription>
              </Alert>
            ) : test.status === "failed" ? (
              <ErrorState error={test.error} {...(failedKey && tool.trustHostKey ? { onTrust: () => setTrusting(true) } : {})} />
            ) : null}
          </form>
        </SheetBody>
        <HostKeyDialog
          open={trusting && failedKey !== undefined}
          name={draft.name.trim() || tool.label}
          target={tool.targetOf?.(build()) ?? draft.name}
          details={failedKey ?? null}
          onCancel={() => setTrusting(false)}
          onTrust={(key) => {
            setTrusting(false);
            if (!tool.trustHostKey || !client) return;
            const record = build();
            void tool
              .trustHostKey(client, record, key)
              .then(() => runTest(record))
              .catch((e: unknown) => setTest({ status: "failed", error: describeError(e) }));
          }}
        />
        <SheetFooter>
          {client ? (
            <Button appearance="secondary" className="me-auto" loading={test.status === "running"} disabled={readOnly || refused} onClick={() => void runTest()}>
              <Icon icon={PlugConnected} /> {t(($) => $.profile.test.button)}
            </Button>
          ) : null}
          <Button appearance="secondary" onClick={() => onOpenChange(false)}>{t(($) => $.action.cancel, { ns: "common" })}</Button>
          <Button appearance="primary" loading={saving} disabled={readOnly || refused} onClick={() => void save()}>
            {t(($) => $.profile.save)}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function DeleteProfileDialog({ name, open, onCancel, onDelete }: { name: string; open: boolean; onCancel: () => void; onDelete: () => void }) {
  const { t } = useTranslation("dialogs");
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(($) => $.delete.title, { name })}</AlertDialogTitle>
          <AlertDialogDescription>{t(($) => $.delete.line)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t(($) => $.action.cancel, { ns: "common" })}</AlertDialogCancel>
          <AlertDialogAction appearance="danger" onClick={onDelete}>
            {t(($) => $.delete.button)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CloseTabDialog({ title, open, onCancel, onClose }: { title: string; open: boolean; onCancel: () => void; onClose: () => void }) {
  const { t } = useTranslation("shell");
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(($) => $.closeTab.title, { title })}</AlertDialogTitle>
          <AlertDialogDescription>{t(($) => $.closeTab.detail)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t(($) => $.action.cancel, { ns: "common" })}</AlertDialogCancel>
          <AlertDialogAction appearance="primary" onClick={onClose}>
            {t(($) => $.strip.closeTab)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Leaving a tab whose sheet has changes that are not saved (DOC-21 §3.7, TSK-105). */
export function DiscardChangesDialog({ open, onKeep, onDiscard, description }: { open: boolean; onKeep: () => void; onDiscard: () => void; description?: string | undefined }) {
  const { t } = useTranslation("dialogs");
  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onKeep()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(($) => $.discard.title)}</AlertDialogTitle>
          <AlertDialogDescription>{description ?? t(($) => $.discard.line)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t(($) => $.discard.keep)}</AlertDialogCancel>
          <AlertDialogAction appearance="danger" onClick={onDiscard}>
            {t(($) => $.discard.button)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** `withSecrets`: the records hold secret values (the browser's own, before they move to the server). */
export function ExportDialog({ open, onOpenChange, count, onExport, withSecrets = false }: { open: boolean; onOpenChange: (open: boolean) => void; count: number; onExport: (includeSecrets: boolean) => void; withSecrets?: boolean }) {
  const { t } = useTranslation("dialogs");
  const [includeSecrets, setIncludeSecrets] = useState(false);
  useEffect(() => {
    if (open) setIncludeSecrets(false);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(($) => $.export.title, { count })}</DialogTitle>
          <DialogDescription>
            {t(($) => $.export.lead)}{" "}
            <InfoHint label={t(($) => $.export.aboutLabel)}>{t(($) => $.export.about)}</InfoHint>
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-stack-md">
          {withSecrets ? (
            <Field orientation="horizontal">
              <Checkbox checked={includeSecrets} onCheckedChange={(v) => setIncludeSecrets(v === true)} />
              <FieldLabel>{t(($) => $.export.includeSecrets)}</FieldLabel>
            </Field>
          ) : null}
          {includeSecrets ? (
            <Alert intent="warning">
              <AlertTitle>{t(($) => $.export.plainTitle)}</AlertTitle>
              <AlertDescription>{t(($) => $.export.plainLine)}</AlertDescription>
            </Alert>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button appearance="secondary" />}>{t(($) => $.action.cancel, { ns: "common" })}</DialogClose>
          <Button appearance="primary" onClick={() => onExport(includeSecrets)}>
            {t(($) => $.export.button)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const CHOICES: readonly ImportChoice[] = ["replace", "keepBoth", "skip"];

function choiceLabel(t: TFunction<"dialogs">, choice: ImportChoice): string {
  if (choice === "replace") return t(($) => $.import.replace);
  return choice === "keepBoth" ? t(($) => $.import.keepBoth) : t(($) => $.import.skipChoice);
}

function importErrorText(t: TFunction<"dialogs">, code: ImportError["code"] | "unreadable"): string {
  switch (code) {
    case "unreadable":
      return t(($) => $.import.error.unreadable);
    case "notJson":
      return t(($) => $.import.error.notJson);
    case "notExport":
      return t(($) => $.import.error.notExport);
    case "newer":
      return t(($) => $.import.error.newer);
    case "noProfiles":
      return t(($) => $.import.error.noProfiles);
  }
}

function skipText(t: TFunction<"dialogs">, reason: SkipReason): string {
  switch (reason.code) {
    case "invalid":
      return t(($) => $.import.skip.invalid);
    case "unknownTool":
      return t(($) => $.import.skip.unknownTool, { tool: reason.tool });
    case "newer":
      return t(($) => $.import.skip.newer, { version: reason.version });
    case "migrate":
      return t(($) => $.import.skip.migrate, { message: reason.message });
  }
}

export interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Plans the import of a file's text; throws ImportError when it is not an export. */
  plan: (text: string) => ImportPlan;
  onImport: (plan: ImportPlan) => Promise<void>;
  toolLabel: (id: string) => string;
}

export function ImportDialog({ open, onOpenChange, plan: makePlan, onImport, toolLabel }: ImportDialogProps) {
  const { t } = useTranslation("dialogs");
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [error, setError] = useState<ImportError["code"] | "unreadable" | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setPlan(null);
      setError(null);
    }
  }, [open]);
  const read = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    try {
      setPlan(makePlan(await file.text()));
      setError(null);
    } catch (e) {
      setPlan(null);
      setError(e instanceof ImportError ? e.code : "unreadable");
    }
  };
  const choose = (index: number, choice: ImportChoice) => setPlan((p) => (p ? { ...p, rows: p.rows.map((r, i) => (i === index ? { ...r, choice } : r)) } : p));
  const importable = plan?.rows.filter((r) => r.skipReason === null && r.choice !== "skip").length ?? 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange} size="lg">
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(($) => $.import.title)}</DialogTitle>
          <DialogDescription>{t(($) => $.import.lead)}</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-stack-md">
          <Field>
            <HintLabel hint={t(($) => $.import.fileHint)}>{t(($) => $.import.file)}</HintLabel>
            <FileInput accept=".json,application/json" onFilesChange={(files) => void read(files)} />
            <FieldDescription>{t(($) => $.import.fileLead)}</FieldDescription>
          </Field>
          {error ? (
            <Alert intent="danger">
              <AlertTitle>{t(($) => $.import.cannot)}</AlertTitle>
              <AlertDescription>{importErrorText(t, error)}</AlertDescription>
            </Alert>
          ) : null}
          {plan ? (
            <>
              <p className="text-body-1 text-fg-muted">{plan.includesSecrets ? t(($) => $.import.includesSecrets) : t(($) => $.import.noSecrets)}</p>
              <Table aria-label={t(($) => $.import.table)}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t(($) => $.import.profile)}</TableHead>
                    <TableHead>{t(($) => $.import.tool)}</TableHead>
                    <TableHead>{t(($) => $.import.what)}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {plan.rows.map((row, i) => (
                    <TableRow key={`${row.record.id}-${i}`}>
                      <TableCell>{row.record.id === "" && row.record.name === "(unnamed)" ? t(($) => $.import.unnamed) : row.record.name}</TableCell>
                      <TableCell>{row.record.tool ? toolLabel(row.record.tool) : "—"}</TableCell>
                      <TableCell wrap>
                        {row.skipReason !== null ? (
                          <span className="text-fg-muted">{t(($) => $.import.skipped, { reason: skipText(t, row.skipReason) })}</span>
                        ) : row.conflict === null ? (
                          t(($) => $.import.new)
                        ) : (
                          <RadioGroup aria-label={t(($) => $.import.conflict, { name: row.record.name, existing: row.conflict.name })} value={row.choice} onValueChange={(v) => choose(i, v as ImportChoice)} className="flex-row gap-inline-md">
                            {CHOICES.map((c) => (
                              <label key={c} className="flex items-center gap-inline-xs text-body-1">
                                <RadioGroupItem value={c} />
                                {choiceLabel(t, c)}
                              </label>
                            ))}
                          </RadioGroup>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button appearance="secondary" />}>{t(($) => $.action.cancel, { ns: "common" })}</DialogClose>
          <Button
            appearance="primary"
            disabled={importable === 0}
            loading={busy}
            onClick={() => {
              if (!plan) return;
              setBusy(true);
              void onImport(plan).finally(() => setBusy(false));
            }}
          >
            {importable > 0 ? t(($) => $.import.buttonN, { n: importable }) : t(($) => $.import.button)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


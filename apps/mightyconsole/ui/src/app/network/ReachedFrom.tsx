// "Reached from" in the form of a thing (DOC-29, mockup form-*): where it is reached from, how when
// there is more than one way, the method's fields and the path. The same line the map edits; the
// server checks it again on save.
import { useTranslation } from "react-i18next";
import { HintLabel } from "@/app/form-parts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectGroup, SelectGroupLabel, SelectItem } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { EnvInput, EnvView, LineMethod, Parent } from "@/gen/api";
import { Add, Delete } from "@/lib/icons";
import { type Kind, type LineDraft, type Tree, type TreeNode, lineRefusal, methodsFrom, needsHostAccess, parentChoices, parentKey, parentThing, pathOf, takesPath, thingKey, unconfirmed, withFrom, withMethod } from "@/profiles/tree";
import { LinePath, type PathStep } from "./LinePath";
import { methodLabel } from "./labels";

const NOTHING = "nothing";

export interface ReachedFromProps {
  /** The owner's SSH hosts and proxies (connections may be in it too). */
  tree: Tree;
  owner: string;
  /** The saved thing's key; absent for a new one. */
  selfKey?: string | undefined;
  /** What the path ends at, as typed. */
  name: string;
  kind: Kind;
  draft: LineDraft;
  /** The saved line's variables: which secrets are set. */
  stored?: readonly EnvView[] | undefined;
  /** Whether the person holds `profiles.hostAccess`. */
  hostAccess: boolean;
  disabled?: boolean;
  onChange: (draft: LineDraft) => void;
}

/** Why the draft cannot be saved, or `null`: the form turns Test and Save off. */
export function draftRefusal(kind: Kind, draft: LineDraft): ReturnType<typeof lineRefusal> {
  return draft.from ? lineRefusal(kind, draft.from, draft.method) : null;
}

export function ReachedFrom({ tree, owner, selfKey, name, kind, draft, stored, hostAccess, disabled = false, onChange }: ReachedFromProps) {
  const { t } = useTranslation("network");
  if (kind.kind === "connection" && !takesPath(kind.tool)) {
    return (
      <Field>
        <FieldLabel>{t(($) => $.from.label)}</FieldLabel>
        <FieldDescription>{t(($) => $.refusal.directOnly)}</FieldDescription>
      </Field>
    );
  }
  const choices = parentChoices(tree, owner, selfKey);
  const hosts = choices.filter((c) => c.node.thing.kind === "sshHost");
  const proxies = choices.filter((c) => c.node.thing.kind === "proxy");
  const from = draft.from;
  const parent = from ? tree.get(parentKey(from)) : undefined;
  const refusal = draftRefusal(kind, draft);
  const methods = from ? methodsFrom(from).filter((m) => lineRefusal(kind, from, m) === null) : [];

  const detail = (n: TreeNode): string => {
    if (n.detail) return n.detail;
    const p = n.line?.from ? parentThing(n.line.from) : null;
    if (n.line?.from && !p) return t(($) => $.from.parentFrom, { name: t(($) => $.from.server) });
    const above = p ? tree.get(thingKey(p)) : undefined;
    return above ? t(($) => $.from.parentFrom, { name: above.name }) : t(($) => $.from.parentUnreached);
  };
  const choose = (value: string) => {
    if (value === NOTHING) return;
    if (value === "server") return onChange(withFrom(draft, { kind: "server" }));
    const node = tree.get(value);
    if (node && node.thing.kind !== "connection") onChange(withFrom(draft, { kind: node.thing.kind, id: node.thing.id } as Parent));
  };
  const items = (list: typeof choices) =>
    list.map(({ node, loop }) => (
      <SelectItem key={thingKey(node.thing)} value={thingKey(node.thing)} disabled={loop}>
        <span className="flex min-w-0 items-center gap-inline-sm">
          <span>{node.name}</span>
          <span className="ms-auto text-caption-1 text-fg-muted">{loop ? t(($) => $.from.loop, { name }) : detail(node)}</span>
        </span>
      </SelectItem>
    ));

  const above = from && from.kind !== "server" ? pathOf(tree, parentKey(from)).steps : [];
  const steps: PathStep[] = [
    ...above.flatMap((n): PathStep[] => (n.line ? [{ name: n.name, method: n.line.method, ...(unconfirmed(n.line) ? { state: "waiting" as const } : {}) }] : [])),
    { name, method: draft.method },
  ];

  return (
    <>
      <Field>
        <HintLabel hint={t(($) => $.from.hint)}>{t(($) => $.from.label)}</HintLabel>
        <Select
          aria-label={t(($) => $.from.label)}
          items={[{ value: "server", label: t(($) => $.from.server) }, ...choices.map((c) => ({ value: thingKey(c.node.thing), label: c.node.name }))]}
          value={from ? parentKey(from) : null}
          placeholder={t(($) => $.from.choose)}
          disabled={disabled}
          onValueChange={(v) => typeof v === "string" && choose(v)}
        >
          <SelectItem value="server">
            <span className="flex min-w-0 items-center gap-inline-sm">
              <span>{t(($) => $.from.server)}</span>
              <span className="ms-auto text-caption-1 text-fg-muted">{t(($) => $.from.serverWays)}</span>
            </span>
          </SelectItem>
          {hosts.length > 0 ? (
            <SelectGroup>
              <SelectGroupLabel>{t(($) => $.from.hosts)}</SelectGroupLabel>
              {items(hosts)}
            </SelectGroup>
          ) : null}
          {proxies.length > 0 ? (
            <SelectGroup>
              <SelectGroupLabel>{t(($) => $.from.proxies)}</SelectGroupLabel>
              {items(proxies)}
            </SelectGroup>
          ) : null}
        </Select>
        <FieldDescription>{t(($) => $.from.ownersOnly)}</FieldDescription>
      </Field>
      {from?.kind === "server" && methods.length > 1 ? <How t={t} methods={methods} draft={draft} onChange={onChange} disabled={disabled} off={hostAccess ? [] : methods.filter(needsHostAccess)} /> : null}
      {from && from.kind !== "server" && methods.length > 1 ? <How t={t} methods={methods} draft={draft} onChange={onChange} disabled={disabled} off={[]} /> : null}
      {from?.kind === "server" && !hostAccess && methods.length > 1 ? <p className="text-caption-1 text-fg-muted">{t(($) => $.refusal.hostAccess)}</p> : null}
      {refusal === "socketProxy" ? (
        <Alert intent="danger">
          <AlertTitle>{t(($) => $.refusal.socketProxyTitle)}</AlertTitle>
          <AlertDescription>{t(($) => $.refusal.socketProxy)}</AlertDescription>
        </Alert>
      ) : refusal === "socketMethod" ? (
        <Alert intent="danger">
          <AlertDescription>{t(($) => $.refusal.socketMethod)}</AlertDescription>
        </Alert>
      ) : null}
      {draft.method === "command" ? <CommandFields draft={draft} stored={stored} disabled={disabled} onChange={onChange} /> : null}
      {draft.method === "sshCommand" ? (
        <Field>
          <FieldLabel>{t(($) => $.field.command, { host: parent?.name ?? "" })}</FieldLabel>
          <Input value={draft.command} onValueChange={(command) => onChange({ ...draft, command })} className="font-mono" spellCheck={false} disabled={disabled} />
          <FieldDescription>{t(($) => $.field.commandHint)}</FieldDescription>
        </Field>
      ) : null}
      {from && !refusal ? <LinePath steps={steps} /> : null}
    </>
  );
}

function How({ t, methods, draft, off, disabled, onChange }: { t: ReturnType<typeof useTranslation<"network">>["t"]; methods: LineMethod[]; draft: LineDraft; off: LineMethod[]; disabled: boolean; onChange: (d: LineDraft) => void }) {
  return (
    <Field>
      <FieldLabel>{t(($) => $.from.how)}</FieldLabel>
      <ToggleGroup aria-label={t(($) => $.from.how)} value={[draft.method]} onValueChange={(v) => v[0] && onChange(withMethod(draft, v[0] as LineMethod))} disabled={disabled}>
        {methods.map((m) => (
          <ToggleGroupItem key={m} value={m} disabled={off.includes(m)}>
            {methodLabel(t, m)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Field>
  );
}

function CommandFields({ draft, stored, disabled, onChange }: { draft: LineDraft; stored: readonly EnvView[] | undefined; disabled: boolean; onChange: (d: LineDraft) => void }) {
  const { t } = useTranslation("network");
  const env = (next: EnvInput[]) => onChange({ ...draft, env: next });
  return (
    <>
      <Field>
        <FieldLabel>{t(($) => $.field.program)}</FieldLabel>
        <Input value={draft.program} onValueChange={(program) => onChange({ ...draft, program })} className="font-mono" spellCheck={false} disabled={disabled} />
        <FieldDescription>{t(($) => $.field.programHint)}</FieldDescription>
      </Field>
      <Field>
        <FieldLabel>{t(($) => $.field.args)}</FieldLabel>
        <Textarea value={draft.args} onValueChange={(args) => onChange({ ...draft, args })} rows={3} className="font-mono" spellCheck={false} disabled={disabled} />
        <FieldDescription>{t(($) => $.field.argsHint)}</FieldDescription>
      </Field>
      <Field>
        <HintLabel hint={t(($) => $.field.envHint)}>{t(($) => $.field.env)}</HintLabel>
        <div className="flex flex-col gap-stack-xs">
          {draft.env.map((v, i) => {
            const set = stored?.find((s) => s.name === v.name)?.set ?? false;
            const update = (patch: Partial<EnvInput>) => env(draft.env.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            return (
              <div key={i} className="flex items-center gap-inline-xs">
                <Input aria-label={t(($) => $.field.envName, { n: i + 1 })} value={v.name} onValueChange={(name) => update({ name })} className="font-mono" spellCheck={false} disabled={disabled} />
                {v.secret ? (
                  <PasswordInput aria-label={t(($) => $.field.envValue, { n: i + 1 })} value={v.value ?? ""} onValueChange={(value) => update({ value: value === "" ? null : value })} placeholder={set ? t(($) => $.field.envSet) : t(($) => $.field.envUnset)} autoComplete="off" disabled={disabled} />
                ) : (
                  <Input aria-label={t(($) => $.field.envValue, { n: i + 1 })} value={v.value ?? ""} onValueChange={(value) => update({ value })} spellCheck={false} disabled={disabled} />
                )}
                <label className="flex items-center gap-inline-xs text-caption-1">
                  <Checkbox checked={v.secret} onCheckedChange={(c) => update({ secret: c === true, value: c === true ? null : "" })} disabled={disabled} />
                  {t(($) => $.field.envSecret)}
                </label>
                <IconButton aria-label={t(($) => $.field.envRemove, { n: i + 1 })} size="small" appearance="subtle" onClick={() => env(draft.env.filter((_, j) => j !== i))} disabled={disabled}>
                  <Icon icon={Delete} />
                </IconButton>
              </div>
            );
          })}
          <Button appearance="secondary" size="small" className="self-start" onClick={() => env([...draft.env, { name: "", secret: false, value: "" }])} disabled={disabled}>
            <Icon icon={Add} /> {t(($) => $.field.envAdd)}
          </Button>
        </div>
      </Field>
      <Field>
        <FieldLabel>{t(($) => $.field.cwd)}</FieldLabel>
        <Input value={draft.cwd} onValueChange={(cwd) => onChange({ ...draft, cwd })} placeholder={t(($) => $.field.cwdPlaceholder)} className="font-mono" spellCheck={false} disabled={disabled} />
      </Field>
    </>
  );
}

// A proxy's editor (DOC-23 (ac), DOC-29 mockup form-proxy): its address, login and Reached from.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Textarea } from "@/components/ui/textarea";
import type { ImpactOutput, ProxyKind, ProxyView } from "@/gen/api";
import { ImpactDialog } from "./ImpactDialog";
import { ReachedFrom } from "./ReachedFrom";
import { draftSteps, storedSteps, useHopTree, useHostAccess } from "./useHopTree";
import { type ProxyDraft, type ProxyErrors, DEFAULT_PROXY_PORT, emptyProxyDraft, proxyChangesBelow, proxyDraftOf, proxyUrl, saveProxy, validateProxy } from "@/profiles/routes";
import type { MightyClient } from "../client";
import { describeError } from "../messages";
import { ErrorState } from "../states";
import type { DescribedError } from "@/tools/types";
import { HintLabel } from "@/app/form-parts";
import { type OwnerKey, ownerKey } from "../workspaces/owners";

export interface ProxyFormProps {
  client: MightyClient;
  kind: ProxyKind;
  owner: OwnerKey;
  base?: ProxyView | undefined;
  onSaved: (proxy: ProxyView) => void;
  onCancel?: () => void;
}

export function ProxyForm({ client, kind, owner, base, onSaved, onCancel }: ProxyFormProps) {
  const [draft, setDraft] = useState<ProxyDraft>(() => (base ? proxyDraftOf(base) : { ...emptyProxyDraft(kind), owner }));
  const [errors, setErrors] = useState<ProxyErrors>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<DescribedError | null>(null);
  const set = (patch: Partial<ProxyDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const [impact, setImpact] = useState<ImpactOutput | null>(null);
  const tree = useHopTree();
  const hostAccess = useHostAccess();
  const stored = base?.secrets.some((s) => s.field === "password" && s.set) ?? false;
  const save = async (impactSeen?: number) => {
    const next = validateProxy(draft);
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setSaving(true);
    setError(null);
    try {
      if (base && impactSeen === undefined && proxyChangesBelow(draft, base)) {
        const below = await client.lines.impact({ thing: { kind: "proxy", id: base.id } });
        if (below.total > 0) {
          setImpact(below);
          return;
        }
      }
      onSaved(await saveProxy(client, draft, base, impactSeen));
    } catch (e) {
      setError(describeError(e));
    } finally {
      setSaving(false);
    }
  };
  const port = draft.port.trim() === "" ? DEFAULT_PROXY_PORT[draft.kind] : Number(draft.port);
  return (
    <fieldset className="flex flex-col gap-stack-sm rounded-md border border-border-subtle p-inset-sm" aria-label={base ? `Edit proxy ${base.name}` : "New proxy"}>
      <div className="grid grid-cols-2 gap-inline-md">
        <Field invalid={errors.name !== undefined}>
          <FieldLabel>Proxy name</FieldLabel>
          <Input value={draft.name} onValueChange={(name) => set({ name })} placeholder="proxy-corp" autoComplete="off" />
          {errors.name ? <FieldError match>{errors.name}</FieldError> : null}
        </Field>
        {draft.kind === "httpConnect" ? (
          <Field orientation="horizontal" className="self-end">
            <Checkbox checked={draft.tls} onCheckedChange={(v) => set({ tls: v === true })} />
            <FieldLabel>https:// to the proxy</FieldLabel>
          </Field>
        ) : (
          <span />
        )}
        <Field invalid={errors.host !== undefined}>
          <FieldLabel>Host</FieldLabel>
          <Input value={draft.host} onValueChange={(host) => set({ host })} placeholder="proxy.corp" autoComplete="off" spellCheck={false} />
          {errors.host ? <FieldError match>{errors.host}</FieldError> : null}
        </Field>
        <Field invalid={errors.port !== undefined}>
          <FieldLabel>Port</FieldLabel>
          <Input inputMode="numeric" value={draft.port} onValueChange={(p) => set({ port: p })} placeholder={String(DEFAULT_PROXY_PORT[draft.kind])} />
          {errors.port ? <FieldError match>{errors.port}</FieldError> : null}
        </Field>
        <Field invalid={errors.username !== undefined}>
          <FieldLabel>Username</FieldLabel>
          <Input value={draft.username} onValueChange={(username) => set({ username })} placeholder="No login" autoComplete="off" />
          {errors.username ? <FieldError match>{errors.username}</FieldError> : null}
        </Field>
        <Field>
          <HintLabel hint="It stays with the proxy, and everything reached through it uses it.">Password</HintLabel>
          <PasswordInput value={draft.password} onValueChange={(password) => set({ password })} placeholder={stored ? "Set (type to replace)" : "Not set"} autoComplete="off" />
          <FieldDescription>Write-only.</FieldDescription>
        </Field>
      </div>
      {draft.kind === "httpConnect" && draft.tls ? (
        <Field invalid={errors.caPem !== undefined}>
          <FieldLabel>Pinned CA (PEM)</FieldLabel>
          <Textarea value={draft.caPem} onValueChange={(caPem) => set({ caPem })} rows={3} spellCheck={false} placeholder="-----BEGIN CERTIFICATE----- (the system's roots when empty)" />
          <FieldDescription>Checked against the proxy's name, {draft.host.trim() || "the host"}.</FieldDescription>
          {errors.caPem ? <FieldError match>{errors.caPem}</FieldError> : null}
        </Field>
      ) : null}
      <p className="text-caption-1 text-fg-muted">
        {proxyUrl({ kind: draft.kind, tls: draft.tls, host: draft.host.trim() || "host", port: Number.isFinite(port) ? port : 0 })}
        {base && base.usedBy.length + base.usedByHidden > 1 ? ` · a change applies to everything reached through it (${base.usedBy.length + base.usedByHidden})` : ""}
      </p>
      <ReachedFrom
        tree={tree}
        owner={base ? ownerKey(base.owner) : draft.owner}
        selfKey={base ? `proxy/${base.id}` : undefined}
        name={draft.name.trim() || "proxy"}
        kind={{ kind: "proxy" }}
        draft={draft.line}
        stored={base?.line?.env}
        hostAccess={hostAccess}
        onChange={(line) => set({ line })}
      />
      <ImpactDialog
        impact={impact}
        name={base?.name ?? ""}
        now={base ? storedSteps(tree, `proxy/${base.id}`) : []}
        after={draftSteps(tree, draft.name.trim(), draft.line)}
        onCancel={() => setImpact(null)}
        onConfirm={() => {
          const seen = impact?.total;
          setImpact(null);
          void save(seen);
        }}
      />
      {error ? <ErrorState error={error} /> : null}
      <div className="flex justify-end gap-inline-sm">
        {onCancel ? <Button appearance="secondary" onClick={onCancel}>Cancel</Button> : null}
        <Button appearance="primary" loading={saving} onClick={() => void save()}>
          Save proxy
        </Button>
      </div>
    </fieldset>
  );
}

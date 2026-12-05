// The Docker connection form (Mightyconsole spec §10.1, DOC-23 §6, TSK-114 frames
// routes-docker-ssh, routes-docker-socket, routes-docker-tcp-tls and routes-docker-tcp-plain):
// a Transport control on top, then the transport's own fields.
//
// - SSH (TSK-144): the SSH host to log into, chosen from Settings → SSH hosts (or made here with
//   New SSH host…), a summary of it, and the Docker socket on it. The address, user, key and
//   trusted host key are the host's.
// - Local socket: a path on the server's machine with the usual places in a menu, and the plain
//   warning that whoever can open the page is root on that machine (DOC-23 §11.4).
// - TCP: host and port, Use TLS (the pinned CA, the client certificate, its key as a write-only
//   secret, the server name; no "skip verification"), or without TLS the danger alert and the
//   tick that accepts it for this profile (DOC-23 (u)).
//
// Connect through (routes) comes with TSK-117. The profile's name and colour are the shell's.
import { type ReactNode, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Code } from "@/components/ui/code";
import { DescriptionList, DescriptionListDetails, DescriptionListItem, DescriptionListTerm } from "@/components/ui/description-list";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Select, SelectItem } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ChevronDown, Globe, HardDrive } from "@/lib/icons";
import { useSshHosts } from "@/profiles/ssh-hosts";
import type { ConnectionFormProps } from "../types";
import { DEFAULT_SOCKET, DEFAULT_TCP_PORT, DEFAULT_TLS_PORT, type DockerTransport, TRANSPORTS, TRANSPORT_LABELS, USUAL_SOCKETS, acceptanceOf, tlsOf, transportFields, transportOf, unencryptedAccepted, withTransport } from "./profile";
import { HintLabel } from "@/app/form-parts";

const str = (value: unknown): string => (typeof value === "string" ? value : "");

const TRANSPORT_ICONS = { socket: HardDrive, tcp: Globe } as const;

export function ConnectionForm(props: ConnectionFormProps) {
  const { fields, onFields, disabled } = props;
  const transport = transportOf(fields);
  // What the person typed for a transport they left, to give back if they return to it.
  const left = useRef<Partial<Record<DockerTransport, Record<string, unknown>>>>({});
  const choose = (next: DockerTransport) => {
    if (next === transport) return;
    left.current[transport] = transportFields(fields);
    const after = withTransport(fields, next, left.current[next]);
    // The sheet merges a patch: the fields `after` drops go up as undefined (left out of the JSON).
    const cleared = Object.fromEntries(Object.keys(fields).map((k) => [k, undefined]));
    onFields({ ...cleared, ...after });
  };
  return (
    <>
      <Field>
        <FieldLabel>Transport</FieldLabel>
        <ToggleGroup aria-label="Transport" value={[transport]} onValueChange={(v) => v[0] && choose(v[0] as DockerTransport)} disabled={disabled}>
          {TRANSPORTS.map((t) => (
            <ToggleGroupItem key={t} value={t}>
              <Icon icon={TRANSPORT_ICONS[t]} /> {TRANSPORT_LABELS[t]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <FieldDescription>Over SSH is a socket reached from an SSH host.</FieldDescription>
      </Field>
      {transport === "socket" ? <SocketFields {...props} /> : <TcpFields {...props} />}
    </>
  );
}

function SocketFields({ fields, errors, onFields, disabled, reachedFrom }: ConnectionFormProps) {
  const host = useSshHosts().find((h) => reachedFrom?.kind === "sshHost" && h.id === reachedFrom.id);
  const local = reachedFrom?.kind !== "sshHost";
  return (
    <>
      <Field invalid={errors["socketPath"] !== undefined}>
        <HintLabel hint="~ is the home of the user running mightyconsole-server, in this field only. A host's sshd must forward Unix sockets.">Socket path</HintLabel>
        <div className="flex gap-inline-sm">
          <Input className="min-w-0 flex-1 font-mono" value={str(fields["socketPath"])} onValueChange={(v) => onFields({ socketPath: v })} placeholder={DEFAULT_SOCKET} disabled={disabled} autoComplete="off" spellCheck={false} required />
          {local ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button appearance="secondary" disabled={disabled} />}>
              Usual places <Icon icon={ChevronDown} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" aria-label="Usual sockets">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Usual places on the server's machine</DropdownMenuLabel>
                {USUAL_SOCKETS.map((s) => (
                  <DropdownMenuItem key={s.path} onClick={() => onFields({ socketPath: s.path })}>
                    <span className="flex min-w-0 flex-col">
                      <span className="font-mono">{s.path}</span>
                      <span className="text-caption-1 text-fg-muted">{s.label}</span>
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          ) : null}
        </div>
        <FieldDescription>{local ? "A Unix socket or named pipe on this server's machine." : `On ${host?.name ?? "the SSH host"}.`}</FieldDescription>
        {errors["socketPath"] ? <FieldError match>{errors["socketPath"]}</FieldError> : null}
      </Field>
      {local ? (
      <Alert intent="warning">
        <AlertTitle>Whoever can open this page is root on the server's machine.</AlertTitle>
        <AlertDescription>
          Docker's socket gives full control of the machine that runs Mightyconsole. Saving a profile like this needs the <Code>profiles.hostAccess</Code> permission (administrators by default).
        </AlertDescription>
      </Alert>
      ) : null}
    </>
  );
}

function TcpFields({ fields, secrets, storedSecrets, errors, onFields, onSecrets, disabled }: ConnectionFormProps) {
  const tls = tlsOf(fields);
  const setTls = (patch: Partial<typeof tls>) => onFields({ tls: { ...tls, ...patch } });
  const error = (key: string) => (errors[key] ? <FieldError match>{errors[key]}</FieldError> : null);
  const accepted = unencryptedAccepted(fields);
  const recorded = acceptanceOf(fields);
  // The acceptance is for one Engine: another host or port asks for it again (the server too).
  const target = (patch: Record<string, unknown>) => onFields(recorded ? { ...patch, unencrypted: undefined } : patch);
  const port = fields["port"];
  const name = str(fields["host"]).trim() || "this host";
  return (
    <>
      <div className="flex flex-wrap gap-inline-md">
        <Field className="min-w-0 flex-1" invalid={errors["host"] !== undefined}>
          <FieldLabel>Host</FieldLabel>
          <Input className="font-mono" value={str(fields["host"])} onValueChange={(v) => target({ host: v })} placeholder="docker.example.internal" disabled={disabled} autoComplete="off" spellCheck={false} required />
          {error("host")}
        </Field>
        <Field className="min-w-0 flex-1" invalid={errors["port"] !== undefined}>
          <FieldLabel>Port</FieldLabel>
          <NumberInput aria-label="Port" value={typeof port === "number" ? port : null} min={1} max={65535} onValueChange={(v) => target({ port: v ?? undefined })} placeholder={String(tls.enabled ? DEFAULT_TLS_PORT : DEFAULT_TCP_PORT)} disabled={disabled} />
          <FieldDescription>2376 with TLS, 2375 without.</FieldDescription>
          {error("port")}
        </Field>
      </div>
      <Field>
        <HintLabel about="Use TLS" hint="Verifies the daemon against the pinned CA and signs in with a client certificate (dockerd --tlsverify).">
          <Switch checked={tls.enabled} onCheckedChange={(enabled) => setTls({ enabled })} disabled={disabled} /> Use TLS
        </HintLabel>
        <FieldDescription>{tls.enabled ? "Pinned CA and a client certificate (--tlsverify)." : "Off: everything travels in clear text."}</FieldDescription>
      </Field>
      {tls.enabled ? (
        <>
          <Field invalid={errors["tls.caPem"] !== undefined}>
            <FieldLabel>CA certificate (PEM)</FieldLabel>
            <Textarea value={tls.caPem} onValueChange={(v) => setTls({ caPem: v })} rows={3} spellCheck={false} placeholder="-----BEGIN CERTIFICATE-----" disabled={disabled} />
            <FieldDescription>Pinned for this host: only this CA is trusted.</FieldDescription>
            {error("tls.caPem")}
          </Field>
          <Field invalid={errors["tls.clientCertPem"] !== undefined}>
            <FieldLabel>Client certificate (PEM)</FieldLabel>
            <Textarea value={tls.clientCertPem} onValueChange={(v) => setTls({ clientCertPem: v })} rows={3} spellCheck={false} placeholder="-----BEGIN CERTIFICATE-----" disabled={disabled} />
            {error("tls.clientCertPem")}
          </Field>
          <Field invalid={errors["tls.clientKeyPem"] !== undefined}>
            <FieldLabel>Client key (PEM)</FieldLabel>
            <Textarea
              value={str(secrets["clientKeyPem"])}
              onValueChange={(v) => onSecrets({ clientKeyPem: v })}
              rows={3}
              spellCheck={false}
              placeholder={storedSecrets.has("clientKeyPem") ? "Set (paste to replace)" : "Not set"}
              disabled={disabled}
            />
            <FieldDescription>A profile secret: write-only, never shown again.</FieldDescription>
            {error("tls.clientKeyPem")}
          </Field>
          <Field>
            <HintLabel hint="There is no option to skip verification.">Server name</HintLabel>
            <Input className="font-mono" value={tls.serverName} onValueChange={(v) => setTls({ serverName: v })} placeholder="The host" disabled={disabled} autoComplete="off" spellCheck={false} />
            <FieldDescription>Only when the certificate names another host.</FieldDescription>
          </Field>
        </>
      ) : (
        <Alert intent="danger">
          <AlertTitle>Unencrypted: anyone on the network who reaches this port is root on that host.</AlertTitle>
          <AlertDescription>
            <span className="flex flex-col gap-stack-sm">
              <span>Nothing is encrypted or authenticated. Use it only for a host on a network you fully control, or turn TLS on.</span>
              <Field invalid={errors["unencrypted"] !== undefined}>
                <FieldLabel className="flex items-center gap-inline-sm text-body-1-strong">
                  <Checkbox checked={accepted} onCheckedChange={(on) => onFields({ unencrypted: on === true ? { accepted: true } : undefined })} disabled={disabled} />I understand, and I accept this for {name}
                </FieldLabel>
                {recorded && accepted ? <FieldDescription>Accepted on {recorded.at.slice(0, 10)}; it is recorded with the profile.</FieldDescription> : null}
                {error("unencrypted")}
              </Field>
            </span>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}

// Reading and confirming a command (mockup safe-confirm, DOC-23 (bm)): what runs, where, and what
// goes through it. `lines.confirm` names the line's etag, so only the line shown is confirmed.
import { useTranslation } from "react-i18next";
import { AlertDialog, AlertDialogBody, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Code } from "@/components/ui/code";
import type { LineView } from "@/gen/api";

export interface ConfirmCommandProps {
  /** The line to read; `null`: closed. */
  line: LineView | null;
  name: string;
  /** The machine it runs on. */
  runsOn: string;
  /** `host:port` of the thing, for `{host}` and `{port}`. */
  address: string;
  /** What is reached through it. */
  below: readonly string[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmCommand({ line, name, runsOn, address, below, busy, onCancel, onConfirm }: ConfirmCommandProps) {
  const { t } = useTranslation("network");
  const at = address.lastIndexOf(":");
  const host = at > 0 ? address.slice(0, at).replace(/^\[|\]$/g, "") : address;
  const port = at > 0 ? address.slice(at + 1) : "";
  const fill = (s: string) => s.replaceAll("{host}", host || "{host}").replaceAll("{port}", port || "{port}");
  const written = line ? (line.method === "command" ? [line.program ?? "", ...line.args].map((a) => (/\s/.test(a) || a === "" ? JSON.stringify(a) : a)).join(" ") : (line.command ?? "")) : "";
  return (
    <AlertDialog open={line !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(($) => $.confirm.title, { name })}</AlertDialogTitle>
          <AlertDialogDescription>{t(($) => $.confirm.runsOn, { host: runsOn })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogBody className="flex flex-col gap-stack-sm">
          <Code className="break-all">{fill(written)}</Code>
          <p className="text-caption-1">
            {t(($) => $.confirm.written)} <Code className="break-all">{written}</Code>
          </p>
          {line && line.env.length > 0 ? <p className="text-caption-1">{t(($) => $.confirm.env, { names: line.env.map((v) => v.name).join(", ") })}</p> : null}
          {line?.cwd ? <p className="text-caption-1">{t(($) => $.confirm.cwd, { path: line.cwd })}</p> : null}
          {below.length > 0 ? <p className="text-caption-1">{t(($) => $.confirm.usedBy, { names: below.join(", ") })}</p> : null}
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel>{t(($) => $.impact.cancel)}</AlertDialogCancel>
          <Button appearance="primary" loading={busy} onClick={onConfirm}>
            {t(($) => $.confirm.button)}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

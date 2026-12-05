// The impact check (DOC-29, mockup safe-impact): before a change to the way or the address of a
// thing others are reached through is saved, what it reaches, and the path now and after.
import { useTranslation } from "react-i18next";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogBody, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import type { ImpactOutput } from "@/gen/api";
import { LinePath, type PathStep } from "./LinePath";

export interface ImpactDialogProps {
  /** What `lines.impact` answered; `null`: closed. */
  impact: ImpactOutput | null;
  name: string;
  now: readonly PathStep[];
  after: readonly PathStep[];
  onCancel: () => void;
  /** Saves with `impactSeen` = `impact.total`. */
  onConfirm: () => void;
}

export function ImpactDialog({ impact, name, now, after, onCancel, onConfirm }: ImpactDialogProps) {
  const { t } = useTranslation("network");
  return (
    <AlertDialog open={impact !== null} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t(($) => $.impact.title, { name })}</AlertDialogTitle>
          <AlertDialogDescription>{t(($) => $.impact.count, { count: impact?.total ?? 0 })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogBody className="flex flex-col gap-stack-sm">
          <ul className="flex flex-col gap-stack-xs text-body-1" data-testid="impact-list">
            {impact?.affected.map((item) => (
              <li key={`${item.thing.kind}/${item.thing.id}`}>{item.name}</li>
            ))}
            {impact && impact.hidden > 0 ? <li className="text-fg-muted">{t(($) => $.impact.hidden, { count: impact.hidden })}</li> : null}
          </ul>
          <span className="text-caption-1 text-fg-muted">{t(($) => $.impact.now)}</span>
          <LinePath steps={now} />
          <span className="text-caption-1 text-fg-muted">{t(($) => $.impact.after)}</span>
          <LinePath steps={after} />
          <Alert intent="warning">
            <AlertTitle>{t(($) => $.impact.keptTitle)}</AlertTitle>
            <AlertDescription>{t(($) => $.impact.kept)}</AlertDescription>
          </Alert>
        </AlertDialogBody>
        <AlertDialogFooter>
          <AlertDialogCancel>{t(($) => $.impact.cancel)}</AlertDialogCancel>
          <Button appearance="primary" onClick={onConfirm}>
            {t(($) => $.impact.confirm)}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

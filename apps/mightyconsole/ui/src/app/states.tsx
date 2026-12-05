// The states every screen implements (Mightyconsole spec §3.5): Disconnected, Loading, Empty,
// Error and Live, as shared components the shell and the tools use.
import { LinePath, type PathStep } from "./network/LinePath";
import { hopTitle } from "@/profiles/routes";
import type { ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Alert, AlertActions, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Code } from "@/components/ui/code";
import { EmptyState, EmptyStateActions, EmptyStateDescription, EmptyStateIcon, EmptyStateTitle } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { Skeleton } from "@/components/ui/skeleton";
import { PlugDisconnected } from "@/lib/icons";
import type { DescribedError, LiveState } from "@/tools/types";
import { AccessNotice, useRefusals } from "./access-ui";
import { remedyOf } from "./messages";
import { errorHeadline } from "@/i18n/errors";
import { type Format, useFormat } from "@/i18n/format";
import type { TFunction } from "i18next";

/** "Through host-c: …" over the path, the failing step marked and the ones after it faded. */
function FailedPath({ path, index, hop }: { path: readonly PathStep[]; index: number; hop: string }) {
  const { t: te } = useTranslation("errors");
  // The hops net-route counts are the steps that are not plain TCP; past the last one, the connection itself.
  const counted = path.flatMap((s, i) => (s.method === "tcp" ? [] : [i]));
  const failed = counted[index] ?? path.length - 1;
  const name = path[Math.max(0, failed - 1)]?.name ?? "";
  return (
    <span className="my-stack-xs block overflow-x-auto" data-testid="error-path">
      <span className="block text-caption-1">
        <Trans t={te} i18nKey={($) => $.through} values={{ name, hop }} components={{ b: <b /> }} />
      </span>
      <LinePath steps={path.map((s, i) => (i === failed ? { ...s, state: "failed" } : i > failed ? { ...s, state: "waiting" } : s))} />
    </span>
  );
}

/** "Connect to orders-dev": the tab's content is dimmed and nothing is fetched. */
export function DisconnectedState({ name, onConnect, busy = false }: { name: string; onConnect: () => void; busy?: boolean }) {
  const { t } = useTranslation("common");
  return (
    <EmptyState className="m-auto">
      <EmptyStateIcon>
        <Icon icon={PlugDisconnected} />
      </EmptyStateIcon>
      <EmptyStateTitle render={<p />}>{t(($) => $.disconnected.title, { name })}</EmptyStateTitle>
      <EmptyStateDescription>{t(($) => $.disconnected.description)}</EmptyStateDescription>
      <EmptyStateActions>
        <Button appearance="primary" onClick={onConnect} loading={busy}>
          {t(($) => $.action.connect)}
        </Button>
      </EmptyStateActions>
    </EmptyState>
  );
}

/** Three skeleton rows in a list. */
export function LoadingRows({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="flex flex-col gap-stack-sm p-inset-sm">
      <Skeleton variant="text" />
      <Skeleton variant="text" />
      <Skeleton variant="text" />
    </div>
  );
}

/** One line of empty text with the action that fills the list. */
export function EmptyLine({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <p className="flex items-center gap-inline-sm p-inset-sm text-body-1 text-fg-muted">
      {children}
      {action}
    </p>
  );
}

/** The ToolError in place of the content, with its remote code, Details and remedy (spec §2.6). */
export function ErrorState({
  error,
  onRetry,
  onEditProfile,
  onRefresh,
  onTrust,
  path,
}: {
  error: DescribedError;
  onRetry?: () => void;
  onEditProfile?: () => void;
  onRefresh?: () => void;
  onTrust?: () => void;
  /** The profile's path (DOC-29, mockup state-failed): `error.hop` counts the steps that are not plain TCP. */
  path?: readonly PathStep[] | undefined;
}) {
  const { t, i18n } = useTranslation("common");
  const { t: te } = useTranslation("errors");
  const remedy = remedyOf(error);
  const refuse = useRefusals();
  const refusal = error.denied ? refuse(error.denied) : null;
  if (refusal) return <AccessNotice refusal={refusal} className="m-inset-md" />;
  // English shows the server's message as the headline, as it always did. Another language puts a
  // headline from the kind or code over it and keeps the message verbatim, marked English (OQ 4); a
  // local error (no code) is already in the UI's language.
  const fromServer = error.code !== undefined && i18n.resolvedLanguage !== "en";
  const description = error.code === "Unavailable" && !error.kind ? te(($) => $.unreachable) : error.description;
  return (
    <Alert intent="danger" className="m-inset-md">
      <AlertTitle>{fromServer ? errorHeadline(te, error) : error.title}</AlertTitle>
      <AlertDescription>
        {fromServer ? (
          <span lang="en" className="block">
            {error.title}
          </span>
        ) : null}
        {description ? <span>{description} </span> : null}
        {path && error.hop ? <FailedPath path={path} index={error.hop.index} hop={hopTitle(error.hop)} /> : null}
        {error.remoteCode ? (
          <span>
            <Trans t={te} i18nKey={($) => $.remoteCode} values={{ code: error.remoteCode }} components={{ code: <Code /> }} />{" "}
          </span>
        ) : null}
        {error.correlationId ? (
          <details>
            <summary>{te(($) => $.details)}</summary>
            {error.code ? <span>{error.code} · </span> : null}
            <Trans t={te} i18nKey={($) => $.correlationId} values={{ id: error.correlationId }} components={{ code: <Code /> }} />
          </details>
        ) : null}
      </AlertDescription>
      <AlertActions>
        {remedy === "retry" && onRetry ? (
          <Button appearance="primary" size="small" onClick={onRetry}>
            {t(($) => $.action.retry)}
          </Button>
        ) : null}
        {(remedy === "editProfile" || remedy === "retry") && onEditProfile ? (
          <Button size="small" appearance="secondary" onClick={onEditProfile}>
            {t(($) => $.action.editProfile)}
          </Button>
        ) : null}
        {remedy === "trust" && onTrust ? (
          <Button appearance="primary" size="small" onClick={onTrust}>
            {t(($) => $.action.reviewHostKey)}
          </Button>
        ) : null}
        {remedy === "refresh" && onRefresh ? (
          <Button appearance="primary" size="small" onClick={onRefresh}>
            {t(($) => $.action.refresh)}
          </Button>
        ) : null}
      </AlertActions>
    </Alert>
  );
}

/**
 * The text of a live state: "Live · 1,240 msg/s · 3 dropped", "Paused · 10,000 buffered". `unit`
 * is the rate's unit in the UI's language ("msg/s" when absent). An end reason the UI knows is
 * translated; any other (a server's message) is shown as it came.
 */
export function liveText(t: TFunction<"common">, fmt: Format, live: LiveState, unit?: string): string {
  switch (live.status) {
    case "live": {
      const parts: string[] = [t(($) => $.live.live)];
      if (live.ratePerSec !== undefined) parts.push(t(($) => $.live.rate, { rate: fmt.count(live.ratePerSec), unit: unit ?? t(($) => $.live.messagesPerSecond) }));
      if (live.dropped) parts.push(t(($) => $.live.dropped, { dropped: fmt.count(live.dropped) }));
      return parts.join(" · ");
    }
    case "paused":
      return t(($) => $.live.paused, { buffered: fmt.count(live.buffered ?? 0) });
    case "ended":
      return t(($) => $.live.ended, { reason: endReason(t, live.reason) });
  }
}

function endReason(t: TFunction<"common">, reason: string | undefined): string {
  switch (reason) {
    case undefined:
    case "stopped":
      return t(($) => $.live.reason.stopped);
    case "done":
      return t(($) => $.live.reason.done);
    default:
      return reason;
  }
}

/** `liveText` bound to the UI's language, for a component. */
export function useLiveText(): (live: LiveState, unit?: string) => string {
  const { t } = useTranslation("common");
  const fmt = useFormat();
  return (live, unit) => liveText(t, fmt, live, unit);
}

/** The Live badge of a live view. */
export function LiveBadge({ live, unit }: { live: LiveState; unit?: string }) {
  const text = useLiveText();
  const variant = live.status === "live" ? "success" : live.status === "paused" ? "warning" : "neutral";
  return (
    <Badge appearance="tint" variant={variant} role="status" aria-live="polite">
      {text(live, unit)}
    </Badge>
  );
}

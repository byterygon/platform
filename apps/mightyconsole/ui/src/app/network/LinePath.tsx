// The path figure (mockup connection-tree): the walk from this server to one thing, each step
// naming the method into it. A step that cannot run yet (a command nobody confirmed) is faded, a
// failing one is marked.
import { useTranslation } from "react-i18next";
import { Icon } from "@/components/ui/icon";
import type { LineMethod } from "@/gen/api";
import { cn } from "@/lib/cn";
import { ArrowRight, Server } from "@/lib/icons";
import { methodLabel } from "./labels";

export interface PathStep {
  name: string;
  method: LineMethod;
  state?: "waiting" | "failed" | undefined;
}

export function LinePath({ steps, className }: { steps: readonly PathStep[]; className?: string }) {
  const { t } = useTranslation("network");
  const server = t(($) => $.from.server);
  const spoken = [server, ...steps.map((s) => t(($) => $.path.step, { method: methodLabel(t, s.method), name: s.name }))].join(t(($) => $.path.separator));
  return (
    <div role="img" aria-label={t(($) => $.path.label, { steps: spoken })} className={cn("flex flex-wrap items-center gap-inline-xs text-caption-1", className)}>
      <span className="flex items-center gap-inline-xs rounded-md border border-border-subtle bg-layer px-inset-xs py-stack-xs">
        <Icon icon={Server} /> {server}
      </span>
      {steps.map((s, i) => (
        <span key={`${i}-${s.name}`} className="flex items-center gap-inline-xs">
          <span className="flex items-center gap-inline-xs text-fg-muted">
            {methodLabel(t, s.method)} <Icon icon={ArrowRight} />
          </span>
          <span
            data-state={s.state}
            className={cn("rounded-md border border-border-subtle bg-layer px-inset-xs py-stack-xs", s.state === "waiting" && "border-dashed text-fg-muted", s.state === "failed" && "border-danger text-danger")}
          >
            {s.name}
          </span>
        </span>
      ))}
    </div>
  );
}

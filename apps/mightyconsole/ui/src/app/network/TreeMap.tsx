// The map itself (mockup net-tree, net-drag, net-unconfirmed): one line into each thing, labelled
// with how it is opened. Drag a node to move it; drag from the dot of this server, a host or a
// proxy to the thing it should reach. The panel's Reached from is the keyboard's way to the same.
import { type PointerEvent as ReactPointerEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import type { IconDefinition } from "@/lib/icons";
import { focusRing } from "@/lib/control";
import { cn } from "@/lib/cn";
import { Globe, Server, WindowConsole } from "@/lib/icons";
import { SERVER_KEY, type Tree, parentKey, pathOf, thingKey, unconfirmed, waitingAt } from "@/profiles/tree";
import { NODE_H, NODE_W, type Point } from "./layout";
import { methodLabel } from "./labels";

export interface TreeMapProps {
  tree: Tree;
  positions: Readonly<Record<string, Point>>;
  selected: string | null;
  onSelect: (key: string | null) => void;
  onMove: (key: string, to: Point) => void;
  /** A line dragged from `from` (a key, or this server) onto `to`. */
  onLink: (from: string, to: string) => void;
  /** Whether a line dragged from `from` may be dropped on `to`: the others are dimmed. */
  canDrop?: ((from: string, to: string) => boolean) | undefined;
  /** The tool mark of each connection, by key. */
  marks?: Readonly<Record<string, IconDefinition>> | undefined;
}

type Drag = { kind: "node"; key: string; dx: number; dy: number; moved: boolean } | { kind: "line"; from: string; x: number; y: number };

export function TreeMap({ tree, positions, selected, onSelect, onMove, onLink, marks = {}, canDrop }: TreeMapProps) {
  const { t } = useTranslation("network");
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const at = (ev: ReactPointerEvent): Point => {
    const r = box.current!.getBoundingClientRect();
    return { x: ev.clientX - r.left + box.current!.scrollLeft, y: ev.clientY - r.top + box.current!.scrollTop };
  };
  const keys = [SERVER_KEY, ...tree.keys()];
  const pos = (key: string): Point => positions[key] ?? { x: 12, y: 12 };
  const under = (p: Point) => keys.find((k) => p.x >= pos(k).x && p.x <= pos(k).x + NODE_W && p.y >= pos(k).y && p.y <= pos(k).y + NODE_H);

  // The path to the selected thing lights up.
  const lit = new Set(selected ? pathOf(tree, selected).steps.map((n) => thingKey(n.thing)) : []);
  const lines = [...tree.values()].flatMap((n) => {
    const from = n.line?.from;
    if (!from) return [];
    const key = thingKey(n.thing);
    const parent = parentKey(from);
    if (parent !== SERVER_KEY && !tree.has(parent)) return [];
    const a = pos(parent);
    const b = pos(key);
    return [{ key, x1: a.x + NODE_W, y1: a.y + NODE_H / 2, x2: b.x, y2: b.y + NODE_H / 2, method: n.line!.method, wait: unconfirmed(n.line) }];
  });
  const width = Math.max(...keys.map((k) => pos(k).x)) + NODE_W + 24;
  const height = Math.max(...keys.map((k) => pos(k).y)) + NODE_H + 24;

  const down = (ev: ReactPointerEvent) => {
    const target = ev.target as Element;
    const handle = target.closest<HTMLElement>("[data-handle]")?.dataset["handle"];
    const key = target.closest<HTMLElement>("[data-node]")?.dataset["node"];
    if (handle) {
      ev.preventDefault();
      setDrag({ kind: "line", from: handle, ...at(ev) });
    } else if (key) {
      const p = at(ev);
      setDrag({ kind: "node", key, dx: p.x - pos(key).x, dy: p.y - pos(key).y, moved: false });
    } else onSelect(null);
  };
  const move = (ev: ReactPointerEvent) => {
    if (!drag) return;
    const p = at(ev);
    if (drag.kind === "line") return setDrag({ ...drag, ...p });
    const to = { x: Math.max(0, p.x - drag.dx), y: Math.max(0, p.y - drag.dy) };
    if (!drag.moved && Math.hypot(to.x - pos(drag.key).x, to.y - pos(drag.key).y) < 4) return;
    setDrag({ ...drag, moved: true });
    onMove(drag.key, to);
  };
  const up = (ev: ReactPointerEvent) => {
    setDrag(null);
    if (!drag) return;
    if (drag.kind === "line") {
      const over = under(at(ev));
      if (over && over !== SERVER_KEY && over !== drag.from) onLink(drag.from, over);
    }
  };

  return (
    <div ref={box} role="group" aria-label={t(($) => $.map.label)} className="relative min-h-panel-xs min-w-0 flex-1 touch-none overflow-auto rounded-md border border-border-subtle bg-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up}>
      <div className="relative" style={{ width, height }}>
        <svg className="pointer-events-none absolute inset-0 size-full fill-none stroke-border" aria-hidden="true">
          {/* The dot grid (TSK-205). */}
          <pattern id="map-dots" width="16" height="16" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" className="fill-border stroke-0" />
          </pattern>
          <rect data-testid="map-grid" width="100%" height="100%" fill="url(#map-dots)" className="stroke-0" />
          {lines.map((l) => {
            const mx = l.x1 + (l.x2 - l.x1) / 2;
            return <path key={l.key} data-line={l.key} d={`M${l.x1} ${l.y1} C ${mx} ${l.y1}, ${mx} ${l.y2}, ${l.x2} ${l.y2}`} className={cn("stroke-2", lit.has(l.key) && "stroke-accent", l.wait && "stroke-warning")} strokeDasharray={l.wait ? "4 4" : undefined} />;
          })}
          {drag?.kind === "line" ? <path d={`M${pos(drag.from).x + NODE_W} ${pos(drag.from).y + NODE_H / 2} L ${drag.x} ${drag.y}`} className="stroke-accent stroke-2" strokeDasharray="4 4" /> : null}
        </svg>
        {lines.map((l) => (
          <span key={l.key} className="pointer-events-none absolute -translate-x-full -translate-y-1/2 whitespace-nowrap rounded-sm bg-canvas px-inset-xs text-caption-2 text-fg-muted" style={{ left: l.x2 - 4, top: l.y2 }}>
            {l.wait ? t(($) => $.map.notConfirmed) : methodLabel(t, l.method)}
          </span>
        ))}
        {keys.map((key) => {
          const node = tree.get(key);
          const name = node ? node.name : t(($) => $.from.server);
          const waiting = node ? waitingAt(tree, key) : undefined;
          const unreached = node !== undefined && pathOf(tree, key).status === "unreached";
          const icon = !node ? Server : node.thing.kind === "proxy" ? Globe : (marks[key] ?? WindowConsole);
          const parent = !node || node.thing.kind !== "connection";
          return (
            <div key={key} className={cn("absolute", drag?.kind === "line" && drag.from !== key && canDrop && !canDrop(drag.from, key) && "opacity-40")} style={{ left: pos(key).x, top: pos(key).y, width: NODE_W, height: NODE_H }}>
              <button
                type="button"
                data-node={key}
                aria-pressed={selected === key}
                onClick={() => onSelect(node ? key : null)}
                className={cn("flex size-full items-center gap-inline-sm rounded-md border border-border-subtle bg-layer px-inset-sm text-start", focusRing, selected === key && "border-accent", unreached && "border-dashed")}
              >
                <Icon icon={icon} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-body-1-strong">{name}</span>
                  {node?.address ? <span className="truncate text-caption-2 text-fg-muted">{node.address}</span> : null}
                </span>
                {unreached ? (
                  <Badge variant="warning" className="ms-auto">
                    {t(($) => $.map.unreached)}
                  </Badge>
                ) : waiting && thingKey(waiting.thing) !== key ? (
                  <Badge variant="warning" className="ms-auto">
                    {t(($) => $.map.waiting)}
                  </Badge>
                ) : null}
              </button>
              {parent ? <span data-handle={key} aria-hidden="true" className="absolute -end-inline-xs top-1/2 size-icon-xs -translate-y-1/2 cursor-crosshair rounded-full border border-accent bg-layer" /> : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

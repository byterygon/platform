// Where the map draws each thing: a column per step from this server, a row per thing in the order
// of its parent, so lines do not cross more than they must. Positions a person dragged to stay in
// this browser (DOC-29 "Screens").
import { SERVER_KEY, type Tree, parentKey, pathOf, thingKey } from "@/profiles/tree";

export const NODE_W = 176;
export const NODE_H = 48;
// Room between columns for the longest method label.
const COLUMN = 288;
const ROW = 70;

export interface Point {
  x: number;
  y: number;
}

export function layout(tree: Tree, moved: Readonly<Record<string, Point>> = {}): Record<string, Point> {
  const out: Record<string, Point> = { [SERVER_KEY]: moved[SERVER_KEY] ?? { x: 12, y: 12 } };
  const columns: string[][] = [];
  for (const node of tree.values()) {
    const path = pathOf(tree, thingKey(node.thing));
    // A thing reached from nothing sits in the first column, with no line into it.
    const depth = path.status === "ok" ? path.steps.length : 1;
    (columns[depth] ??= []).push(thingKey(node.thing));
  }
  const row: Record<string, number> = { [SERVER_KEY]: 0 };
  for (const [depth, keys] of columns.entries()) {
    if (!keys) continue;
    const above = (k: string) => {
      const from = tree.get(k)?.line?.from;
      return from ? (row[parentKey(from)] ?? 0) : Number.MAX_SAFE_INTEGER;
    };
    keys.sort((a, b) => above(a) - above(b) || tree.get(a)!.name.localeCompare(tree.get(b)!.name));
    for (const [i, key] of keys.entries()) {
      row[key] = i;
      out[key] = moved[key] ?? { x: 12 + depth * COLUMN, y: 12 + i * ROW };
    }
  }
  return out;
}

const KEY = "mightyconsole.network-map.v2";

export interface MapLocal {
  positions: Record<string, Point>;
  /** The after-migration notice was dismissed. */
  noticed: boolean;
}

const isPoint = (v: unknown): v is Point => typeof v === "object" && v !== null && typeof (v as Point).x === "number" && typeof (v as Point).y === "number";

/** A private window or blocked storage leaves the map working with the defaults. */
export function loadLocal(): MapLocal {
  try {
    const data = JSON.parse(globalThis.localStorage.getItem(KEY) ?? "{}") as Partial<MapLocal>;
    return { positions: Object.fromEntries(Object.entries(data.positions ?? {}).filter(([, p]) => isPoint(p))), noticed: data.noticed === true };
  } catch {
    return { positions: {}, noticed: false };
  }
}

export function saveLocal(local: MapLocal): void {
  try {
    globalThis.localStorage.setItem(KEY, JSON.stringify(local));
  } catch {
    // Quota or a blocked store: the map keeps working for this visit.
  }
}

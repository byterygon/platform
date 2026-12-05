// The SSH hosts and proxies as tree nodes, from the lists the forms already keep, and the path
// steps of a draft over them.
import { useMemo } from "react";
import { useProxies } from "@/profiles/routes";
import { addressOf, useSshHosts } from "@/profiles/ssh-hosts";
import { type LineDraft, type Tree, type TreeNode, parentKey, pathOf, treeOf, unconfirmed } from "@/profiles/tree";
import { ownerKey } from "../workspaces/owners";
import { useAccess } from "../access-ui";
import { holdsAnywhere } from "../access";
import type { PathStep } from "./LinePath";

export function useHopTree(): Tree {
  const hosts = useSshHosts();
  const proxies = useProxies();
  return useMemo(
    () =>
      treeOf([
        ...hosts.map((h): TreeNode => ({ thing: { kind: "sshHost", id: h.id }, name: h.name, owner: ownerKey(h.owner), line: h.line, address: addressOf(h.fields) })),
        ...proxies.map((p): TreeNode => ({ thing: { kind: "proxy", id: p.id }, name: p.name, owner: ownerKey(p.owner), line: p.line, detail: p.fields.kind === "socks5" ? "SOCKS5" : "HTTP CONNECT", address: `${p.fields.host}:${p.fields.port}` })),
      ]),
    [hosts, proxies],
  );
}

/** A hint only: the server checks every save and confirmation again. */
export function useHostAccess(): boolean {
  const { me } = useAccess();
  return me === null || holdsAnywhere(me, "profiles.hostAccess");
}

/** The steps of a thing's stored path. */
export function storedSteps(tree: Tree, key: string): PathStep[] {
  return pathOf(tree, key).steps.flatMap((n): PathStep[] => (n.line ? [{ name: n.name, method: n.line.method, ...(unconfirmed(n.line) ? { state: "waiting" as const } : {}) }] : []));
}

/** The steps of a path whose last line is the draft. */
export function draftSteps(tree: Tree, name: string, draft: LineDraft): PathStep[] {
  const above = draft.from && draft.from.kind !== "server" ? storedSteps(tree, parentKey(draft.from)) : [];
  return draft.from ? [...above, { name, method: draft.method }] : [];
}

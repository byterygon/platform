// TSK-145's map, since TSK-213 the editor of the connection tree (DOC-29): Settings → Network draws
// this server, SSH hosts, proxies and the connections, one line into each; Reached from is edited
// there or in each form. The server's checks: tests/tree.rs and tests/tree_migration.rs. The UI's:
// test/connection-tree.test.ts (the model, export) and test/network.test.tsx (jsdom). Run
// `pnpm --filter @byterygon/mightyconsole acceptance network-map --strict`.
import { type Checklist, cargo, vitest } from "../checklist.mts";

export default {
  id: "network-map",
  task: "TSK-145",
  title: "The network map",
  builtWhen: "apps/mightyconsole/ui/src/app/network/NetworkSection.tsx",
  lab: [],
  items: [
    {
      id: "model",
      text: "(DOC-29 The tree) A path is the walk up to this server; unreached, deleted and looping ways are said, never read as Direct; only the same owner's hosts and proxies are offered, a loop is off.",
      lab: false,
      checks: [vitest("test/connection-tree.test.ts", "the connection tree")],
    },
    {
      id: "impact",
      text: "(DOC-29 Impact check) A change of the way to a thing with others below it lists them and the count of the unseen before it saves with impactSeen.",
      lab: false,
      checks: [vitest("test/network.test.tsx", "a change above others lists what it reaches")],
    },
    {
      id: "secrets",
      text: "(DOC-29 Secrets) Changing a connection's own Reached from takes its secrets unless the same step sets them.",
      lab: false,
      checks: [vitest("test/network.test.tsx", "a connection's own way takes its password")],
    },
    {
      id: "confirmation",
      text: "(DOC-23 (bm)) A command is read before it is confirmed, by the etag shown; nothing behind it is tested until then.",
      lab: false,
      checks: [vitest("test/network.test.tsx", "a command is read before it is confirmed")],
    },
    {
      id: "delete",
      text: "(DOC-29 Delete) A thing with something reached from it is not deleted; the hosts the migration copied are named once.",
      lab: false,
      checks: [vitest("test/network.test.tsx", "a thing with something below it is not deleted")],
    },
    {
      id: "export",
      text: "(DOC-29 Migration) Export carries each connection's chain and never a secret variable's value.",
      lab: false,
      checks: [vitest("test/connection-tree.test.ts", "export and import")],
    },
    {
      id: "languages",
      text: "(DOC-26) The screens speak English and Vietnamese.",
      lab: false,
      checks: [vitest("test/network.test.tsx", "in Vietnamese and in the pseudo-language")],
    },
  ],
} satisfies Checklist;

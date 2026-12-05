// i18next-cli (DOC-26 §3.11): the key types, and the checks the package's `test` runs as
// `i18n:check`: types up to date, every key in code present in en and every en key used, vi
// complete and not copied from English, placeholders and tags matching, and no hard-coded text in
// the converted areas. English is written by hand with the code; nothing here reaches the network
// (no Locize command is ever used, DOC-26 OQ 22).
import { defineConfig } from "i18next-cli";

/**
 * The areas not yet converted (DOC-26 §3.14, OQ 20): `lint` does not look at them. Each follow-up
 * task removes its own lines when it converts its area.
 */
const NOT_CONVERTED = [
  // TSK-171 batch 2 converts the shell file by file; the ones not yet converted:
  "src/app/!(states|sign-in|sign-in-page|auth-shell|account-gate|App|tab-strip|shortcuts|nav-row|conn-status|access|access-ui|my-access|session|session-ui|account-menu|confirmations|missing-profile|page|form-parts|secret-control|sharing).{ts,tsx}",
  // TSK-177 Settings sections.
  "src/app/dialogs/SettingsDialog.tsx",
  "src/app/ssh-hosts/**",
  // The proxy form moved from the removed route screens; TSK-177 converts it with the other Settings forms.
  "src/app/network/ProxyForm.tsx",
  "src/profiles/!(transfer).ts",
  // TSK-178 admin and audit.
  "src/app/admin/**",
  "src/app/audit/**",
  // TSK-179 schema library.
  "src/messaging/schemas/**",
  // TSK-180 to TSK-184: the tools.
  "src/tools/docker/**",
  "src/tools/langgraph/**",
  "src/tools/temporal/**",
  "src/tools/registry.ts",
  "src/tools/marks.ts",
  "src/tools/types.ts",
  // Not text a person reads: the libraries, the generated API.
  "src/lib/**",
  "src/gen/**",
];

export default defineConfig({
  locales: ["en", "vi"],
  extract: {
    input: ["src/**/*.{ts,tsx}"],
    ignore: ["src/gen/**", "src/i18n/@types/**", "src/**/*.test.{ts,tsx}"],
    output: "src/locales/{{language}}/{{namespace}}.json",
    primaryLanguage: "en",
    secondaryLanguages: ["vi"],
    defaultNS: "common",
    keySeparator: ".",
    nsSeparator: ":",
    functions: ["t", "*.t"],
    transComponents: ["Trans"],
    indentation: 2,
    sort: true,
    removeUnusedKeys: true,
  },
  types: {
    input: ["src/locales/en/*.json"],
    output: "src/i18n/@types/i18next.d.ts",
    resourcesFile: "src/i18n/@types/resources.d.ts",
    enableSelector: "optimize",
    indentation: 2,
  },
  status: {
    checkIdentical: "error",
    // Values that stay the same in Vietnamese: the targets' own nouns, brands and placeholders-only
    // messages the glossary keeps in English (src/i18n/glossary.md). Anything else identical to
    // English is copied English, and fails.
    ignoreKeys: [
      "echo:profile.token",
      "echo:profile.tokenNoun",
      "echo:ticks.tick",
      "echo:tab.ping",
      "echo:messages.latestN",
      "echo:compose.partitionN",
      "messaging:composer.key",
      "messaging:composer.codec",
      "messaging:composer.schema",
      "messaging:composer.payload",
      "messaging:filter.subject",
      "messaging:filter.header",
      "messaging:detail.tab.schema",
      "messaging:detail.meta.key",
      "messaging:detail.meta.subject",
      "messaging:detail.meta.partition",
      "messaging:detail.meta.offset",
      "messaging:system.*.key",
      "messaging:system.*.position",
      "messaging:system.*.source",
      // NATS's own nouns and settings, as its CLI and docs write them (glossary).
      "nats:term.*",
      // Only a placeholder, punctuation and terms that stay English.
      "nats:connection.tokenNoun",
      "nats:deadLetters.codec",
      "nats:deadLetters.limits",
      "nats:deadLetters.messageHead",
      "nats:deadLetters.retention",
      "nats:deadLetters.sequence",
      "nats:deadLetters.subject",
      "nats:monitor.badge.discardNew",
      "nats:monitor.events.detail.leader",
      "nats:monitor.events.detail.seq",
      "nats:monitor.events.detail.terminatedReason",
      "nats:monitor.events.kind.snapshot",
      "nats:monitor.rules.atMaxAckPending",
      "nats:monitor.badge.mirror",
      "nats:monitor.sourceJetStream",
      "nats:consumer.ack",
      "nats:consumer.ackWait",
      "nats:consumer.group",
      "nats:consumer.maxDeliver",
      "nats:consumer.pair",
      "nats:consumerForm.replayLine",
      "nats:copy.key",
      "nats:copy.replySubject",
      "nats:field.metadata",
      "nats:kv.keysProblem",
      "nats:kv.latest",
      "nats:kv.purgeConfirm",
      "nats:kv.purgeKeyAction",
      "nats:kv.putKey",
      "nats:object.count",
      "nats:publish.replySubject",
      "nats:publish.request",
      "nats:publish.subtitle",
      "nats:publish.title",
      "nats:schemas.bucketPlace",
      "nats:schemas.subjectPlace",
      "nats:server.rtt",
      "nats:services.instanceLabel",
      "nats:stream.purge",
      "nats:stream.replicasLeader",
      "nats:stream.seqAt",
      "nats:streamForm.line.denyDelete",
      "nats:streamForm.line.denyPurge",
      "nats:streamForm.line.directGet",
      "nats:streamForm.line.discard",
      "nats:streamForm.line.rollup",
      "nats:subscribe.queueGroup",
      "nats:time.ms",
      "nats:value.cluster",
      "nats:value.seq",
      "nats:value.storageReplicas",
      "nats:value.ttl",
      // A theme's name.
      "settings:theme.preset.terminal",
      // "tab" stays as it is in Vietnamese UIs.
      "shell:palette.tab",
      "shell:strip.tabNoun",
      // Kubernetes and Temporal's own nouns with a name.
      "shell:access.below.*",
      "shell:confirm.context",
      "shell:confirm.namespace",
      // A title and a button made of the server's verb, noun and name only.
      "shell:confirm.title",
      "shell:confirm.button",
      // A column of keys and values (glossary: key stays English); only placeholders.
      // Connection terms that stay English (glossary).
      "dialogs:hostKey.fingerprint*",
      "dialogs:secret.noun",
      "ui:key",
      "ui:withKey",
      "ui:timelineItem",
      // A role and a place; the IdP's own name; a route (glossary: stays English).
      "workspaces:general.access",
      "workspaces:who.idp",
    ],
  },
  lint: {
    ignore: NOT_CONVERTED,
    checkTranslationPlaceholders: "error",
  },
});

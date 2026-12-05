// Settings (Mightyconsole spec §3.6): Appearance, Live views, Profiles, Network (DOC-23 §10: the
// network map with the routes and SSH hosts beside it, TSK-145, TSK-165) and Advanced, one setting
// per row as in DBee's Settings (TSK-64). "Forget everything in this browser" deletes the IndexedDB
// database after the user types FORGET.
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Select, SelectItem } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ArrowExport, ArrowImport, Delete, Filter, Flash, type IconDefinition, List, Server, Star, TextT, Window } from "@/lib/icons";
import { Gated, type Refusal } from "../access-ui";
import { PRESETS, type Preset } from "../presets";
import type { TFunction } from "i18next";
import type { MightyClient } from "../client";
import { ErrorBoundary } from "../error-boundary";
import { NetworkSection } from "../network/NetworkSection";
import type { ProfileRecord } from "@/profiles/record";
import { DiscardChangesDialog } from "./ProfileDialogs";
import type { Settings } from "../store";
import { useTranslation } from "react-i18next";
import { chooseLanguage } from "@/i18n/account";
import { i18n } from "@/i18n/i18n";
import { LANGUAGE_NAMES, type LanguagePreference, readPreference, systemLanguage } from "@/i18n/language";
import { Globe } from "@/lib/icons";

export interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
  serverAddress: string;
  storageKind: "indexeddb" | "memory";
  profileCount: number;
  storageUsed: () => Promise<number | null>;
  onExportAll: () => void;
  onImport: () => void;
  /** Why the person cannot import profiles (TSK-173): Import… stays, off, and says why. */
  importRefusal?: Refusal | null;
  onForgetEverything: () => Promise<void>;
  /** The server, for Settings → SSH hosts. */
  client?: MightyClient;
  /** The profiles, for the network map's targets and the routes they name. */
  profiles?: readonly ProfileRecord[];
  tools?: readonly import("@/tools/types").ToolModule[];
  /** Opens Add connection from the map. */
  onAddProfile?: (tool: string, owner?: string) => void;
  /** Reads the profiles again after the map changed one. */
  onProfilesChanged?: () => void;
  /** Opens a profile that uses an SSH host. */
  onOpenProfile?: (profileId: string, tool: string) => void;
  /** The language applied here but the account refused or could not be reached: the shell says so. */
  onLanguageNotSaved?: () => void;
}

/** A theme's name in the UI's language (DOC-26 §3.10: a typed map over the known presets). */
function presetLabel(t: TFunction<"settings">, preset: Preset): string {
  switch (preset) {
    case "default":
      return t(($) => $.theme.preset.default);
    case "classic":
      return t(($) => $.theme.preset.classic);
    case "high-contrast":
      return t(($) => $.theme.preset.highContrast);
    case "midnight":
      return t(($) => $.theme.preset.midnight);
    case "paper":
      return t(($) => $.theme.preset.paper);
    case "slate":
      return t(($) => $.theme.preset.slate);
    case "terminal":
      return t(($) => $.theme.preset.terminal);
  }
}

export function SettingRow({ icon, label, description, children }: { icon: IconDefinition; label: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Field orientation="horizontal" className="gap-inline-lg rounded-md border border-border-subtle bg-layer-alt px-inset-md py-inset-sm">
      <Icon icon={icon} size="lg" tone="muted" />
      <div className="flex min-w-0 flex-1 flex-col gap-stack-xs">
        <FieldLabel>{label}</FieldLabel>
        {description ? <FieldDescription>{description}</FieldDescription> : null}
      </div>
      {children}
    </Field>
  );
}

/**
 * Settings → Appearance → Language (DOC-26 §3.6): applies at once, in this browser and on the
 * account; when the account cannot be written the choice stays here and a toast says so.
 */
function LanguageRow({ client, onNotSaved }: { client: MightyClient | undefined; onNotSaved: (() => void) | undefined }) {
  const { t } = useTranslation("settings");
  const [choice, setChoice] = useState<LanguagePreference>(readPreference);
  const system = LANGUAGE_NAMES[systemLanguage()];
  const items: { value: LanguagePreference; label: string }[] = [
    { value: "system", label: t(($) => $.language.system, { language: system }) },
    { value: "en", label: LANGUAGE_NAMES.en },
    { value: "vi", label: LANGUAGE_NAMES.vi },
  ];
  const change = async (next: LanguagePreference) => {
    setChoice(next);
    const saved = await chooseLanguage(i18n, next, client ? (locale) => client.app.preferences.set({ locale }) : undefined);
    if (!saved) onNotSaved?.();
  };
  return (
    <SettingRow icon={Globe} label={t(($) => $.language.label)} description={t(($) => $.language.description)}>
      <Select<LanguagePreference> aria-label={t(($) => $.language.label)} items={items} value={choice} onValueChange={(v) => v && void change(v)} className="w-panel-xs">
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value} {...(item.value === "system" ? {} : { lang: item.value })}>
            {item.label}
          </SelectItem>
        ))}
      </Select>
    </SettingRow>
  );
}

export function SettingsDialog(props: SettingsDialogProps) {
  const { open, onOpenChange, settings, onChange } = props;
  const { t } = useTranslation("settings");
  const [used, setUsed] = useState<number | null>(null);
  const [confirm, setConfirm] = useState("");
  const [forgetting, setForgetting] = useState(false);
  const [tab, setTab] = useState("appearance");
  // A Reached from on the network map with changes not saved: closing or another section asks first (TSK-165).
  const [mapUnsaved, setMapUnsaved] = useState(false);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const leave = (go: () => void) => (mapUnsaved ? setLeaving(() => go) : go());
  useEffect(() => {
    if (!open) return;
    setConfirm("");
    void props.storageUsed().then(setUsed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(o) : leave(() => onOpenChange(false)))} size="xl">
      {/* One size for every section, so the dialog does not grow and shrink as a person moves between them: the room the network map needs, the window's size at most, and each section scrolls inside. */}
      <DialogContent className="h-full max-w-none">
        <DialogHeader>
          <DialogTitle>{t(($) => $.title)}</DialogTitle>
          <DialogDescription>{t(($) => $.description)}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {/* flex-1: a section may fill the body, as the network map does; a longer one scrolls it. */}
          <Tabs value={tab} onValueChange={(v) => leave(() => setTab(String(v)))} orientation="vertical" className="min-h-panel-xs flex-1">
            <TabsList aria-label={t(($) => $.sections)} moreLabel={t(($) => $.moreSections)}>
              <TabsTrigger value="appearance">{t(($) => $.section.appearance)}</TabsTrigger>
              <TabsTrigger value="live">{t(($) => $.section.live)}</TabsTrigger>
              <TabsTrigger value="profiles">{t(($) => $.section.profiles)}</TabsTrigger>
              {props.client ? <TabsTrigger value="networkMap">{t(($) => $.section.networkMap)}</TabsTrigger> : null}
              <TabsTrigger value="advanced">{t(($) => $.section.advanced)}</TabsTrigger>
            </TabsList>
            <TabsContent value="appearance" data-testid="settings-appearance" className="flex flex-col gap-stack-sm">
              <LanguageRow client={props.client} onNotSaved={props.onLanguageNotSaved} />
              <SettingRow icon={Star} label={t(($) => $.theme.label)} description={t(($) => $.theme.description)}>
                <Select aria-label={t(($) => $.theme.label)} items={PRESETS.map((p) => ({ value: p, label: presetLabel(t, p) }))} value={settings.preset} onValueChange={(v) => onChange({ preset: v as Preset })} className="w-panel-xs">
                  {PRESETS.map((p) => (
                    <SelectItem key={p} value={p}>
                      {presetLabel(t, p)}
                    </SelectItem>
                  ))}
                </Select>
              </SettingRow>
              <SettingRow icon={Window} label={t(($) => $.scheme.label)}>
                <ToggleGroup aria-label={t(($) => $.scheme.label)} value={[settings.colorScheme]} onValueChange={(v) => v[0] && onChange({ colorScheme: v[0] as Settings["colorScheme"] })}>
                  <ToggleGroupItem value="system">{t(($) => $.scheme.system)}</ToggleGroupItem>
                  <ToggleGroupItem value="light">{t(($) => $.scheme.light)}</ToggleGroupItem>
                  <ToggleGroupItem value="dark">{t(($) => $.scheme.dark)}</ToggleGroupItem>
                </ToggleGroup>
              </SettingRow>
              <SettingRow icon={List} label={t(($) => $.density.label)} description={t(($) => $.density.description)}>
                <ToggleGroup aria-label={t(($) => $.density.label)} value={[settings.density]} onValueChange={(v) => v[0] && onChange({ density: v[0] as Settings["density"] })}>
                  <ToggleGroupItem value="comfortable">{t(($) => $.density.comfortable)}</ToggleGroupItem>
                  <ToggleGroupItem value="compact">{t(($) => $.density.compact)}</ToggleGroupItem>
                </ToggleGroup>
              </SettingRow>
              <SettingRow icon={TextT} label={t(($) => $.editorFontSize)}>
                <NumberInput aria-label={t(($) => $.editorFontSize)} value={settings.editorFontSize} min={9} max={32} onValueChange={(v) => v !== null && onChange({ editorFontSize: v })} className="w-panel-xs" />
              </SettingRow>
            </TabsContent>
            <TabsContent value="live" data-testid="settings-live" className="flex flex-col gap-stack-sm">
              <SettingRow icon={Flash} label={t(($) => $.live.buffer)} description={t(($) => $.live.bufferDescription)}>
                <NumberInput aria-label={t(($) => $.live.buffer)} value={settings.liveBuffer} min={100} max={1_000_000} step={1000} onValueChange={(v) => v !== null && onChange({ liveBuffer: v })} className="w-panel-xs" />
              </SettingRow>
              <SettingRow icon={List} label={t(($) => $.live.logBuffer)}>
                <NumberInput aria-label={t(($) => $.live.logBuffer)} value={settings.logBuffer} min={1000} max={1_000_000} step={1000} onValueChange={(v) => v !== null && onChange({ logBuffer: v })} className="w-panel-xs" />
              </SettingRow>
              <SettingRow icon={ArrowImport} label={t(($) => $.live.consumeLimit)}>
                <NumberInput aria-label={t(($) => $.live.consumeLimit)} value={settings.consumeLimit} min={1} max={100_000} onValueChange={(v) => v !== null && onChange({ consumeLimit: v })} className="w-panel-xs" />
              </SettingRow>
              <SettingRow icon={Server} label={t(($) => $.live.jqTimeout)} description={t(($) => $.live.jqTimeoutDescription)}>
                <NumberInput aria-label={t(($) => $.live.jqTimeout)} value={settings.jqTimeoutMs / 1000} min={0.5} max={30} step={0.5} onValueChange={(v) => v !== null && onChange({ jqTimeoutMs: Math.round(Math.min(30, Math.max(0.5, v)) * 1000) })} className="w-panel-xs" />
              </SettingRow>
              <SettingRow icon={Filter} label={t(($) => $.live.filterTimeout)} description={t(($) => $.live.filterTimeoutDescription)}>
                <NumberInput aria-label={t(($) => $.live.filterTimeout)} value={settings.jqFilterTimeoutMs / 1000} min={0.5} max={30} step={0.5} onValueChange={(v) => v !== null && onChange({ jqFilterTimeoutMs: Math.round(Math.min(30, Math.max(0.5, v)) * 1000) })} className="w-panel-xs" />
              </SettingRow>
            </TabsContent>
            <TabsContent value="profiles" className="flex flex-col gap-stack-sm">
              <SettingRow icon={ArrowExport} label="Export all profiles" description={`${props.profileCount} profiles in this browser${used !== null ? `, ${Math.ceil(used / 1024)} KiB stored` : ""}.`}>
                <Button appearance="secondary" onClick={props.onExportAll} disabled={props.profileCount === 0}>
                  Export…
                </Button>
              </SettingRow>
              <SettingRow icon={ArrowImport} label="Import profiles" description="From a file another browser exported.">
                <Gated refusal={props.importRefusal ?? null}>
                  <Button appearance="secondary" onClick={props.onImport}>
                    Import…
                  </Button>
                </Gated>
              </SettingRow>
            </TabsContent>
            {props.client ? (
              <TabsContent value="networkMap" className="flex min-w-0 flex-col gap-stack-sm">
                <ErrorBoundary what="The network map">
                  <NetworkSection client={props.client} {...(props.tools ? { tools: props.tools } : {})} {...(props.onAddProfile ? { onAddProfile: props.onAddProfile } : {})} profiles={props.profiles ?? []} onUnsavedChange={setMapUnsaved} {...(props.onOpenProfile ? { onOpenProfile: props.onOpenProfile } : {})} {...(props.onProfilesChanged ? { onProfilesChanged: props.onProfilesChanged } : {})} />
                </ErrorBoundary>
              </TabsContent>
            ) : null}
            <TabsContent value="advanced" data-testid="settings-advanced" className="flex flex-col gap-stack-sm">
              <SettingRow icon={Server} label={t(($) => $.advanced.server)} description={props.storageKind === "memory" ? t(($) => $.advanced.inMemory) : t(($) => $.advanced.inIndexedDb)}>
                <span className="text-body-1 text-fg">{props.serverAddress}</span>
              </SettingRow>
              <Field className="flex flex-col gap-stack-sm rounded-md border border-border-subtle bg-layer-alt px-inset-md py-inset-sm">
                <div className="flex items-center gap-inline-lg">
                  <Icon icon={Delete} size="lg" tone="danger" />
                  <div className="flex min-w-0 flex-1 flex-col gap-stack-xs">
                    <FieldLabel>{t(($) => $.advanced.forget)}</FieldLabel>
                    <FieldDescription>{t(($) => $.advanced.forgetDescription)}</FieldDescription>
                  </div>
                </div>
                <div className="flex items-center gap-inline-sm">
                  <Input aria-label={t(($) => $.advanced.typeForget)} placeholder={t(($) => $.advanced.typeForget)} value={confirm} onValueChange={setConfirm} autoComplete="off" />
                  <Button
                    appearance="danger"
                    disabled={confirm !== "FORGET"}
                    loading={forgetting}
                    onClick={() => {
                      setForgetting(true);
                      void props.onForgetEverything().finally(() => setForgetting(false));
                    }}
                  >
                    {t(($) => $.advanced.forgetButton)}
                  </Button>
                </div>
              </Field>
            </TabsContent>
          </Tabs>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button appearance="primary" />}>{t(($) => $.action.close, { ns: "common" })}</DialogClose>
        </DialogFooter>
      </DialogContent>
      <DiscardChangesDialog
        open={leaving !== null}
        description="A Reached from on the network map has changes that are not saved. Leaving drops them."
        onKeep={() => setLeaving(null)}
        onDiscard={() => {
          const go = leaving;
          setLeaving(null);
          setMapUnsaved(false);
          go?.();
        }}
      />
    </Dialog>
  );
}

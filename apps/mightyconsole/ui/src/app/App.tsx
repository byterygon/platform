// The shell (Mightyconsole spec §3.1, on DBee's Fluent 2 shell of TSK-64): the window paints the
// backdrop; a title area with the sidebar toggle, the app mark, the tabs as a Fluent TabList, the
// command search, Settings and Help; below it the tool rail, the sidebar layer (the selected
// tool's connection list) and the tab layer (a command bar, then the screen); a status bar. The
// command palette is the menu. Every action of spec §3.4 is here with its binding. The whole shell
// is the root route of the router (DOC-21 §3.7); `useRouteSync` keeps the URL on the active tab.
import { type AnyRouter, type HistoryLocation, type RouterHistory, RouterProvider, createMemoryHistory, useBlocker, useRouter } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CommandPalette, type CommandGroup } from "@/components/ui/command-palette";
import { EmptyState, EmptyStateActions, EmptyStateDescription, EmptyStateIcon, EmptyStateTitle } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { IconButton } from "@/components/ui/icon-button";
import { Kbd } from "@/components/ui/kbd";
import { Resizable, ResizableHandle, ResizablePanel } from "@/components/ui/resizable";
import { Sidebar, SidebarContent, SidebarHeader, SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { StatusBar, StatusBarButton, StatusBarItem, StatusBarSpacer } from "@/components/ui/status-bar";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Toast, useToast } from "@/components/ui/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { AppEvent, HostKeyDetails, HostKeyFingerprint } from "@/gen/api";
import { cn } from "@/lib/cn";
import { KeptHeights } from "@/app/json-view";
import { layerSurface } from "@/lib/control";
import { Add, ArrowImport, Info, Options, Person, QuestionCircle, Search, Server, Settings as SettingsIcon, Window } from "@/lib/icons";
import { loadProfiles, recordStatesOf } from "@/profiles/migrate";
import { deleteProfile as deleteServerProfile, importRecord, listProfiles as listServerProfiles, saveProfile as saveServerProfile, updateRecord as updateServerRecord } from "@/profiles/server";
import type { ProfileRecord } from "@/profiles/record";
import { applyImport, exportFile, exportFileName, type ImportPlan, planImport, remapHop, importedLine, parentsFirst } from "@/profiles/transfer";
import { TOOLS, toolById, toolCategory, toolIcon } from "@/tools/registry";
import type { DescribedError, LiveState, ResourceNode, TabActionHandlers, TabEntry, TabPlace, TabProps, TabRecord, ToolModule } from "@/tools/types";
import { AccessPage, AccessProvider, type AccessValue, DeniedTab, Gated, deniedItem, refusalToast } from "./access-ui";
import { type Refusal, headline, holdsAnywhere, refusalBefore, toolOpen, toolPerm } from "./access";
import { Alert, AlertActions, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AccountMenu, SessionsDialog } from "./account-menu";
import { AdminDialog } from "./admin/AdminDialog";
import { AuditDialog } from "./audit/AuditDialog";
import { useAudience } from "./sharing";
import { MyAccessDialog } from "./my-access";
import { useServices } from "./client";
import { AboutDialog, ShortcutsDialog } from "./dialogs/InfoDialogs";
import { HostKeyDialog } from "./dialogs/HostKeyDialog";
import { MoveDialog, type MovePlan, type MoveRun } from "./dialogs/MoveDialog";
import { CloseTabDialog, DeleteProfileDialog, DiscardChangesDialog, ExportDialog, ImportDialog, ProfileSheet } from "./dialogs/ProfileDialogs";
import { moveToServer } from "@/profiles/move";
import { storedSteps, useHopTree } from "./network/useHopTree";
import { draftOfLine, thingKey, treeOf } from "@/profiles/tree";
import { proxies as savedProxies, reloadRoutes, routes as savedRoutes } from "@/profiles/routes";
import { reloadSshHosts, sshHosts } from "@/profiles/ssh-hosts";
import { SettingsDialog } from "./dialogs/SettingsDialog";
import { OwnerMoveDialog } from "./dialogs/OwnerMoveDialog";
import { WorkspaceSettingsHost, openWorkspaceSettings } from "./workspaces/WorkspaceSettingsDialog";
import { creatableOwners, rememberOwners, rememberedWorkspace } from "./workspaces/owners";
import { describeError, diagnosticLine } from "./messages";
import { applyAppearance, followSystemScheme } from "./presets";
import { ExpiryBar, SessionEndedDialog, useExpiry, useSession, useSignInAgain } from "./session-ui";
import { IDP_META } from "./sign-in";
import { mainRole, nameOf, signOut } from "./session";
import { ACTIONS, type ActionId, actionFor, actionLabel, bindingOf, inTextControl, isMac } from "./shortcuts";
import { i18n } from "@/i18n/i18n";
import type { TFunction } from "i18next";
import { ToolNav, type ToolState, navOrder } from "./nav/ToolNav";
import { type Notice, NoticeContext } from "./page";
import { ConnectionList, parseNode, profileNodeId } from "./sidebar/ConnectionList";
import { KeepTabContext, LeaveGuardContext, type LeaveGuardSetter } from "./leave-guard";
import { MissingProfilePage } from "./missing-profile";
import { type NavCrumb, NavRow, type NavRowProps, type SiblingMenu } from "./nav-row";
import { browserTabsOn, type OpenIntent, openIntent } from "./open-intent";
import { FRESH_WINDOW_NAME, type Locks, forgetSet, onSetsChanged, takeSet, unheldSets } from "./window-sets";
import { PlaceLinkContext, type PlaceLinks, PlaceMenu } from "./place-link";
import { type EntryState, type RouteCrumb, type RouterConfig, createAppRouter, crumbsOf, placeHref, segment, targetOf, targetOfHref, withParams } from "./router";
import { DisconnectedState, ErrorState, useLiveText } from "./states";
import { connStatusText } from "./conn-status";
import { useTranslation } from "react-i18next";
import { PRODUCT } from "./auth-shell";
import { type ConnState, type MissingLink, type State, tabIdOf, tabsOfSet, useStore } from "./store";
import { Supervisor } from "./supervisor";
import { canGo, initialHistory, isNewTab } from "./tab-history";
import { NewTabPage, type NewTabPlace } from "./new-tab";
import { TabStrip } from "./tab-strip";

/** A resize handle in the gap between two layers (TSK-64). */
const gapHandle =
  "bg-transparent hover:bg-transparent focus-visible:bg-transparent data-dragging:bg-transparent data-[orientation=horizontal]:w-gap-sm data-[orientation=vertical]:h-gap-sm hover:[&>span]:bg-border-focus data-dragging:[&>span]:bg-border-focus";

const PANES = ["rail", "sidebar", "tab"] as const;

/** After this long, "Connecting…" says what it is still waiting for and offers Cancel (spec §3.5). */
export const SLOW_CONNECT_MS = 10_000;

/** The tool drawer is open by default from this window width (DOC-21 §3.1)… */
export const NAV_DRAWER_FROM = 1280;
/** …and floats over the panes, when opened, below this one. */
export const NAV_OVERLAY_BELOW = 1024;
const FIND_TOOL_ID = "mc-find-tool";
/** The tab strip's value of a link to a missing profile (DOC-21 §3.7). */
const LINK_TAB = "mc-link";
/** The guard of the shell's own sheets (a profile being added or edited). */
const SHELL_GUARD = "mc-shell";

function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}

export interface AppProps {
  tools?: readonly ToolModule[];
  /** The router's history (DOC-21 §3.7); a memory history at `/` when none is given (tests). */
  history?: RouterHistory;
  /** The mode and base path the server gave the page; memory at `/` by default. */
  routerConfig?: RouterConfig;
}

const MEMORY: RouterConfig = { mode: "memory", basePath: "" };

export function App({ tools = TOOLS, history, routerConfig = MEMORY }: AppProps) {
  const [router] = useState(() =>
    createAppRouter(tools, () => <Shell tools={tools} routerConfig={routerConfig} />, history ?? createMemoryHistory({ initialEntries: ["/"] }), routerConfig),
  );
  return (
    <Toast placement="bottom-end">
      <RouterProvider router={router} />
    </Toast>
  );
}

/** The browser entry a tab shows: its place's URL and its id and step in the history state. */
interface Entry {
  href: string;
  tab: string | null;
  step: number | null;
}

/**
 * Keeps the URL on the active tab and opens what a URL names (DOC-21 §3.7). The tab model is the
 * source of truth: activating, opening or closing a tab replaces the browser's entry, a step pushed
 * with `navigate` pushes one. A URL that arrives (first load, a paste, an entry without a tab id)
 * opens or focuses its tab; the browser's Back and Forward move the active tab when it has a step
 * that way, else show the landed entry's own step (reopening its tab when it was closed).
 */
function useRouteSync(options: {
  router: AnyRouter;
  config: RouterConfig;
  tools: readonly ToolModule[];
  state: State;
  stateRef: { readonly current: State };
  dispatch: ReturnType<typeof useStore>["dispatch"];
  missingProfile: (tool: ToolModule, name: string, place: Omit<TabPlace, "title"> | null) => void;
  /** Set when the router's blocker held a browser move: its notification is not a move. */
  heldPop: { current: boolean };
}): { pushNext: (tabId: string) => void; personMoved: () => void } {
  const { router, config, tools, state, stateRef, dispatch, missingProfile, heldPop } = options;
  const history: RouterHistory = router.history;
  const ready = state.profiles !== null;
  const arrived = useRef(false);
  // The person picked a tab or a tool before the first URL arrived (TSK-131): their pick wins.
  const movedFirst = useRef(false);
  const pendingPush = useRef<string | null>(null);
  const seeded = useRef(false);
  const publicHref = (href: string) => (config.mode === "browser" ? config.basePath + href : href);

  const entryOf = (s: State, tabId: string | null, step?: number): Entry => {
    const tab = s.tabs.find((t) => t.id === tabId) ?? s.closedTabs.find((t) => t.id === tabId);
    if (!tab) {
      const tool = toolById(tools, s.layout.tool) ?? tools[0]!;
      return { href: `/${tool.id}`, tab: null, step: null };
    }
    const at = step ?? tab.history.index;
    const place = tab.history.entries[at] ?? tab;
    // The step's own tool and profile: a tab may have crossed them (DOC-21 §3.2.1).
    const tool = toolById(tools, place.tool ?? tab.tool) ?? toolById(tools, s.layout.tool) ?? tools[0]!;
    const profileId = place.profileId ?? tab.profileId;
    return { href: placeHref(tool, s.profiles?.find((p) => p.id === profileId), place), tab: tab.id, step: at };
  };

  const write = (entry: Entry, push: boolean) => {
    const target = publicHref(entry.href);
    const state = entry.tab !== null ? { mcTab: entry.tab, mcStep: entry.step ?? 0 } : {};
    if (push) history.push(target, state);
    else history.replace(target, state);
  };

  /** A URL arrived: open or focus what it names. */
  const arrive = (location: HistoryLocation) => {
    const s = stateRef.current;
    const target = targetOf(router, router.parseLocation(location), tools);
    if (target.type === "start") return;
    const tool = toolById(tools, target.tool)!;
    dispatch({ type: "layout", layout: { tool: tool.id } });
    if (!target.profileName) return;
    const profile = s.profiles?.find((p) => p.tool === tool.id && p.name === target.profileName);
    if (!profile) return missingProfile(tool, target.profileName, target.type === "place" ? target.place : null);
    if (target.type === "tool") return;
    const kind = tool.tabKinds[target.place.kind]!;
    const place: TabPlace = { ...target.place, title: kind.title(target.place.params) };
    dispatch({ type: "openTab", tab: { id: tabIdOf(tool.id, profile.id, place.kind, place.params), tool: tool.id, profileId: profile.id, ...place, pinned: false, history: initialHistory(place) } });
  };

  /** The browser moved through its entries (Back, Forward, a step several away). */
  const pop = (location: HistoryLocation, delta: number) => {
    const s = stateRef.current;
    const { mcTab, mcStep } = location.state as EntryState;
    // Leaving a link's missing-profile page through the browser drops it.
    if (s.missingLink) dispatch({ type: "missingLink", link: null });
    if (mcTab === undefined) return arrive(location);
    const active = s.tabs.find((t) => t.id === s.activeTab);
    if (active && canGo(active, delta)) return dispatch({ type: "tabGo", id: active.id, delta });
    // The active tab has no step that way: show the entry's own, if it still holds that place.
    const href = router.parseLocation(location).href;
    const matches = (step: number) => entryOf(s, mcTab, step).href === href;
    const step = mcStep ?? 0;
    if (s.tabs.some((t) => t.id === mcTab) && matches(step)) return dispatch({ type: "tabStep", id: mcTab, step });
    if (s.closedTabs.some((t) => t.id === mcTab) && matches(step)) return dispatch({ type: "reopenTab", id: mcTab, step });
    arrive(location);
  };

  // URL → tabs: the first URL once profiles are known, then every move through the entries.
  useEffect(() => {
    if (!ready) return;
    if (!arrived.current) {
      arrived.current = true;
      // The saved tabs draw before the profiles load; a press in between was undone by the URL that
      // loaded the page. The URL follows the pick instead (the effect below).
      if (!movedFirst.current) arrive(history.location);
    }
    return history.subscribe(({ location, action }) => {
      // The blocker reverted a held move and still notifies it.
      if (heldPop.current && (action.type === "BACK" || action.type === "FORWARD" || action.type === "GO")) {
        heldPop.current = false;
        return;
      }
      if (action.type === "BACK") pop(location, -1);
      else if (action.type === "FORWARD") pop(location, 1);
      else if (action.type === "GO") pop(location, action.index);
      // PUSH and REPLACE are the shell's own writes.
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, history]);

  // Tabs → URL: the active tab's place, or `/<tool>` with no tab.
  const active = state.tabs.find((t) => t.id === state.activeTab) ?? null;
  const activeName = active ? state.profiles?.find((p) => p.id === active.profileId)?.name : undefined;
  useEffect(() => {
    if (!ready || !arrived.current) return;
    const s = stateRef.current;
    // A link to a missing profile keeps its URL while its page shows.
    if (s.missingLink) {
      if (history.location.href !== publicHref(s.missingLink.href)) history.replace(publicHref(s.missingLink.href), {});
      return;
    }
    const entry = entryOf(s, s.activeTab);
    const current = history.location;
    const push = pendingPush.current !== null && pendingPush.current === entry.tab;
    pendingPush.current = null;
    // On load, the browser gets the active tab's step behind as its entry behind, so its Back works.
    if (!seeded.current) {
      seeded.current = true;
      const tab = s.tabs.find((t) => t.id === entry.tab);
      if (config.mode !== "memory" && tab && tab.history.index > 0 && (current.state as EntryState).__TSR_index === 0) {
        write(entryOf(s, tab.id, tab.history.index - 1), false);
        // The browser history queues one change per microtask: the replace must land first.
        history.flush();
        write(entry, true);
        return;
      }
    }
    const at = current.state as EntryState;
    if (current.href === publicHref(entry.href) && (at.mcTab ?? null) === entry.tab && (at.mcStep ?? null) === entry.step) return;
    write(entry, push);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, state.activeTab, active?.kind, active?.params, active?.history.index, activeName, state.layout.tool, state.missingLink]);

  const api = useRef({
    pushNext: (tabId: string) => {
      // Only the active tab's steps reach the URL; a tab in the background moves silently.
      pendingPush.current = tabId === stateRef.current.activeTab ? tabId : null;
    },
    personMoved: () => {
      if (!arrived.current) movedFirst.current = true;
    },
  });
  return api.current;
}

const DISCONNECTED: ConnState = { status: "disconnected", connId: null };

function Shell({ tools, routerConfig }: { tools: readonly ToolModule[]; routerConfig: RouterConfig }) {
  const liveText = useLiveText();
  const { t: ts } = useTranslation("shell");
  const router = useRouter();
  const services = useServices();
  const { client, storage } = services;
  const { state, dispatch } = useStore();
  const toast = useToast();
  const stateRef = useRef(state);
  stateRef.current = state;
  const heldPop = useRef(false);
  const tool = toolById(tools, state.layout.tool) ?? tools[0]!;
  // The tool navigation (DOC-21 §3.1): its order sets Alt+Shift+1…9; the drawer is the default from
  // 1280 px of window width, the rail below; an expanded drawer floats over the panes below 1024 px.
  const nav = useMemo(() => navOrder(tools, state.layout.pinnedTools), [tools, state.layout.pinnedTools]);
  const width = useWindowWidth();
  const navCollapsed = state.layout.navCollapsed ?? width < NAV_DRAWER_FROM;
  const navOverlay = !navCollapsed && width < NAV_OVERLAY_BELOW;
  const profiles = state.profiles ?? [];
  const profileById = (id: string) => stateRef.current.profiles?.find((p) => p.id === id);
  // A tab's title at render (DOC-26 §3.2): its kind's, in the UI's language, when the kind gives
  // one; else the title the tab was stored with.
  const titleOf = (tab: TabRecord): string => {
    if (isNewTab(tab)) return ts(($) => $.newTab.title);
    const kind = toolById(tools, tab.tool)?.tabKinds[tab.kind];
    const profile = profileById(tab.profileId);
    return kind?.renderTitle && profile ? kind.renderTitle(tab.params, profile.name) : tab.title;
  };
  const connOf = (id: string): ConnState => stateRef.current.conns[id] ?? DISCONNECTED;
  const activeTab = state.tabs.find((t) => t.id === state.activeTab) ?? null;
  const activeProfile = activeTab ? profiles.find((p) => p.id === activeTab.profileId) : state.selectedNode ? profiles.find((p) => p.id === parseNode(state.selectedNode!)?.profileId) : undefined;
  const tabActions = useRef(new Map<string, () => TabActionHandlers>());
  const supervisor = useRef<Supervisor | null>(null);
  const [focusPane, setFocusPane] = useState(0);
  // The person's session (DOC-25 §3.2.4): who they are, the warning before a limit, and the dialog
  // for a session that ended while the app is open (the shell stays under it with its work).
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [myAccessOpen, setMyAccessOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  // Move to… of a connection (DOC-27 §3.4), by its id.
  const [moving, setMoving] = useState<string | null>(null);
  const session = useSession(client, state.server);
  // Each profile's owner, for a tab whose profile goes (DOC-27 mockup end-after).
  useEffect(() => rememberOwners(profiles, session.me), [profiles, session.me]);
  const { expiry, later: laterExpiry } = useExpiry(session.me, session.now);
  const signInAgain = useSignInAgain(routerConfig.basePath, state.server === "signedOut", () => supervisor.current?.retryNow());
  const idpName = typeof document === "undefined" ? null : document.querySelector<HTMLMetaElement>(`meta[name="${IDP_META}"]`)?.content || null;

  const note = useCallback(
    (error: unknown): DescribedError => {
      const d = describeError(error);
      const line = diagnosticLine(d, new Date());
      if (line) dispatch({ type: "diagnostic", line });
      return d;
    },
    [dispatch],
  );

  // Appearance follows the settings and the OS.
  const { preset, colorScheme, density } = state.settings;
  useEffect(() => applyAppearance({ preset, colorScheme, density }), [preset, colorScheme, density]);
  useEffect(() => followSystemScheme(() => ({ preset, colorScheme, density })), [preset, colorScheme, density]);

  // --- Profiles ---------------------------------------------------------------------------------

  const schemaOf = useCallback((id: string) => toolById(tools, id)?.profile, [tools]);
  // Profiles live on the server (DOC-25 §3.4.2, TSK-139); the browser's own records wait in
  // IndexedDB until the person moves them ("Move my profiles to the server", §3.4.9).
  const reloadProfiles = useCallback(async () => {
    try {
      const records = await listServerProfiles(client);
      dispatch({ type: "profiles", profiles: records, recordStates: recordStatesOf(records, schemaOf) });
      return records;
    } catch (e) {
      const d = note(e);
      toast.add({ title: i18n.t(($) => $.toast.profilesUnreadable, { ns: "shell" }), description: d.title, type: "danger", timeout: 0 });
      dispatch({ type: "profiles", profiles: [] });
      return null;
    }
  }, [storage, schemaOf, dispatch, note, toast]);

  // SSH hosts (DOC-23 §4.3): the Docker form, its trust dialog and Settings read the same list.
  const reloadHosts = useCallback(() => {
    reloadSshHosts(client).catch(() => {});
    // Routes list the hosts and proxies they pass, and a host's change shows in a route's hops.
    reloadRoutes(client).catch(() => {});
  }, [client]);

  useEffect(() => {
    void reloadProfiles();
    void reloadBrowserProfiles();
    reloadHosts();
    // A store opened in memory on purpose (tests) has no reason and no warning.
    if (storage.kind === "memory" && storage.fallbackReason !== null) {
      toast.add({
        title: i18n.t(($) => $.toast.noStorage, { ns: "shell" }),
        description: i18n.t(($) => $.toast.noStorageDetail, { ns: "shell", reason: storage.fallbackReason ?? i18n.t(($) => $.toast.unknownReason, { ns: "shell" }) }),
        type: "warning",
        timeout: 0,
        priority: "high",
      });
    }
    return storage.onExternalChange(() => void reloadProfiles());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage]);

  /** Saves a change to a stored profile's fields or extras (a saved filter, a trusted key). */
  const saveProfile = async (record: ProfileRecord) => {
    await updateServerRecord(client, record);
    await reloadProfiles();
  };

  // --- The browser's own profiles, to move to the server (DOC-25 §3.4.9) -------------------------

  const [browserProfiles, setBrowserProfiles] = useState<ProfileRecord[]>([]);
  // The bar offers the move once the person is signed in and the browser still holds profiles; Later hides it for this visit.
  const [moveBarHidden, setMoveBarHidden] = useState(false);
  const reloadBrowserProfiles = useCallback(async () => {
    try {
      const loaded = await loadProfiles(storage, schemaOf);
      setBrowserProfiles(loaded.records.filter((r) => r.importedAs === undefined && loaded.states[r.id]?.kind === "current"));
    } catch (e) {
      note(e);
    }
  }, [storage, schemaOf, note]);

  // --- Connections ------------------------------------------------------------------------------

  // A connect that failed with `HostKey` (spec §10.2) asks the person to trust the key.
  const [hostKeyPrompt, setHostKeyPrompt] = useState<{ profileId: string; details: HostKeyDetails } | null>(null);

  /**
   * Sets a connection's state and writes it to `stateRef` at once, so a connect that answers
   * before React renders again (a fast server, a call made outside an event) still sees its own
   * `connecting` and is not taken for a cancelled one.
   */
  const setConn = (profileId: string, conn: ConnState) => {
    stateRef.current = { ...stateRef.current, conns: { ...stateRef.current.conns, [profileId]: conn } };
    dispatch({ type: "conn", profileId, conn });
  };

  const connectProfile = useCallback(
    async (profileId: string, record?: ProfileRecord): Promise<boolean> => {
      const profile = record ?? profileById(profileId);
      const t = profile ? toolById(tools, profile.tool) : undefined;
      if (!profile || !t) return false;
      const current = connOf(profileId);
      if (current.status === "connected") return true;
      if (current.status === "connecting") return false;
      setConn(profileId, { status: "connecting", connId: null, since: Date.now() });
      try {
        const { connId } = await t.connect(client, profile);
        // Cancelled while it was connecting: release what arrived.
        if (connOf(profileId).status !== "connecting") {
          void t.disconnect(client, connId).catch(() => {});
          return false;
        }
        setConn(profileId, { status: "connected", connId });
        return true;
      } catch (e) {
        const error = note(e);
        if (connOf(profileId).status === "connecting") {
          setConn(profileId, { status: "failed", connId: null, error });
          if (error.hostKey && t.trustHostKey) setHostKeyPrompt({ profileId, details: error.hostKey });
        }
        return false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [client, tools, dispatch, note],
  );

  /** Stores the key the person trusted and connects again with it. */
  const trustHostKey = async (profileId: string, key: HostKeyFingerprint) => {
    setHostKeyPrompt(null);
    const record = profileById(profileId);
    const t = record ? toolById(tools, record.tool) : undefined;
    if (!record || !t?.trustHostKey) return;
    try {
      await t.trustHostKey(client, record, key);
    } catch (e) {
      note(e);
      return;
    }
    setConn(profileId, DISCONNECTED);
    void connectProfile(profileId, record);
  };

  const disconnectProfile = (profileId: string) => {
    const conn = connOf(profileId);
    const profile = profileById(profileId);
    const t = profile ? toolById(tools, profile.tool) : undefined;
    dispatch({ type: "conn", profileId, conn: DISCONNECTED });
    if (conn.connId && t) void t.disconnect(client, conn.connId).catch(note);
  };

  const handleEvent = (event: AppEvent) => {
    if (event.kind === "StreamProgress") return services.progress.publish(event);
    if (event.kind === "SshHostChanged" || event.kind === "RouteChanged" || event.kind === "ProxyChanged" || event.kind === "LinkChanged") return reloadHosts();
    if (event.kind === "ProfileChanged") {
      // A host lists the profiles that use it.
      reloadHosts();
      return void reloadProfiles();
    }
    if (event.kind !== "ConnectionStatus") return;
    const entry = Object.entries(stateRef.current.conns).find(([, c]) => c.connId === event.connId);
    if (!entry) return;
    const [profileId, conn] = entry;
    switch (event.status) {
      case "closed":
        dispatch({ type: "conn", profileId, conn: { status: "disconnected", connId: null, ...(event.message ? { message: event.message } : {}) } });
        if (event.message) toast.add({ title: i18n.t(($) => $.toast.closed, { ns: "shell", name: profileById(profileId)?.name ?? i18n.t(($) => $.toast.aConnection, { ns: "shell" }) }), description: event.message, type: "info" });
        break;
      case "reconnecting":
        dispatch({ type: "conn", profileId, conn: { ...conn, status: "reconnecting", ...(event.message ? { message: event.message } : {}) } });
        break;
      case "connected":
        dispatch({ type: "conn", profileId, conn: { ...conn, status: "connected" } });
        break;
      case "failed":
        dispatch({ type: "conn", profileId, conn: { status: "failed", connId: null, error: { title: event.message ?? i18n.t(($) => $.toast.connectionFailed, { ns: "shell" }) } } });
        break;
      case "connecting":
        break;
    }
  };

  /** After the server came back: connect every profile that was connected again (spec §2.2). */
  const reconnectAll = () => {
    const ids = Object.entries(stateRef.current.conns)
      .filter(([, c]) => c.status !== "disconnected" && c.status !== "failed")
      .map(([id]) => id);
    for (const id of ids) dispatch({ type: "conn", profileId: id, conn: DISCONNECTED });
    for (const id of ids) void connectProfile(id);
  };

  // The server connection: info, events, the overlay while it is lost.
  useEffect(() => {
    const sup = new Supervisor(client, {
      status: (status) => {
        dispatch({ type: "server", status });
        if (status === "lost" || status === "signedOut") dispatch({ type: "connsReset", status: "reconnecting", message: status === "lost" ? "the server connection was lost" : "you were signed out" });
      },
      info: (info) => dispatch({ type: "info", info }),
      event: handleEvent,
      reconnected: reconnectAll,
    });
    supervisor.current = sup;
    void sup.run();
    return () => sup.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  // Handles are released when the page goes away (best effort; the server also releases them
  // when the WebSocket closes).
  useEffect(() => {
    const release = () => {
      for (const [profileId, conn] of Object.entries(stateRef.current.conns)) {
        const t = toolById(tools, profileById(profileId)?.tool ?? "");
        if (conn.connId && t) void t.disconnect(client, conn.connId).catch(() => {});
      }
    };
    window.addEventListener("pagehide", release);
    return () => window.removeEventListener("pagehide", release);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, tools]);

  // A restored or focused tab whose profile is disconnected connects (spec §3.2).
  const autoConnected = useRef(new Set<string>());
  useEffect(() => {
    if (!activeTab || state.server !== "online" || state.profiles === null) return;
    // Per tab and profile: a tab that stepped to another profile connects that one too (DOC-21 §3.2.1).
    const key = `${activeTab.id}\n${activeTab.profileId}`;
    if (autoConnected.current.has(key)) return;
    autoConnected.current.add(key);
    if (connOf(activeTab.profileId).status === "disconnected") void connectProfile(activeTab.profileId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab?.id, activeTab?.profileId, state.server, state.profiles]);

  // --- Tabs -------------------------------------------------------------------------------------

  /**
   * A tab of a resource (spec §3.2): opened right of the focused tab, or the tab already showing it
   * focused; `newTab` always adds one, never merged (DOC-21 §3.2.1, Open question 68 (f)), behind
   * the focused tab or in front.
   */
  const openTabOf = (profileId: string, place: TabPlace, newTab?: "background" | "front") => {
    const profile = profileById(profileId);
    if (!profile) return;
    const id = tabIdOf(profile.tool, profileId, place.kind, place.params);
    const tab: TabRecord = { id, tool: profile.tool, profileId, ...place, pinned: false, history: initialHistory({ ...place, tool: profile.tool, profileId }) };
    dispatch({ type: "openTab", tab, ...(newTab ? { merge: false, background: newTab === "background" } : {}) });
  };

  /**
   * Opens a resource as a browser opens a page (DOC-21 §3.2.1, Open question 68 (e)): a step in the
   * tab one is in, whatever tool or profile it showed, other tabs never looked at; a new tab only
   * on purpose (`intent`, openIntent). With no tab to step in (none, or the missing-profile page),
   * a new one.
   */
  const openResource = (profileId: string, node: ResourceNode, intent: OpenIntent = "here") => {
    const profile = profileById(profileId);
    if (!profile || !node.open) return;
    const place: TabPlace = { kind: node.open.kind, params: node.open.params, title: node.open.title };
    const s = stateRef.current;
    const active = s.missingLink ? undefined : s.tabs.find((t) => t.id === s.activeTab);
    if (intent === "here" && !active) return openTabOf(profileId, place);
    // The step names its tool and profile: the tab may show another (DOC-21 §3.2.1).
    openPlace(active?.id ?? "", profileId, { ...place, tool: profile.tool, profileId } as TabPlace, intent);
  };

  /**
   * Opens a place of a tab's tool and profile where `intent` says (DOC-21 §3.2.1, Open question 68):
   * a step in the tab, a new tab behind or in front, or a new browser tab (an app tab in front
   * when each window keeps its own tab set, browserTabsOn).
   */
  const openPlace = (tabId: string, profileId: string, place: TabPlace, intent: OpenIntent) => {
    if (intent === "here") return navigateTab(tabId, place);
    if (intent === "browser" && browserTabsOn()) {
      const profile = profileById(profileId);
      const placeTool = profile ? toolById(tools, profile.tool) : undefined;
      if (profile && placeTool) window.open(absoluteLink(placeHref(placeTool, profile, place)), FRESH_WINDOW_NAME, "noopener");
      return;
    }
    openTabOf(profileId, place, intent === "background" ? "background" : "front");
  };

  // --- Routing (DOC-21 §3.7) --------------------------------------------------------------------

  // --- The tree follows the focused tab (DOC-21 §3.2.1) ----------------------------------------
  // Activating a tab (a click, the keyboard, the URL, Back and Forward, a link, the palette) shows
  // its node: its tool in the navigation, its tree, its ancestors open, the node selected and
  // scrolled to. Keyboard focus stays where it is. A tool picked by hand holds until the next one.
  const [revealAgain, setRevealAgain] = useState(0);
  const focusedTab = state.missingLink ? undefined : state.tabs.find((t) => t.id === state.activeTab);
  const focusedPlace = focusedTab ? `${focusedTab.id}\n${focusedTab.tool}\n${focusedTab.profileId}\n${focusedTab.kind}\n${JSON.stringify(focusedTab.params)}` : "";
  const profilesLoaded = state.profiles !== null;
  // The focus a reveal answers, and the tool shown when it came: when only the profiles arrive
  // (after a reload) and a tool was picked by hand meanwhile, that pick holds until the next focus.
  const revealFor = useRef<{ key: string; tool: string } | null>(null);
  useEffect(() => {
    const key = `${focusedPlace}\n${revealAgain}`;
    if (revealFor.current?.key !== key) revealFor.current = { key, tool: stateRef.current.layout.tool };
    else if (stateRef.current.layout.tool !== revealFor.current.tool) return;
    const tab = stateRef.current.tabs.find((t) => t.id === stateRef.current.activeTab);
    if (!tab || stateRef.current.missingLink || !profilesLoaded) return;
    const tabTool = toolById(tools, tab.tool);
    const profile = profileById(tab.profileId);
    if (!tabTool || !profile) return;
    const root = profileNodeId(profile.id);
    dispatch({ type: "reveal", tool: tabTool.id, profileId: profile.id, path: [root, ...tabTool.nodeOfTab(tab, profile).map((id) => `${root}/${id}`)] });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new focused tab or place, or the focused tab clicked again
  }, [focusedPlace, revealAgain, profilesLoaded]);

  const routes = useRouteSync({
    router,
    config: routerConfig,
    tools,
    state,
    stateRef,
    dispatch,
    heldPop,
    missingProfile: (t, name, place) => {
      const kind = place ? t.tabKinds[place.kind] : undefined;
      const href = place ? placeHref(t, { name }, place) : `/${t.id}/${segment(name)}`;
      dispatch({ type: "missingLink", link: { tool: t.id, profileName: name, href, place, title: kind && place ? kind.title(place.params) : name } });
    },
  });

  /** The link's place opened with a profile (created, imported or picked): the page goes. */
  const openLinkWith = (profileId: string) => {
    const link = stateRef.current.missingLink;
    const profile = profileById(profileId);
    if (!link || !profile) return;
    if (!link.place) {
      dispatch({ type: "missingLink", link: null });
      dispatch({ type: "select", nodeId: profileNodeId(profileId) });
      return;
    }
    const place: TabPlace = { ...link.place, title: link.title };
    dispatch({ type: "openTab", tab: { id: tabIdOf(profile.tool, profileId, place.kind, place.params), tool: profile.tool, profileId, ...place, pinned: false, history: initialHistory(place) } });
  };

  // Once a profile with the link's name exists (created or imported), the link opens where it points.
  useEffect(() => {
    const link = state.missingLink;
    const found = link ? state.profiles?.find((p) => p.tool === link.tool && p.name === link.profileName) : undefined;
    if (found) openLinkWith(found.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.missingLink, state.profiles]);

  /** A router href as the page's address bar shows it: what Copy link copies. */
  const absoluteLink = (href: string) =>
    routerConfig.mode === "browser" ? `${location.origin}${routerConfig.basePath}${href}` : routerConfig.mode === "hash" ? `${location.origin}${routerConfig.basePath}/#${href}` : href;

  /** A tab's step as the Back list names it: "History · order-48213". */
  const stepLabel = (t: ToolModule, profile: ProfileRecord, place: TabPlace) => {
    const href = placeHref(t, profile, place);
    const leaf = href === `/${t.id}` ? undefined : crumbsOf(router, href).at(-1)?.label;
    return leaf && leaf !== place.title && !place.title.includes(leaf) ? `${leaf} · ${place.title}` : place.title;
  };

  /** The navigation row's segments for a router href (DOC-21 §3.7), bound to a tab or a link. */
  const navCrumbs = (
    href: string | null,
    profile: ProfileRecord | undefined,
    profileName: string,
    title: string,
    go: ((place: Omit<TabPlace, "title">, intent: OpenIntent) => void) | null,
    /** A level's place with its title, for its link; none outside a tab. */
    placeOf?: (place: Omit<TabPlace, "title">) => TabPlace | null,
  ): NavCrumb[] => {
    const routed = href ? crumbsOf(router, href) : [];
    if (routed.length === 0) return [{ key: "profile", label: profileName, icon: Server }, ...(title ? [{ key: "title", label: title }] : [])];
    return routed.map((c: RouteCrumb, i): NavCrumb => {
      const crumb: NavCrumb = { key: c.routeId, label: c.label, ...(c.profile ? { icon: Server } : {}) };
      if (go && c.place && i < routed.length - 1) {
        crumb.open = (intent) => go(c.place!, intent);
        const place = placeOf?.(c.place);
        if (place) crumb.place = place;
      }
      if (go && c.siblings && profile && href) {
        const list = c.siblings;
        crumb.siblings = async (): Promise<SiblingMenu> => {
          const conn = connOf(profile.id);
          const out = await list({ params: c.params, profile, client, connId: conn.status === "connected" ? conn.connId : null });
          return {
            heading: out.heading,
            items: out.items.map((item) => ({
              key: JSON.stringify(item.params),
              label: item.label,
              ...(item.description ? { description: item.description } : {}),
              current: Object.entries(item.params).every(([k, v]) => c.params[k] === v),
              select: () => {
                const next = withParams(router, href, item.params, item.search);
                const target = next ? targetOfHref(router, next, tools) : null;
                if (target?.type === "place") go(target.place, "here");
              },
            })),
            ...(out.all ? { all: { label: out.all.label, select: () => go(out.all!.place, "here") } } : {}),
          };
        };
      }
      return crumb;
    });
  };

  /** The navigation row of a tab. */
  const navOf = (t: TabRecord, profile: ProfileRecord | undefined): NavRowProps | null => {
    const tabTool = toolById(tools, t.tool);
    if (!tabTool || !profile) return null;
    const href = placeHref(tabTool, profile, t);
    const routed = href !== `/${tabTool.id}`;
    const placeOf = (place: Omit<TabPlace, "title">): TabPlace | null => {
      const kind = tabTool.tabKinds[place.kind];
      return kind ? { ...place, title: kind.title(place.params) } : null;
    };
    const go = (place: Omit<TabPlace, "title">, intent: OpenIntent) => {
      const full = placeOf(place);
      if (full) openPlace(t.id, t.profileId, full, intent);
    };
    return {
      crumbs: navCrumbs(routed ? href : null, profile, profile.name, t.title, go, placeOf),
      link: routed ? href : null,
      onCopyLink: () => copyLink(href),
      canBack: canGo(t, -1),
      canForward: canGo(t, 1),
      onBack: () => guarded(t.id, () => dispatch({ type: "tabGo", id: t.id, delta: -1 })),
      onForward: () => guarded(t.id, () => dispatch({ type: "tabGo", id: t.id, delta: 1 })),
      stepCount: t.history.entries.length,
      // Each step named by its own tool and profile: a tab may have crossed them (DOC-21 §3.2.1).
      steps: () =>
        t.history.entries.map((e, i) => {
          const stepTool = toolById(tools, e.tool ?? t.tool);
          const stepProfile = profileById(e.profileId ?? t.profileId);
          return { label: stepTool && stepProfile ? stepLabel(stepTool, stepProfile, e) : e.title, current: i === t.history.index };
        }),
      onStep: (index) => guarded(t.id, () => dispatch({ type: "tabStep", id: t.id, step: index })),
    };
  };

  /** "Go to parent": the nearest segment above the current one that is a place, as a step. */
  const goParent = () => {
    const tab = stateRef.current.tabs.find((t) => t.id === stateRef.current.activeTab);
    const nav = tab ? navOf(tab, profileById(tab.profileId)) : null;
    const parent = nav?.crumbs.slice(0, -1).findLast((c) => c.open);
    parent?.open?.("here");
  };

  // --- Unsaved changes (DOC-21 §3.7) ------------------------------------------------------------
  // A sheet with a changed draft guards its tab (useSheetGuard): the tab's own moves ask first, the
  // browser's Back and Forward are held by the router's blocker, leaving the page asks the browser.

  const guards = useRef(new Map<string, Set<object>>());
  const guardSetters = useRef(new Map<string, LeaveGuardSetter>());
  const guardFor = (tabId: string): LeaveGuardSetter => {
    let set = guardSetters.current.get(tabId);
    if (!set) {
      set = (key, dirty) => {
        const keys = guards.current.get(tabId) ?? new Set<object>();
        if (dirty) keys.add(key);
        else keys.delete(key);
        if (keys.size > 0) guards.current.set(tabId, keys);
        else guards.current.delete(tabId);
      };
      guardSetters.current.set(tabId, set);
    }
    return set;
  };
  const isGuarded = (tabId: string | null) => tabId !== null && (guards.current.get(tabId)?.size ?? 0) > 0;
  // What a tab holds that a step away would lose (useKeepTab: a draft, a running terminal; DOC-21
  // §3.2.1): a step the shell takes in the tab asks first, as for a sheet's changes. Closing the tab
  // and the browser's own moves are not held by it.
  const holds = useRef(new Map<string, Set<object>>());
  const holdSetters = useRef(new Map<string, (key: object, on: boolean) => void>());
  const holdsFor = (tabId: string) => {
    let set = holdSetters.current.get(tabId);
    if (!set) {
      set = (key, on) => {
        const keys = holds.current.get(tabId) ?? new Set<object>();
        if (on) keys.add(key);
        else keys.delete(key);
        if (keys.size > 0) holds.current.set(tabId, keys);
        else holds.current.delete(tabId);
      };
      holdSetters.current.set(tabId, set);
    }
    return set;
  };
  const isHolding = (tabId: string) => (holds.current.get(tabId)?.size ?? 0) > 0;
  const [leaving, setLeaving] = useState<{ tabId: string; run: () => void } | null>(null);
  /** Runs a move of the tab, after "Discard changes?" when a sheet in it has changes. */
  const guarded = (tabId: string, run: () => void) => {
    if (isGuarded(tabId) || isHolding(tabId)) setLeaving({ tabId, run });
    else run();
  };
  const blocker = useBlocker({
    shouldBlockFn: ({ action }) => (action === "BACK" || action === "FORWARD" || action === "GO") && (isGuarded(stateRef.current.activeTab) || isGuarded(SHELL_GUARD)),
    enableBeforeUnload: () => guards.current.size > 0,
    withResolver: true,
  });
  const keepEditing = () => {
    if (blocker.status === "blocked") {
      heldPop.current = true;
      blocker.reset();
    }
    setLeaving(null);
  };
  const discardChanges = () => {
    if (blocker.status === "blocked") {
      const active = stateRef.current.activeTab;
      if (active) guards.current.delete(active);
      guards.current.delete(SHELL_GUARD);
      blocker.proceed();
      return;
    }
    if (!leaving) return;
    guards.current.delete(leaving.tabId);
    holds.current.delete(leaving.tabId);
    setLeaving(null);
    leaving.run();
  };

  const navigateTab = useCallback(
    (tabId: string, place: TabEntry, options?: { replace?: boolean }) => {
      const run = () => {
        if (!options?.replace) routes.pushNext(tabId);
        dispatch({ type: "navigateTab", id: tabId, place, ...(options?.replace ? { replace: true } : {}) });
      };
      // A section shown (replace) stays on the place; a step leaves it.
      if (options?.replace) run();
      else guarded(tabId, run);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [routes, dispatch],
  );

  /** Back (`-1`) or forward (`1`) in the active tab's own history. */
  const goActive = (delta: number) => {
    const tab = stateRef.current.tabs.find((t) => t.id === stateRef.current.activeTab);
    if (tab && canGo(tab, delta)) guarded(tab.id, () => dispatch({ type: "tabGo", id: tab.id, delta }));
  };

  // In memory mode no browser history turns the mouse's back and forward buttons into steps.
  useEffect(() => {
    if (routerConfig.mode !== "memory") return;
    const listener = (event: MouseEvent) => {
      if (event.button !== 3 && event.button !== 4) return;
      event.preventDefault();
      goActive(event.button === 3 ? -1 : 1);
    };
    window.addEventListener("mouseup", listener);
    return () => window.removeEventListener("mouseup", listener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routerConfig.mode]);

  const closeTab = (id: string, force = false) => {
    if (!force && isGuarded(id)) {
      setLeaving({ tabId: id, run: () => closeTab(id) });
      return;
    }
    const live = stateRef.current.live[id];
    if (!force && live && live.status !== "ended") {
      dispatch({ type: "dialog", dialog: { kind: "closeTab", id } });
      return;
    }
    tabActions.current.get(id)?.().stop?.();
    for (const key of autoConnected.current) if (key.startsWith(`${id}\n`)) autoConnected.current.delete(key);
    dispatch({ type: "closeTab", id });
  };
  /** Reload (Open question 68 (o)): the screen mounted again at its place; a draft or a running terminal asks first. */
  const reloadTab = (id: string) =>
    guarded(id, () => {
      // As closing does: the screen's stream ends before it goes (it stays stopped until Start).
      tabActions.current.get(id)?.().stop?.();
      dispatch({ type: "reloadTab", id });
    });
  /** Reopen closed tab: the last one closed, where it was, at the step it showed. */
  const reopenLast = () => {
    const last = stateRef.current.closedTabs[0];
    if (last) dispatch({ type: "reopenTab", id: last.id, step: last.history.index });
  };
  /** Closes several tabs (a group's menu): those holding state stay, and the first of them asks (§3.2). */
  const closeMany = (ids: readonly string[]) => {
    const holds = (id: string) => {
      const live = stateRef.current.live[id];
      return isGuarded(id) || (live !== undefined && live !== null && live.status !== "ended");
    };
    for (const id of ids) if (!holds(id)) closeTab(id, true);
    const asking = ids.find(holds);
    if (asking) closeTab(asking);
  };

  const useTabActionsFor = useCallback(
    (tabId: string) =>
      function useTabActions(handlers: TabActionHandlers) {
        const latest = useRef(handlers);
        latest.current = handlers;
        useEffect(() => {
          tabActions.current.set(tabId, () => latest.current);
          return () => {
            tabActions.current.delete(tabId);
          };
        }, []);
      },
    [],
  );
  const tabHooks = useRef(new Map<string, (h: TabActionHandlers) => void>());
  const hookFor = (tabId: string) => {
    let hook = tabHooks.current.get(tabId);
    if (!hook) {
      hook = useTabActionsFor(tabId);
      tabHooks.current.set(tabId, hook);
    }
    return hook;
  };
  /**
   * The links of a New tab page (68 (n)): its places name their tool and profile, and a pick is a
   * step in this tab (Back returns to the page), Ctrl or Cmd + click another tab.
   */
  const newTabLinks = (t: TabRecord): PlaceLinks => {
    const hrefOf = (place: TabPlace & { tool?: string; profileId?: string }) => {
      const placeTool = place.tool ? toolById(tools, place.tool) : undefined;
      const profile = place.profileId ? profileById(place.profileId) : undefined;
      return placeTool && profile ? placeHref(placeTool, profile, place) : "/";
    };
    return {
      href: (place) => absoluteLink(hrefOf(place)),
      open: (place, intent) => {
        const { profileId } = place as TabPlace & { profileId?: string };
        if (profileId) openPlace(t.id, profileId, place, intent);
      },
      copy: (place) => void copyLink(hrefOf(place)),
      browser: browserTabsOn() && routerConfig.mode !== "memory",
    };
  };
  /** The New tab page's lists: places of connected profiles, the tabs' newest places, connections, closed tabs. */
  // The tab sets no open window holds (68 (i), (u)): listed on the New tab page while one is open,
  // again whenever another window says the sets changed.
  const [earlier, setEarlier] = useState<{ id: string; count: number; titles: string }[] | undefined>(undefined);
  const hasNewTab = state.tabs.some((t) => isNewTab(t));
  const locks = (): Locks | undefined => (browserTabsOn() && typeof navigator !== "undefined" ? navigator.locks : undefined);
  const loadEarlier = useCallback(() => {
    const l = locks();
    if (!l) return;
    void unheldSets({ storage, locks: l, now: Date.now }).then(
      (sets) => setEarlier(sets.map(({ id, set }) => ({ id, count: set.tabs.length, titles: tabsOfSet(set.tabs, tools.map((t) => t.id)).map((t) => t.title).slice(0, 4).join(", ") }))),
      () => undefined,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storage, tools]);
  useEffect(() => {
    if (!hasNewTab) return;
    loadEarlier();
    return onSetsChanged(loadEarlier);
  }, [hasNewTab, loadEarlier]);
  const restoreSet = async (id: string) => {
    const l = locks();
    const set = l ? await takeSet({ storage, locks: l }, id) : null;
    if (set) dispatch({ type: "adoptTabs", tabs: tabsOfSet(set.tabs, tools.map((t) => t.id)) });
    loadEarlier();
  };
  const forgetEarlier = async (id: string) => {
    const l = locks();
    if (l) await forgetSet({ storage, locks: l }, id);
    loadEarlier();
  };
  const newTabPage = () => {
    const placeOfNode = (p: ProfileRecord, t: ToolModule, n: ResourceNode): NewTabPlace => ({
      key: `${p.id}/${n.id}`,
      place: { kind: n.open!.kind, params: n.open!.params, title: n.open!.title, tool: t.id, profileId: p.id },
      detail: `${p.name} · ${t.label}`,
      icon: toolIcon(t),
    });
    const places: NewTabPlace[] = [];
    for (const p of profiles) {
      const t = toolById(tools, p.tool);
      const conn = state.conns[p.id];
      if (!t || conn?.status !== "connected" || !conn.connId) continue;
      const walk = (nodes: readonly ResourceNode[]) => {
        for (const n of nodes) {
          if (n.open) places.push(placeOfNode(p, t, n));
          if (n.children) walk(n.children);
        }
      };
      walk(t.sidebarTree({ profile: p, connId: conn.connId }));
    }
    // The newest places: each tab's steps, newest first, then the closed tabs'; once each.
    const recent: NewTabPlace[] = [];
    const seen = new Set<string>();
    for (const tab of [...state.tabs, ...state.closedTabs]) {
      for (const e of [...tab.history.entries].reverse()) {
        const toolId = e.tool ?? tab.tool;
        const profileId = e.profileId ?? tab.profileId;
        const t = toolById(tools, toolId);
        const p = profileById(profileId);
        const key = `${toolId}\n${profileId}\n${e.kind}\n${JSON.stringify(e.params)}`;
        if (!t || !p || seen.has(key) || isNewTab(e)) continue;
        seen.add(key);
        recent.push({ key, place: { kind: e.kind, params: e.params, title: e.title, tool: toolId, profileId }, detail: `${p.name} · ${t.label}`, icon: toolIcon(t) });
      }
    }
    return {
      places,
      recent: recent.slice(0, 8),
      connections: tools.flatMap((t) => {
        const mine = profiles.filter((p) => p.tool === t.id);
        return mine.length > 0 ? [{ tool: t.id, label: t.label, icon: toolIcon(t), profiles: mine.map((p) => ({ id: p.id, name: p.name })) }] : [];
      }),
      onShowProfile: (toolId: string, profileId: string) => {
        dispatch({ type: "layout", layout: { tool: toolId, sidebarOpen: true } });
        dispatch({ type: "select", nodeId: profileNodeId(profileId) });
      },
      closed: state.closedTabs.slice(0, 8).map((c) => ({ id: c.id, title: titleOf(c), ...(toolById(tools, c.tool) ? { icon: toolIcon(toolById(tools, c.tool)!) } : {}) })),
      onReopen: (id: string) => {
        const c = stateRef.current.closedTabs.find((x) => x.id === id);
        if (c) dispatch({ type: "reopenTab", id, step: c.history.index });
      },
      earlier: browserTabsOn() ? (earlier ?? []) : undefined,
      onRestoreSet: (id: string) => void restoreSet(id),
      onForgetSet: (id: string) => void forgetEarlier(id),
    };
  };
  /** A tab's links to places (DOC-21 §3.2.1, Open question 68 (l)): the tab's tool and profile's URLs. */
  const linksFor = (t: TabRecord): PlaceLinks => {
    const hrefOf = (place: TabPlace) => {
      const placeTool = toolById(tools, t.tool);
      const profile = profileById(t.profileId);
      return placeTool && profile ? placeHref(placeTool, profile, place) : `/${t.tool}`;
    };
    return {
      href: (place) => absoluteLink(hrefOf(place)),
      open: (place, intent) => openPlace(t.id, t.profileId, place, intent),
      copy: (place) => void copyLink(hrefOf(place)),
      browser: browserTabsOn() && routerConfig.mode !== "memory",
    };
  };
  const liveSetters = useRef(new Map<string, (live: LiveState | null) => void>());
  const liveFor = (tabId: string) => {
    let set = liveSetters.current.get(tabId);
    if (!set) {
      set = (live) => dispatch({ type: "live", id: tabId, live });
      liveSetters.current.set(tabId, set);
    }
    return set;
  };

  // --- Actions ----------------------------------------------------------------------------------

  const switchTool = (index: number) => {
    const t = nav[index];
    if (t) dispatch({ type: "layout", layout: { tool: t.id } });
  };

  const cyclePanes = (back: boolean) => {
    const order = PANES;
    const current = document.activeElement?.closest<HTMLElement>("[data-pane]")?.dataset["pane"];
    const i = order.indexOf((current as (typeof PANES)[number]) ?? "tab");
    const next = order[(i + (back ? order.length - 1 : 1)) % order.length]!;
    const el = document.querySelector<HTMLElement>(`[data-pane="${next}"]`);
    (el?.querySelector<HTMLElement>("[role=tree], [role=tab][aria-selected=true], button:not([disabled]), input, [tabindex='0']") ?? el)?.focus();
    setFocusPane((n) => n + 1);
  };

  const exportIds = (ids: string[] | null) => dispatch({ type: "dialog", dialog: { kind: "export", ids } });

  // Whether the person may create any profile (TSK-173): their own needs profiles.personal, a shared
  // one profiles.manage. Without either, every Add connection and Import is off and says why; the
  // server refuses the call anyway (profiles.create carries profiles.personal).
  const createRefusal = (what: string): Refusal | null =>
    session.me && !holdsAnywhere(session.me, "profiles.personal") && !holdsAnywhere(session.me, "profiles.manage")
      ? refusalBefore(session.me, "profiles.personal", what)
      : null;
  const addRefusal = createRefusal(ts(($) => $.access.what.add));
  const importRefusal = createRefusal(ts(($) => $.access.what.import));
  const duplicateRefusal = createRefusal(ts(($) => $.access.what.duplicate));

  const perform = (id: ActionId) => {
    const handlers = state.activeTab ? tabActions.current.get(state.activeTab)?.() : undefined;
    switch (id) {
      case "palette":
        dispatch({ type: "palette", open: !state.paletteOpen });
        break;
      case "tool1":
      case "tool2":
      case "tool3":
      case "tool4":
      case "tool5":
      case "tool6":
      case "tool7":
      case "tool8":
      case "tool9":
        switchTool(Number(id.slice(4)) - 1);
        break;
      case "toggleToolNav":
        // From the rail the drawer opens (over the panes when the window is narrow); from the drawer, the rail.
        dispatch({ type: "layout", layout: { navCollapsed: navCollapsed ? false : width < NAV_DRAWER_FROM ? null : true } });
        break;
      case "findTool":
        if (navCollapsed) dispatch({ type: "layout", layout: { navCollapsed: false } });
        requestAnimationFrame(() => (document.getElementById(FIND_TOOL_ID) ?? document.querySelector<HTMLElement>("[data-pane='rail'] [data-nav-item][tabindex='0']"))?.focus());
        break;
      case "addConnection":
        // The shortcut of a person who cannot create a profile says why, as the off buttons do.
        if (addRefusal) toast.add(refusalToast(addRefusal, session.me, null));
        else dispatch({ type: "dialog", dialog: { kind: "profile", tool: tool.id } });
        break;
      case "exportProfiles":
        exportIds(null);
        break;
      case "importProfiles":
        if (importRefusal) toast.add(refusalToast(importRefusal, session.me, null));
        else dispatch({ type: "dialog", dialog: { kind: "import" } });
        break;
      case "moveProfiles":
        dispatch({ type: "dialog", dialog: { kind: "moveProfiles" } });
        break;
      case "closeTab":
        if (state.activeTab) closeTab(state.activeTab);
        break;
      case "newTab":
        dispatch({ type: "newTab", title: ts(($) => $.newTab.title) });
        break;
      case "duplicateTab":
        if (state.activeTab && !isNewTab(state.tabs.find((t) => t.id === state.activeTab)!)) dispatch({ type: "duplicateTab", id: state.activeTab });
        break;
      case "pinTab": {
        const tab = state.tabs.find((t) => t.id === state.activeTab);
        if (tab) dispatch({ type: "pinTab", id: tab.id, pinned: !tab.pinned });
        break;
      }
      case "reloadTab":
        if (state.activeTab) reloadTab(state.activeTab);
        break;
      case "reopenTab":
        reopenLast();
        break;
      case "nextTab":
      case "prevTab": {
        if (state.tabs.length === 0) break;
        const i = state.tabs.findIndex((t) => t.id === state.activeTab);
        const next = state.tabs[(i + (id === "nextTab" ? 1 : state.tabs.length - 1)) % state.tabs.length]!;
        dispatch({ type: "activateTab", id: next.id });
        break;
      }
      case "back":
        goActive(-1);
        break;
      case "forward":
        goActive(1);
        break;
      case "parent":
        goParent();
        break;
      case "primary":
        handlers?.primary?.();
        break;
      case "stop":
        handlers?.stop?.();
        break;
      case "pause":
        handlers?.pause?.();
        break;
      case "clear":
        handlers?.clear?.();
        break;
      case "find":
        handlers?.find?.();
        break;
      case "refresh":
        if (handlers?.refresh) handlers.refresh();
        else if (activeProfile && connOf(activeProfile.id).status === "failed") void connectProfile(activeProfile.id);
        break;
      case "focusSidebar":
        if (!state.layout.sidebarOpen) dispatch({ type: "layout", layout: { sidebarOpen: true } });
        requestAnimationFrame(() => (document.querySelector<HTMLElement>("[data-pane='sidebar'] [role=tree]") ?? document.querySelector<HTMLElement>("[data-pane='sidebar'] button"))?.focus());
        break;
      case "nextPane":
        cyclePanes(false);
        break;
      case "prevPane":
        cyclePanes(true);
        break;
      case "toggleSidebar":
        dispatch({ type: "layout", layout: { sidebarOpen: !state.layout.sidebarOpen } });
        break;
      case "settings":
        dispatch({ type: "dialog", dialog: { kind: "settings" } });
        break;
      case "shortcuts":
        dispatch({ type: "dialog", dialog: { kind: "shortcuts" } });
        break;
      case "about":
        dispatch({ type: "dialog", dialog: { kind: "about" } });
        break;
    }
  };

  // Global shortcuts (spec §3.4). Text controls keep Mod+F; Mod+Enter goes to the tab.
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      // A key pressed while an input method composes a word (Vietnamese Telex or VNI) belongs to
      // the composition: Mod+Enter must not fire in the middle of a word (DOC-26 §3.9).
      if (event.isComposing || event.keyCode === 229) return;
      const action = actionFor(event);
      if (!action) return;
      if (state.dialog.kind !== "none" || state.paletteOpen) return;
      // On a focused tree node, table row or link to a place, Mod+Enter opens it in a new tab
      // (Open question 68 (m)).
      if (action.id === "primary" && event.target instanceof Element && (event.target.closest("[role=tree], a[data-place]") || event.target instanceof HTMLTableRowElement)) return;
      const inText = inTextControl(event.target);
      if (action.id === "find" && (inText || !state.activeTab)) return;
      // Alt+Left and Alt+Right move by words in a text control (macOS).
      if ((action.id === "back" || action.id === "forward") && inText) return;
      if (action.id === "stop" && !(state.activeTab && state.live[state.activeTab]?.status !== "ended" && state.live[state.activeTab])) return;
      event.preventDefault();
      perform(action.id);
    };
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  });

  // A drawer floating over the panes closes on Escape, as the scrim does on a click.
  useEffect(() => {
    if (!navOverlay) return;
    const listener = (event: KeyboardEvent) => {
      if (event.key === "Escape" && state.dialog.kind === "none" && !state.paletteOpen) dispatch({ type: "layout", layout: { navCollapsed: null } });
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [navOverlay, state.dialog.kind, state.paletteOpen, dispatch]);

  // --- Palette ----------------------------------------------------------------------------------

  const signedIn = session.me !== null;
  const paletteGroups: CommandGroup[] = useMemo(() => {
    type Item = CommandGroup["items"][number];
    const goTo: Item[] = [];
    const actions: Item[] = [];
    const connections: Item[] = [];
    const app: Item[] = [];
    for (const [i, t] of nav.entries()) {
      goTo.push({ id: `tool:${t.id}`, label: `Tool: ${t.label}`, shortcut: i < 9 ? bindingOf(`tool${i + 1}` as ActionId) : "", keywords: [t.id, toolCategory(t)], onSelect: () => switchTool(i) });
    }
    for (const p of profiles) {
      const t = toolById(tools, p.tool);
      const conn = state.conns[p.id];
      if (!t || conn?.status !== "connected" || !conn.connId) continue;
      const walk = (nodes: readonly ResourceNode[]) => {
        for (const n of nodes) {
          if (n.open) goTo.push({ id: `res:${p.id}/${n.id}`, label: n.open.title, keywords: [p.name, t.label], onSelect: (keys) => openResource(p.id, n, openIntent(keys)) });
          if (n.children) walk(n.children);
        }
      };
      walk(t.sidebarTree({ profile: p, connId: conn.connId }));
    }
    // Open tabs, to switch to one (Open question 68 (f), (z)): Go to opens a place in the tab one is in.
    const openTabs: Item[] = state.tabs.map((tab) => ({ id: `tab:${tab.id}`, label: ts(($) => $.palette.tab, { title: titleOf(tab) }), keywords: [profileById(tab.profileId)?.name ?? ""], onSelect: () => dispatch({ type: "activateTab", id: tab.id }) }));
    for (const a of ACTIONS) {
      if (a.id === "palette") continue;
      const toolIndex = a.id.startsWith("tool") ? Number(a.id.slice(4)) - 1 : -1;
      const label = toolIndex >= 0 ? (nav[toolIndex] ? ts(($) => $.palette.switchTo, { tool: nav[toolIndex]!.label }) : ts(($) => $.palette.noTool, { action: a.label })) : a.label;
      const item: Item = {
        id: a.id,
        label,
        shortcut: bindingOf(a.id),
        ...(a.keywords ? { keywords: a.keywords } : {}),
        disabled:
          (toolIndex >= 0 && !nav[toolIndex]) ||
          ((a.group === "live" || a.id === "primary" || a.id === "closeTab") && !state.activeTab) ||
          ((a.id === "back" || a.id === "forward") && !(activeTab && canGo(activeTab, a.id === "back" ? -1 : 1))) ||
          (a.id === "parent" && !(activeTab && navOf(activeTab, profileById(activeTab.profileId))?.crumbs.slice(0, -1).some((c) => c.open))) ||
          (a.id === "addConnection" && addRefusal !== null) ||
          (a.id === "importProfiles" && importRefusal !== null),
        onSelect: () => perform(a.id),
      };
      if (a.group === "app") app.push(item);
      else if (a.group === "connections") connections.push(item);
      else actions.push(item);
    }
    for (const p of profiles) {
      const t = toolById(tools, p.tool);
      if (!t) continue;
      const conn = state.conns[p.id] ?? DISCONNECTED;
      if (conn.status === "connected" || conn.status === "connecting") connections.push({ id: `disconnect:${p.id}`, label: ts(($) => $.palette.disconnect, { tool: t.label, profile: p.name }), onSelect: () => disconnectProfile(p.id) });
      else connections.push({ id: `connect:${p.id}`, label: ts(($) => $.palette.connect, { tool: t.label, profile: p.name }), keywords: [t.id], onSelect: () => void connectProfile(p.id) });
      if (conn.status === "connected" && conn.connId) {
        for (const ta of t.actions) actions.push({ id: `action:${p.id}:${ta.id}`, label: ts(($) => $.palette.actionOn, { action: ta.label, profile: p.name }), ...(ta.keywords ? { keywords: ta.keywords } : {}), onSelect: () => void ta.run({ client, profile: p, connId: conn.connId!, openTab: (open) => openResource(p.id, { id: "", label: open.title, open }) }) });
      }
    }
    for (const t of tools) connections.push({ id: `add:${t.id}`, label: ts(($) => $.palette.add, { tool: t.label }), disabled: addRefusal !== null, onSelect: () => dispatch({ type: "dialog", dialog: { kind: "profile", tool: t.id } }) });
    if (signedIn) {
      if (session.me && holdsAnywhere(session.me, "admin.users.read")) app.push({ id: "account:admin", label: ts(($) => $.palette.admin), keywords: ["administration", "people", "roles", "groups"], onSelect: () => setAdminOpen(true) });
      if (session.me && holdsAnywhere(session.me, "audit.read")) app.push({ id: "account:audit", label: ts(($) => $.palette.audit), keywords: ["audit", "who did what", "history", "security"], onSelect: () => setAuditOpen(true) });
      app.push({ id: "account:sessions", label: ts(($) => $.palette.sessions), keywords: ["account", "sign out"], onSelect: () => setSessionsOpen(true) });
      app.push({ id: "account:signout", label: ts(($) => $.palette.signOut), keywords: ["account", "log out"], onSelect: () => void signOut(routerConfig.basePath) });
    }
    return [
      { label: ts(($) => $.palette.group.goTo), items: goTo },
      { label: ts(($) => $.palette.group.openTabs), items: openTabs },
      { label: ts(($) => $.palette.group.actions), items: actions },
      { label: ts(($) => $.palette.group.connections), items: connections },
      { label: ts(($) => $.palette.group.app), items: app },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tools, nav, profiles, state.conns, state.tabs, state.activeTab, client, navCollapsed, width, signedIn, addRefusal !== null, importRefusal !== null, ts]);

  // --- Dialog helpers ---------------------------------------------------------------------------

  const dialog = state.dialog;
  const closeDialog = () => dispatch({ type: "dialog", dialog: { kind: "none" } });
  const profileDialog = dialog.kind === "profile" ? dialog : null;
  const sheetTool = profileDialog ? (toolById(tools, profileDialog.tool) ?? tool) : tool;
  const sheetBase = profileDialog?.editId ? profiles.find((p) => p.id === profileDialog.editId) : profileDialog?.duplicateOf ? profiles.find((p) => p.id === profileDialog.duplicateOf) : profileDialog?.copyOf ? profiles.find((p) => p.id === profileDialog.copyOf) : undefined;
  const sheetMode = profileDialog?.editId ? "edit" : profileDialog?.duplicateOf ? "duplicate" : "add";
  // How many people a new shared profile of this tool reaches: asked of administrators while the add sheet is open.
  const canShareProfiles = session.me ? holdsAnywhere(session.me, "profiles.manage") && holdsAnywhere(session.me, "admin.users.read") : false;
  const audience = useAudience(client, canShareProfiles && profileDialog !== null && sheetMode === "add", sheetTool.id);
  const takenNames = new Set(profiles.filter((p) => p.tool === sheetTool.id && !(sheetMode === "edit" && p.id === sheetBase?.id)).map((p) => p.name));
  const exportCount = dialog.kind === "export" ? (dialog.ids ?? profiles.map((p) => p.id)).length : 0;
  const deleting = dialog.kind === "deleteProfile" ? profiles.find((p) => p.id === dialog.id) : undefined;
  const closing = dialog.kind === "closeTab" ? state.tabs.find((t) => t.id === dialog.id) : undefined;

  const doExport = (includeSecrets: boolean) => {
    if (dialog.kind !== "export") return;
    const ids = new Set(dialog.ids ?? profiles.map((p) => p.id));
    const file = exportFile(
      profiles.filter((p) => ids.has(p.id)),
      { includeSecrets, app: state.info?.version ?? "0.1.0", hosts: sshHosts(), routes: savedRoutes(), proxies: savedProxies() },
    );
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFileName();
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    closeDialog();
    toast.add({ title: ts(($) => $.toast.exported, { count: ids.size }), description: includeSecrets ? ts(($) => $.toast.exportedSecrets) : ts(($) => $.toast.exportedNoSecrets), type: "success" });
  };

  const doImport = async (plan: ImportPlan) => {
    const stored = stateRef.current.profiles ?? [];
    // Replace keeps the stored profile (an edit of it); anything else is a new profile, imported
    // once per record id (a second import of the same file makes nothing new).
    const { writes } = applyImport(plan, stored);
    // The SSH hosts and proxies come first, then the routes over them, then the profiles, each
    // once per item of the file (DOC-23 §8.1). An imported route's command arrives not confirmed.
    const routesNamed = new Set(writes.map((w) => w.fields["routeId"]).filter((id): id is string => typeof id === "string"));
    const fileRoutes = plan.routes.filter((r) => routesNamed.has(r.id));
    const hostsNamed = new Set(writes.map((w) => w.fields["sshHostId"]));
    for (const r of fileRoutes) for (const h of r.hops) if (h.kind === "ssh" || h.kind === "sshCommand") hostsNamed.add(h.sshHostId);
    const ids = new Map<string, string>();
    // What the written connections are reached from, all the way up.
    const reached = new Set<string>();
    const upward = (line: { from?: { kind: string; id?: string } | null } | undefined) => {
      const id = line?.from?.id;
      if (id === undefined || reached.has(id)) return;
      reached.add(id);
      upward(plan.hosts.find((h) => h.id === id)?.line ?? plan.proxies.find((p) => p.id === id)?.line);
    };
    for (const write of writes) upward(write.line);
    for (const r of fileRoutes) for (const h of r.hops) if (h.kind === "proxy") reached.add(h.proxyId);
    for (const id of hostsNamed) if (typeof id === "string") reached.add(id);
    for (const { kind, item } of parentsFirst(plan)) {
      if (!reached.has(item.id)) continue;
      const line = item.line ? { line: importedLine(item.line, ids) } : {};
      if (kind === "sshHost") {
        const out = await client.sshHosts.import({ sourceId: item.id, name: item.name, owner: { kind: "personal" }, fields: item.fields, ...line });
        ids.set(item.id, out.host.id);
      } else {
        const out = await client.proxies.import({ sourceId: item.id, name: item.name, owner: { kind: "personal" }, fields: item.fields, ...line });
        ids.set(item.id, out.proxy.id);
      }
    }
    for (const r of fileRoutes) {
      const out = await client.routes.import({ sourceId: r.id, name: r.name, owner: { kind: "personal" }, kind: r.kind, hops: r.hops.map((h) => remapHop(h, ids)) });
      ids.set(r.id, out.route.id);
    }
    if (fileRoutes.length > 0) await reloadRoutes(client).catch(() => {});
    for (const write of writes) {
      const host = write.fields["sshHostId"];
      const route = write.fields["routeId"];
      const fields = { ...write.fields };
      if (typeof host === "string" && ids.has(host)) fields["sshHostId"] = ids.get(host);
      if (typeof route === "string" && ids.has(route)) fields["routeId"] = ids.get(route);
      const record = { ...write, fields };
      const existing = stored.find((p) => p.id === record.id);
      const line = record.line ? importedLine(record.line, ids) : undefined;
      // Replace over a stored line keeps that line unless the file has one: a route beside it is refused.
      if (existing?.line) delete record.fields["routeId"];
      if (existing) await saveServerProfile(client, record, { mode: "edit", base: existing, ...(line ? { line: { ...draftOfLine(record.line), from: line.from ?? null } } : {}) });
      else await importRecord(client, record, false, line);
    }
    // A file from before the tree names routes: the server turns them into lines (DOC-29).
    if (writes.some((w) => !w.line)) await client.lines.adopt({});
    await reloadProfiles();
    closeDialog();
    toast.add({ title: ts(($) => $.toast.imported, { count: writes.length }), type: "success" });
  };

  /** The backup before a move: the browser's records with their secrets, in plain text. */
  const doBackup = () => {
    const file = exportFile(browserProfiles, { includeSecrets: true, app: state.info?.version ?? "0.1.0" });
    const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const name = exportFileName();
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return name;
  };

  const doMove = async (plan: MovePlan, run: MoveRun) => {
    const result = await moveToServer(client, storage, browserProfiles, plan.shared, (m) => dispatch({ type: "remapProfile", from: m.from, to: m.to }), { only: plan.only, names: plan.names, signal: run.signal, onProgress: run.onProgress });
    await reloadProfiles();
    await reloadBrowserProfiles();
    return result;
  };

  const doDelete = async (id: string) => {
    disconnectProfile(id);
    for (const t of stateRef.current.tabs) if (t.profileId === id) closeTab(t.id, true);
    const record = profileById(id);
    if (record) await deleteServerProfile(client, record);
    await reloadProfiles();
    closeDialog();
  };

  // --- Render -----------------------------------------------------------------------------------

  const activeConn = activeProfile ? (state.conns[activeProfile.id] ?? DISCONNECTED) : null;
  const activeLive = state.activeTab ? state.live[state.activeTab] : null;
  const notify = useCallback(
    (n: Notice) =>
      toast.add({
        title: n.title,
        ...(n.description ? { description: n.description } : {}),
        type: n.type,
        timeout: n.action ? 10_000 : 3000,
        ...(n.action ? { actionProps: { children: n.action.label, onClick: n.action.onClick } } : {}),
      }),
    [toast],
  );
  const copyLink = async (href: string) => {
    const link = absoluteLink(href);
    try {
      await navigator.clipboard.writeText(link);
      notify({ title: ts(($) => $.toast.copiedLink), description: link.length > 64 ? `${link.slice(0, 61)}…` : link, type: "success" });
    } catch {
      notify({ title: ts(($) => $.toast.copyLinkFailed), description: ts(($) => $.toast.copyLinkFailedDetail), type: "warning" });
    }
  };
  const missingLink = state.missingLink;
  const linkTool = missingLink ? toolById(tools, missingLink.tool) : undefined;
  const linkPage = (link: MissingLink) => {
    const crumbs = navCrumbs(link.href, undefined, link.profileName, link.title, null);
    return (
      <MissingProfilePage
        toolLabel={linkTool?.label ?? link.tool}
        profileName={link.profileName}
        where={crumbs.length > 1 ? crumbs.slice(1).map((c) => c.label).join(" › ") : ""}
        others={profiles.filter((p) => p.tool === link.tool)}
        onCreate={() => dispatch({ type: "dialog", dialog: { kind: "profile", tool: link.tool, name: link.profileName } })}
        onImport={() => perform("importProfiles")}
        createRefusal={addRefusal}
        importRefusal={importRefusal}
        onOpenWith={openLinkWith}
        nav={
          <NavRow
            crumbs={crumbs}
            link={link.href}
            onCopyLink={() => void copyLink(link.href)}
            canBack={false}
            canForward={false}
            onBack={() => {}}
            onForward={() => {}}
            stepCount={0}
            steps={() => []}
            onStep={() => {}}
          />
        }
      />
    );
  };
  const toolState =(t: ToolModule): ToolState => {
    const mine = profiles.filter((p) => p.tool === t.id);
    return { connected: mine.filter((p) => state.conns[p.id]?.status === "connected").length, failed: mine.some((p) => state.conns[p.id]?.status === "failed") };
  };

  // Why the person cannot use a tool: none of their roles holds its read permission anywhere (and they keep no personal profiles).
  const lockedBy = (t: ToolModule): Refusal | null =>
    session.me && !toolOpen(session.me, t.id) ? refusalBefore(session.me, toolPerm(t.id), ts(($) => $.access.using, { tool: t.label }), { profile: ts(($) => $.access.aToolProfile, { tool: t.label }) }) : null;
  const toolRefusal = lockedBy(tool);
  const access: AccessValue = {
    me: session.me,
    admins: null,
    openMyAccess: () => setMyAccessOpen(true),
    profileName: (id) => stateRef.current.profiles?.find((p) => p.id === id)?.name,
    profileWorkspace: (id) => {
      const owner = stateRef.current.profiles?.find((p) => p.id === id)?.owner;
      return owner?.kind === "workspace" ? owner.id : undefined;
    },
  };

  return (
    <AccessProvider value={access}>
    <NoticeContext value={notify}>
    <SidebarProvider open={state.layout.sidebarOpen} onOpenChange={(open) => dispatch({ type: "layout", layout: { sidebarOpen: open } })} className="h-full">
      <Tabs value={missingLink ? LINK_TAB : (state.activeTab ?? "")} onValueChange={(v) => {
          const value = String(v);
          if (value === LINK_TAB) return;
          routes.personMoved();
          dispatch({ type: "activateTab", id: value });
        }} size="medium" className="mc-root flex h-full min-h-0 w-full flex-col gap-0 text-fg">
        {expiry ? (
          <ExpiryBar
            expiry={expiry}
            onStay={() => void session.refresh()}
            onSignInAgain={() => {
              // The time limit cannot be extended: end this session, keep the page and its work, and sign in again at the other tab.
              void signOut(routerConfig.basePath, fetch, () => {}).then(signInAgain.open);
            }}
            onLater={laterExpiry}
          />
        ) : null}
        {browserProfiles.length > 0 && !moveBarHidden && dialog.kind !== "moveProfiles" ? (
          <Alert layout="banner" intent="info" data-testid="move-bar">
            <AlertTitle>{ts(($) => $.moveBar.title, { count: browserProfiles.length })}</AlertTitle>
            <AlertDescription>{ts(($) => $.moveBar.detail, { count: browserProfiles.length })}</AlertDescription>
            <AlertActions>
              <Button appearance="secondary" size="small" onClick={() => dispatch({ type: "dialog", dialog: { kind: "moveProfiles" } })}>
                {ts(($) => $.moveBar.move)}
              </Button>
              <Button size="small" appearance="subtle" onClick={() => setMoveBarHidden(true)}>
                {ts(($) => $.moveBar.later)}
              </Button>
            </AlertActions>
          </Alert>
        ) : null}
        <header className="flex shrink-0 items-center gap-inline-md py-inset-xs ps-inset-xs pe-inset-sm" aria-label={ts(($) => $.titleArea)}>
          <SidebarTrigger aria-label={actionLabel("toggleSidebar")} />
          <span className="flex shrink-0 items-center gap-inline-md pe-inline-lg text-body-1-strong">
            <Icon icon={Server} filled size="lg" tone="accent" />
            {PRODUCT}
          </span>
          <TabStrip
            tools={tools}
            tabs={state.tabs}
            activeTab={state.activeTab}
            live={state.live}
            conns={state.conns}
            profileName={(id) => profileById(id)?.name ?? id}
            titleOf={titleOf}
            missingLink={missingLink}
            linkTab={LINK_TAB}
            onCloseLink={() => dispatch({ type: "missingLink", link: null })}
            onClose={(id) => closeTab(id)}
            onCloseMany={closeMany}
            onMoveTab={(id, index) => dispatch({ type: "moveTab", id, index })}
            onRevealAgain={() => setRevealAgain((n) => n + 1)}
            onDuplicate={(id) => dispatch({ type: "duplicateTab", id })}
            onPin={(id, pinned) => dispatch({ type: "pinTab", id, pinned })}
            onReload={reloadTab}
            onReopen={state.closedTabs.length > 0 ? reopenLast : null}
            onNewTab={() => perform("newTab")}
            closed={state.closedTabs.map((c) => ({ id: c.id, title: titleOf(c) }))}
            onReopenTab={(id) => {
              const c = stateRef.current.closedTabs.find((x) => x.id === id);
              if (c) dispatch({ type: "reopenTab", id, step: c.history.index });
            }}
            {...(browserTabsOn() && routerConfig.mode !== "memory"
              ? {
                  onOpenBrowserTab: (id: string) => {
                    const t = state.tabs.find((x) => x.id === id);
                    if (t) openPlace(t.id, t.profileId, t, "browser");
                  },
                }
              : {})}
            onCopyLink={(id) => {
              const t = state.tabs.find((x) => x.id === id);
              const tabTool = t ? toolById(tools, t.tool) : undefined;
              const profile = t ? profileById(t.profileId) : undefined;
              if (t && tabTool && profile) void copyLink(placeHref(tabTool, profile, t));
            }}
          />
          <span className="flex-1" />
          <Button appearance="secondary" className="w-panel-xs justify-start font-normal text-fg-muted" aria-haspopup="dialog" onClick={() => dispatch({ type: "palette", open: true })}>
            <Icon icon={Search} />
            <span className="flex-1 text-start">{ts(($) => $.searchCommands)}</span>
            <Kbd>{bindingOf("palette")}</Kbd>
          </Button>
          <Tooltip>
            <TooltipTrigger render={<IconButton aria-label={actionLabel("settings")} onClick={() => perform("settings")} />}>
              <Icon icon={SettingsIcon} />
            </TooltipTrigger>
            <TooltipContent>{ts(($) => $.withKey, { action: actionLabel("settings"), key: bindingOf("settings") })}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger render={<IconButton aria-label={actionLabel("shortcuts")} onClick={() => perform("shortcuts")} />}>
              <Icon icon={QuestionCircle} />
            </TooltipTrigger>
            <TooltipContent>{ts(($) => $.withKey, { action: actionLabel("shortcuts"), key: bindingOf("shortcuts") })}</TooltipContent>
          </Tooltip>
          {session.me ? (
            <AccountMenu me={session.me} onWorkspace={openWorkspaceSettings} idpName={idpName} startedMs={session.startedMs} settingsBinding={bindingOf("settings")} onSessions={() => setSessionsOpen(true)} onMyAccess={() => setMyAccessOpen(true)} {...(holdsAnywhere(session.me, "admin.users.read") ? { onAdmin: () => setAdminOpen(true) } : {})} {...(holdsAnywhere(session.me, "audit.read") ? { onAudit: () => setAuditOpen(true) } : {})} onSettings={() => perform("settings")} onSignOut={() => void signOut(routerConfig.basePath)} />
          ) : null}
        </header>
        <div className="relative flex min-h-0 flex-1">
          <ToolNav
            tools={tools}
            selected={tool.id}
            onSelect={(id) => {
              routes.personMoved();
              dispatch({ type: "layout", layout: { tool: id, ...(navOverlay ? { navCollapsed: null } : {}) } });
            }}
            stateOf={toolState}
            collapsed={navCollapsed}
            overlay={navOverlay}
            onToggleCollapsed={() => perform("toggleToolNav")}
            pinned={state.layout.pinnedTools}
            onTogglePin={(id) => dispatch({ type: "layout", layout: { pinnedTools: state.layout.pinnedTools.includes(id) ? state.layout.pinnedTools.filter((p) => p !== id) : [...state.layout.pinnedTools, id] } })}
            closedCategories={state.layout.closedCategories}
            onToggleCategory={(c) => dispatch({ type: "layout", layout: { closedCategories: state.layout.closedCategories.includes(c) ? state.layout.closedCategories.filter((x) => x !== c) : [...state.layout.closedCategories, c] } })}
            bindingAt={(i) => (i >= 0 && i < 9 ? bindingOf(`tool${i + 1}` as ActionId) : "")}
            onAbout={() => perform("about")}
            findId={FIND_TOOL_ID}
            lockedBy={lockedBy}
          />
          {navOverlay ? <div aria-hidden="true" className="absolute inset-0 z-[var(--by-z-sticky)] bg-scrim" onClick={() => dispatch({ type: "layout", layout: { navCollapsed: null } })} /> : null}
          <Resizable orientation="horizontal" sizes={state.layout.sidebarOpen ? state.layout.shellSizes : [0, 100]} onSizesChange={(sizes) => state.layout.sidebarOpen && dispatch({ type: "layout", layout: { shellSizes: sizes } })} className="min-h-0 flex-1 ps-gap-sm pe-gap-sm" aria-label={ts(($) => $.sidebarAndWorkspace)}>
            <ResizablePanel minSize={state.layout.sidebarOpen ? 12 : 0} maxSize={state.layout.sidebarOpen ? 50 : 0}>
              <Sidebar aria-label={ts(($) => $.sidebar.label, { tool: tool.label })} collapsible="offcanvas" className="h-full w-full rounded-lg border shadow-layer" data-pane="sidebar">
                <SidebarHeader className="flex-row items-start justify-between gap-inline-md pt-inset-md pb-stack-sm ps-inset-md pe-inset-sm">
                  <span className="flex min-w-0 flex-col gap-stack-xs">
                    <span className="text-subtitle-2">{tool.label}</span>
                    <span className="text-caption-1 text-fg-muted" data-testid="connections-summary">
                      {(() => {
                        const n = profiles.filter((p) => p.tool === tool.id).length;
                        return n === 0 ? ts(($) => $.sidebar.none) : ts(($) => $.sidebar.count, { count: n, connected: toolState(tool).connected });
                      })()}
                    </span>
                    {focusedTab && focusedTab.tool !== tool.id ? (
                      // A tool picked by hand (DOC-21 §3.2.1): the tree goes back to the tab's tool on the next tab focus.
                      <span className="text-caption-1 text-fg-muted" data-testid="tree-by-hand">
                        {ts(($) => $.sidebar.byHand, { tool: toolById(tools, focusedTab.tool)?.label ?? focusedTab.tool })}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-inline-md">
                    {importRefusal ? (
                      // No profile may be created (TSK-173): the button stays, off, and says why.
                      <Gated refusal={importRefusal}>
                        <IconButton aria-label={actionLabel("importProfiles")}>
                          <Icon icon={ArrowImport} />
                        </IconButton>
                      </Gated>
                    ) : (
                      <Tooltip>
                        <TooltipTrigger render={<IconButton aria-label={actionLabel("importProfiles")} onClick={() => perform("importProfiles")} />}>
                          <Icon icon={ArrowImport} />
                        </TooltipTrigger>
                        <TooltipContent>{actionLabel("importProfiles")}</TooltipContent>
                      </Tooltip>
                    )}
                    {toolRefusal || addRefusal ? (
                      // A locked tool (TSK-172), or no profile may be created (TSK-173): the button
                      // stays, off, and says why.
                      <Gated refusal={toolRefusal ?? addRefusal}>
                        <IconButton aria-label={actionLabel("addConnection")}>
                          <Icon icon={Add} />
                        </IconButton>
                      </Gated>
                    ) : (
                      <Tooltip>
                        <TooltipTrigger render={<IconButton aria-label={actionLabel("addConnection")} onClick={() => perform("addConnection")} />}>
                          <Icon icon={Add} />
                        </TooltipTrigger>
                        <TooltipContent>{ts(($) => $.withKey, { action: actionLabel("addConnection"), key: bindingOf("addConnection") })}</TooltipContent>
                      </Tooltip>
                    )}
                  </span>
                </SidebarHeader>
                <SidebarContent className="min-h-0 flex-1 p-0">
                  {toolRefusal ? (
                    // The workspace beside it shows the whole refusal (TSK-172).
                    <p className="m-0 p-inset-md text-caption-1 text-fg-muted" data-testid="tool-locked">
                      {ts(($) => $.sidebar.locked, { headline: headline(toolRefusal) })}
                    </p>
                  ) : (
                  <ConnectionList
                    tool={tool}
                    profiles={state.profiles === null ? null : profiles.filter((p) => p.tool === tool.id)}
                    recordStates={state.recordStates}
                    conns={state.conns}
                    selected={state.selectedNode}
                    onSelect={(nodeId) => dispatch({ type: "select", nodeId })}
                    onConnect={connectProfile}
                    onDisconnect={disconnectProfile}
                    onOpenResource={openResource}
                    onCopyLink={(profileId, node) => {
                      const profile = profileById(profileId);
                      const placeTool = profile ? toolById(tools, profile.tool) : undefined;
                      if (profile && placeTool && node.open) void copyLink(placeHref(placeTool, profile, { kind: node.open.kind, params: node.open.params }));
                    }}
                    onAdd={() => perform("addConnection")}
                    onImport={() => perform("importProfiles")}
                    addRefusal={addRefusal}
                    importRefusal={importRefusal}
                    duplicateRefusal={duplicateRefusal}
                    onEdit={(id) => dispatch({ type: "dialog", dialog: { kind: "profile", tool: tool.id, editId: id } })}
                    onDuplicate={(id) => dispatch({ type: "dialog", dialog: { kind: "profile", tool: tool.id, duplicateOf: id } })}
                    onExport={(id) => exportIds([id])}
                    onDelete={(id) => dispatch({ type: "dialog", dialog: { kind: "deleteProfile", id } })}
                    expanded={state.treeExpanded}
                    onExpandedChange={(profileId, ids) => dispatch({ type: "treeExpanded", profileId, ids })}
                    reveal={state.reveal}
                    onRevealed={(seq, nodeId, done) => dispatch({ type: "revealed", seq, nodeId, done })}
                    onMoveOwner={setMoving}
                    onAddTo={(owner) => dispatch({ type: "dialog", dialog: { kind: "profile", tool: tool.id, owner } })}
                    onUpdateProfile={async (id, change) => {
                      const record = profileById(id);
                      if (record) await saveProfile({ ...change(record), updatedAt: new Date().toISOString() });
                    }}
                  />
                  )}
                </SidebarContent>
              </Sidebar>
            </ResizablePanel>
            <ResizableHandle aria-label={ts(($) => $.resizeSidebar)} disabled={!state.layout.sidebarOpen} withGrip className={gapHandle} />
            <ResizablePanel minSize={40}>
              <SidebarInset className="flex h-full min-h-0 flex-col" data-pane="tab">
                {missingLink ? (
                  <TabsContent value={LINK_TAB} className="min-h-0 flex-1 p-0">
                    <section aria-label={missingLink.title} className={cn(layerSurface, "flex h-full min-h-0 flex-col")}>
                      {linkPage(missingLink)}
                    </section>
                  </TabsContent>
                ) : null}
                {state.tabs.length === 0 && !missingLink && toolRefusal ? (
                  // A locked tool says why, not "Add a connection" (TSK-172).
                  <section aria-label={ts(($) => $.start.label)} className={cn(layerSurface, "flex h-full min-h-0 flex-col")}>
                    <AccessPage refusal={toolRefusal} title={ts(($) => $.start.locked, { tool: tool.label })} />
                  </section>
                ) : state.tabs.length === 0 && !missingLink ? (
                  <section aria-label={ts(($) => $.start.label)} className={cn(layerSurface, "flex h-full min-h-0 flex-col")}>
                    <EmptyState className="m-auto">
                      <EmptyStateIcon className="size-auto bg-accent-subtle p-inset-md text-accent-subtle-fg [&_svg]:size-inset-xl!">
                        <Icon icon={toolIcon(tool)} />
                      </EmptyStateIcon>
                      <EmptyStateTitle className="text-subtitle-1">
                        {profiles.some((p) => p.tool === tool.id) ? ts(($) => $.start.noTabs) : addRefusal ? ts(($) => $.connections.none, { tool: tool.label }) : ts(($) => $.start.add, { tool: tool.label })}
                      </EmptyStateTitle>
                      <EmptyStateDescription>{ts(($) => $.start.detail)}</EmptyStateDescription>
                      <EmptyStateActions>
                        {/* No profile may be created (TSK-173): the button stays, off, and says why. */}
                        <Gated refusal={addRefusal}>
                          <Button appearance="primary" onClick={() => perform("addConnection")}>
                            <Icon icon={Add} /> {actionLabel("addConnection")}
                          </Button>
                        </Gated>
                      </EmptyStateActions>
                      <dl className="mt-stack-md flex flex-col gap-stack-sm text-start">
                        {(addRefusal ? (["palette", "settings", "shortcuts"] as const) : (["palette", "addConnection", "settings", "shortcuts"] as const)).map((id) => (
                          <div key={id} className="flex items-center gap-inline-lg">
                            <dt className="flex w-panel-xs justify-end">
                              <Kbd>{bindingOf(id)}</Kbd>
                            </dt>
                            <dd className="m-0 w-panel-xs text-fg-muted">{actionLabel(id)}</dd>
                          </div>
                        ))}
                      </dl>
                    </EmptyState>
                  </section>
                ) : (
                  state.tabs.map((t) => (
                    <TabsContent key={t.id} value={t.id} keepMounted className="min-h-0 flex-1 p-0">
                      <KeptHeights>
                        <section aria-label={titleOf(t)} className={cn(layerSurface, "flex h-full min-h-0 flex-col")}>
                          {isNewTab(t) ? (
                            <PlaceLinkContext value={newTabLinks(t)}>
                              <PlaceMenu className="flex min-h-0 flex-1 flex-col">
                                <NewTabPage {...newTabPage()} />
                              </PlaceMenu>
                            </PlaceLinkContext>
                          ) : (
                          <TabBody
                            tab={t}
                            tools={tools}
                            profile={profiles.find((p) => p.id === t.profileId)}
                            conn={state.conns[t.profileId] ?? DISCONNECTED}
                            active={state.activeTab === t.id}
                            connect={() => void connectProfile(t.profileId)}
                            cancelConnect={() => dispatch({ type: "conn", profileId: t.profileId, conn: DISCONNECTED })}
                            editProfile={() => dispatch({ type: "dialog", dialog: { kind: "profile", tool: t.tool, editId: t.profileId } })}
                            nav={navOf(t, profiles.find((p) => p.id === t.profileId))}
                            guard={guardFor(t.id)}
                            holds={holdsFor(t.id)}
                            links={linksFor(t)}
                            reload={state.reloads[t.id] ?? 0}
                            trust={() => {
                              const details = state.conns[t.profileId]?.error?.hostKey;
                              if (details) setHostKeyPrompt({ profileId: t.profileId, details });
                            }}
                            tabProps={{
                              client,
                              useTabActions: hookFor(t.id),
                              onLive: liveFor(t.id),
                              note,
                              openTab: (open) => openTabOf(t.profileId, open),
                              navigate: (place, options) => navigateTab(t.id, place, options),
                              go: (place, event) => openPlace(t.id, t.profileId, place, openIntent(event)),
                              updateProfile: async (change) => {
                                const record = profileById(t.profileId);
                                if (record) await saveProfile({ ...change(record), updatedAt: new Date().toISOString() });
                              },
                            }}
                          />
                          )}
                        </section>
                      </KeptHeights>
                    </TabsContent>
                  ))
                )}
              </SidebarInset>
            </ResizablePanel>
          </Resizable>
        </div>
        <StatusBar aria-label={ts(($) => $.status.label)} className="h-auto gap-inline-md border-t-0 bg-transparent py-inline-xs ps-inset-sm pe-inset-xs">
          <StatusBarItem className="text-fg">
            <Icon icon={toolIcon(tool)} />
            <span>{activeProfile ? `${toolById(tools, activeProfile.tool)?.label ?? activeProfile.tool} · ${activeProfile.name}` : tool.label}</span>
          </StatusBarItem>
          {activeConn ? (
            <StatusBarItem>
              <span>{connStatusText(ts, activeConn.status)}</span>
            </StatusBarItem>
          ) : null}
          <StatusBarItem live>
            <span>{activeLive ? liveText(activeLive) : ""}</span>
          </StatusBarItem>
          <StatusBarSpacer />
          {session.me ? (
            <StatusBarItem>
              <Icon icon={Person} />
              <span data-testid="status-person">{[nameOf(session.me), mainRole(session.me.roles)].filter(Boolean).join(" · ")}</span>
            </StatusBarItem>
          ) : null}
          <StatusBarItem>
            <Icon icon={Server} />
            <span>{state.server === "online" ? (state.info?.publicOrigin ?? location.host) : state.server === "connecting" ? ts(($) => $.status.server.connecting) : state.server === "signedOut" ? ts(($) => $.status.server.signedOut) : ts(($) => $.status.server.lost)}</span>
          </StatusBarItem>
          <StatusBarButton className="h-control-sm" title={ts(($) => $.status.density)} onClick={() => dispatch({ type: "settings", settings: { density: state.settings.density === "compact" ? "comfortable" : "compact" } })}>
            <Icon icon={Options} />
            <span>{state.settings.density === "compact" ? ts(($) => $.density.compact, { ns: "settings" }) : ts(($) => $.density.comfortable, { ns: "settings" })}</span>
          </StatusBarButton>
          <StatusBarButton className="h-control-sm" title={ts(($) => $.status.scheme)} onClick={() => dispatch({ type: "settings", settings: { colorScheme: state.settings.colorScheme === "dark" ? "light" : state.settings.colorScheme === "light" ? "system" : "dark" } })}>
            <Icon icon={Window} />
            <span>{state.settings.colorScheme === "system" ? ts(($) => $.status.systemTheme) : state.settings.colorScheme === "dark" ? ts(($) => $.scheme.dark, { ns: "settings" }) : ts(($) => $.scheme.light, { ns: "settings" })}</span>
          </StatusBarButton>
          {state.info ? (
            <StatusBarButton className="h-control-sm" onClick={() => perform("about")}>
              {PRODUCT} {state.info.version}
            </StatusBarButton>
          ) : null}
        </StatusBar>
      </Tabs>

      <CommandPalette groups={paletteGroups} open={state.paletteOpen} onOpenChange={(open) => dispatch({ type: "palette", open })} hotkeys={["Mod+K", "Mod+Shift+P"]}
        placeholder={ts(($) => $.palette.placeholder)}
        footer={
          // The keys that open a place differently (Open question 68 (f)).
          <>
            <span>
              <Kbd>{bindingOf("primary").split("+").at(-1)}</Kbd> {ts(($) => $.place.open)}
            </span>
            <span>
              <Kbd>{bindingOf("primary")}</Kbd> {ts(($) => $.place.openNewTab)}
            </span>
          </>
        }
      />

      <LeaveGuardContext value={guardFor(SHELL_GUARD)}>
      <ProfileSheet
        open={profileDialog !== null}
        onOpenChange={(open) => !open && closeDialog()}
        tool={sheetTool}
        {...(sheetBase ? { base: sheetBase } : {})}
        mode={sheetMode}
        {...(profileDialog?.name && sheetMode === "add" ? { name: profileDialog.name } : {})}
        {...(session.me ? { self: session.me.user } : {})}
        owners={creatableOwners(session.me)}
        {...(profileDialog?.owner ? { defaultOwner: profileDialog.owner } : {})}
        audience={audience}
        takenNames={takenNames}
        {...(sheetBase && state.recordStates[sheetBase.id] ? { recordState: state.recordStates[sheetBase.id]! } : {})}
        onSave={async (record, { remove, owner, line }) => {
          const saved = await saveServerProfile(client, record, { mode: sheetMode, base: sheetMode === "add" ? undefined : sheetBase, remove, owner, line });
          await reloadProfiles();
          closeDialog();
          if (saved.removedSecrets.length > 0) {
            toast.add({ title: ts(($) => $.toast.secretsRemoved, { name: record.name, secrets: saved.removedSecrets.join(", ") }), description: ts(($) => $.toast.secretsRemovedDetail), type: "warning" });
          }
          dispatch({ type: "select", nodeId: profileNodeId(saved.record.id) });
          toast.add({ title: ts(($) => $.toast.saved, { name: record.name }), description: ts(($) => $.toast.savedDetail), type: "success" });
        }}
      />
      </LeaveGuardContext>
      {(() => {
        const record = hostKeyPrompt ? profiles.find((p) => p.id === hostKeyPrompt.profileId) : undefined;
        const t = record ? toolById(tools, record.tool) : undefined;
        return (
          <HostKeyDialog
            open={hostKeyPrompt !== null && record !== undefined}
            name={record?.name ?? ""}
            target={(record && t?.targetOf?.(record)) ?? record?.name ?? ""}
            details={hostKeyPrompt?.details ?? null}
            onCancel={() => setHostKeyPrompt(null)}
            onTrust={(key) => hostKeyPrompt && void trustHostKey(hostKeyPrompt.profileId, key)}
          />
        );
      })()}
      <DeleteProfileDialog open={deleting !== undefined} name={deleting?.name ?? ""} onCancel={closeDialog} onDelete={() => deleting && void doDelete(deleting.id)} />
      <DiscardChangesDialog open={leaving !== null || blocker.status === "blocked"} onKeep={keepEditing} onDiscard={discardChanges} />
      <CloseTabDialog open={closing !== undefined} title={closing ? ts(($) => $.strip.tabTitle, { title: titleOf(closing), profile: profileById(closing.profileId)?.name ?? "" }) : ""} onCancel={closeDialog} onClose={() => closing && closeTab(closing.id, true)} />
      <ExportDialog open={dialog.kind === "export"} onOpenChange={(open) => !open && closeDialog()} count={exportCount} onExport={doExport} />
      <MoveDialog
        open={dialog.kind === "moveProfiles"}
        onOpenChange={(open) => !open && closeDialog()}
        records={browserProfiles}
        existing={profiles}
        toolLabel={(id) => toolById(tools, id)?.label ?? id}
        target={(r) => toolById(tools, r.tool)?.targetOf?.(r) ?? r.name}
        canShare={session.me ? holdsAnywhere(session.me, "profiles.manage") : false}
        onBackup={doBackup}
        onMove={doMove}
      />
      <ImportDialog open={dialog.kind === "import"} onOpenChange={(open) => !open && closeDialog()} plan={(text) => planImport(text, profiles, schemaOf)} onImport={doImport} toolLabel={(id) => toolById(tools, id)?.label ?? id} />
      <SettingsDialog
        open={dialog.kind === "settings"}
        onOpenChange={(open) => !open && closeDialog()}
        settings={state.settings}
        onChange={(settings) => dispatch({ type: "settings", settings })}
        serverAddress={state.info?.publicOrigin ?? location.origin}
        storageKind={state.storageKind}
        profileCount={profiles.length}
        storageUsed={() => storage.estimate()}
        onExportAll={() => exportIds(null)}
        onImport={() => perform("importProfiles")}
        importRefusal={importRefusal}
        client={client}
        profiles={profiles}
        tools={tools}
        onAddProfile={(tool, owner) => dispatch({ type: "dialog", dialog: { kind: "profile", tool, ...(owner ? { owner } : {}) } })}
        onOpenProfile={(id, tool) => dispatch({ type: "dialog", dialog: { kind: "profile", tool, editId: id } })}
        onProfilesChanged={() => void reloadProfiles()}
        onLanguageNotSaved={() => toast.add({ title: i18n.t(($) => $.language.notSaved, { ns: "settings" }), description: i18n.t(($) => $.language.notSavedDescription, { ns: "settings" }), type: "warning" })}
        onForgetEverything={async () => {
          for (const [id, conn] of Object.entries(stateRef.current.conns)) if (conn.connId) disconnectProfile(id);
          await storage.forgetEverything();
          location.reload();
        }}
      />
      <WorkspaceSettingsHost
        client={client}
        profiles={profiles}
        tools={tools}
        onEditProfile={(id, tool) => dispatch({ type: "dialog", dialog: { kind: "profile", tool, editId: id } })}
        onMoveProfile={setMoving}
        onDeleteProfile={(id) => dispatch({ type: "dialog", dialog: { kind: "deleteProfile", id } })}
        onAddProfile={(tool, owner) => dispatch({ type: "dialog", dialog: { kind: "profile", tool, owner } })}
      />
      {(() => {
        const record = moving ? profiles.find((p) => p.id === moving) : undefined;
        return record ? (
          <OwnerMoveDialog
            open
            onOpenChange={(open) => !open && setMoving(null)}
            client={client}
            profile={record}
            onMoved={async () => void (await reloadProfiles())}
            onDuplicatePersonal={(p) => dispatch({ type: "dialog", dialog: { kind: "profile", tool: p.tool, copyOf: p.id, owner: "personal" } })}
          />
        ) : null;
      })()}
      <AboutDialog open={dialog.kind === "about"} onOpenChange={(open) => !open && closeDialog()} info={state.info} diagnostics={state.diagnostics} />
      <ShortcutsDialog open={dialog.kind === "shortcuts"} onOpenChange={(open) => !open && closeDialog()} />
      {session.me && holdsAnywhere(session.me, "admin.users.read") ? <AdminDialog open={adminOpen} onOpenChange={setAdminOpen} client={client} selfId={session.me.user} /> : null}
      {session.me && holdsAnywhere(session.me, "audit.read") ? <AuditDialog open={auditOpen} onOpenChange={setAuditOpen} client={client} /> : null}
      {session.me ? <MyAccessDialog open={myAccessOpen} onOpenChange={setMyAccessOpen} me={session.me} /> : null}
      {session.me ? <SessionsDialog open={sessionsOpen} onOpenChange={setSessionsOpen} client={client} currentId={session.me.session} /> : null}
      <SessionEndedDialog open={state.server === "signedOut"} me={session.me} replacedBy={session.replacedBy} waiting={signInAgain.waiting} onSignInAgain={signInAgain.open} />
      {state.server === "lost" || state.server === "versionMismatch" ? <ServerOverlay status={state.server} onRetry={() => supervisor.current?.retryNow()} /> : null}
      <span className="sr-only" aria-live="polite" data-focus-pane={focusPane} />
    </SidebarProvider>
    </NoticeContext>
    </AccessProvider>
  );
}

/** "Lost the connection to mightyconsole-server, retrying…" over the whole shell (spec §3.5). */
function ServerOverlay({ status, onRetry }: { status: "lost" | "versionMismatch"; onRetry: () => void }) {
  const { t } = useTranslation("shell");
  return (
    <div className="fixed inset-0 z-[var(--by-z-modal)] flex items-center justify-center bg-overlay" data-testid="server-overlay">
      <div role="alertdialog" aria-modal="true" aria-labelledby="server-lost-title" className={cn(layerSurface, "flex max-w-panel-sm flex-col items-center gap-stack-md p-inset-lg text-center shadow-flyout")}>
        {status === "lost" ? <Spinner size="lg" label={t(($) => $.overlay.retrying)} /> : null}
        <h2 id="server-lost-title" className="text-subtitle-2">
          {status === "lost" ? t(($) => $.overlay.lost) : t(($) => $.overlay.updated)}
        </h2>
        <p className="text-body-1 text-fg-muted">{status === "lost" ? t(($) => $.overlay.lostDetail) : t(($) => $.overlay.updatedDetail)}</p>
        {status === "lost" ? (
          <Button appearance="primary" onClick={onRetry} autoFocus>
            {t(($) => $.overlay.retryNow)}
          </Button>
        ) : (
          <Button appearance="primary" onClick={() => location.reload()} autoFocus>
            {t(($) => $.overlay.reload)}
          </Button>
        )}
      </div>
    </div>
  );
}

interface TabBodyProps {
  tab: TabRecord;
  tools: readonly ToolModule[];
  profile: ProfileRecord | undefined;
  conn: ConnState;
  active: boolean;
  connect: () => void;
  cancelConnect: () => void;
  editProfile: () => void;
  /** Opens the host key dialog again for a `HostKey` failure. */
  trust: () => void;
  tabProps: Pick<TabProps, "client" | "useTabActions" | "onLive" | "note" | "openTab" | "navigate" | "go" | "updateProfile">;
  /** The navigation row (DOC-21 §3.7); none when the tab's profile or tool is gone. */
  nav: NavRowProps | null;
  /** Where the tab's sheets report unsaved changes. */
  guard: LeaveGuardSetter;
  /** Where the tab's screen says it holds a draft or a running terminal (useKeepTab, DOC-21 §3.2.1). */
  holds: (key: object, on: boolean) => void;
  /** The tab's links to places (DOC-21 §3.2.1): their URLs, where they open, Copy link. */
  links: PlaceLinks;
  /** How many times the tab was reloaded: its screen is keyed by it (Open question 68 (o)). */
  reload: number;
}

/** A tab's states around the tool's screen: profile gone, Disconnected, Loading, Error (spec §3.5). */
/** What the dot of a live tab in the background says. */

function TabBody({ tab, tools, profile, conn, active, connect, cancelConnect, editProfile, trust, tabProps, nav, guard, holds, links, reload }: TabBodyProps) {
  const hops = useHopTree();
  const { t: ts } = useTranslation("shell");
  const { t: tw } = useTranslation("workspaces");
  const t = toolById(tools, tab.tool);
  const kind = t?.tabKinds[tab.kind];
  let overlay: ReactNode = null;
  const goneFrom = !profile ? rememberedWorkspace(tab.profileId) : undefined;
  if (!profile && goneFrom !== undefined) {
    // The profile went with the person's access to its workspace (DOC-27 mockup end-after).
    overlay = (
      <EmptyState className="m-auto" data-testid="gone-from-workspace">
        <EmptyStateTitle render={<p />}>{tw(($) => $.gone.title, { name: goneFrom.name })}</EmptyStateTitle>
        <EmptyStateDescription>{tw(($) => $.gone.detail, { workspace: goneFrom.workspace })}</EmptyStateDescription>
      </EmptyState>
    );
  } else if (!profile || !t || !kind) {
    overlay = (
      <EmptyState className="m-auto">
        <EmptyStateTitle render={<p />}>{!profile ? ts(($) => $.tab.profileDeleted) : ts(($) => $.tab.toolMissing)}</EmptyStateTitle>
        <EmptyStateDescription>{ts(($) => $.tab.closeIt)}</EmptyStateDescription>
      </EmptyState>
    );
  } else if (profile.line && !profile.line.from) {
    overlay = <UnreachedState name={profile.name} onChoose={editProfile} />;
  } else if (conn.status === "connecting" || conn.status === "reconnecting") {
    overlay = <ConnectingState name={profile.name} since={conn.since ?? Date.now()} onCancel={cancelConnect} />;
  } else if (conn.status === "failed" && conn.error) {
    const thing = { kind: "connection" as const, id: profile.id };
    const tree = treeOf([...hops.values(), { thing, name: profile.name, owner: "", line: profile.line }]);
    const path = profile.line?.from && profile.line.from.kind !== "server" ? storedSteps(tree, thingKey(thing)) : undefined;
    const failed = <ErrorState error={conn.error} onRetry={connect} onEditProfile={editProfile} onRefresh={connect} onTrust={trust} path={path} />;
    overlay = conn.error.denied ? <DeniedTab error={conn.error} tool={t.label} profile={profile.name} onRefresh={connect} fallback={failed} /> : failed;
  } else if (conn.status === "disconnected") {
    overlay = <DisconnectedState name={profile.name} onConnect={connect} />;
  }
  if (!profile || !t || !kind) return overlay;
  const Component = kind.Component;
  // The tool's screen stays mounted (its stream state survives a reconnect); while the profile is
  // not connected it is dimmed and inert, and the state is shown above it.
  return (
    // The navigation row's segments are links to places too: the tab's links and place menu cover it.
    <PlaceLinkContext value={links}>
      <PlaceMenu className="flex min-h-0 flex-1 flex-col">
        {nav ? <NavRow {...nav} /> : null}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div className={cn("flex min-h-0 flex-1 flex-col", overlay ? "pointer-events-none opacity-40" : "")} inert={overlay ? true : undefined} aria-hidden={overlay ? true : undefined}>
            <LeaveGuardContext value={guard}>
              <KeepTabContext value={holds}>
                {/* A step to another tool or profile, or a Reload, is another screen (DOC-21 §3.2.1): it starts afresh. */}
                <Component key={`${tab.tool}\n${tab.profileId}\n${reload}`} tab={tab} profile={profile} connId={conn.status === "connected" ? conn.connId : null} active={active} {...tabProps} />
              </KeepTabContext>
            </LeaveGuardContext>
          </div>
          {overlay ? <div className="absolute inset-0 flex flex-col overflow-auto">{overlay}</div> : null}
        </div>
      </PlaceMenu>
    </PlaceLinkContext>
  );
}

/** Reached from nothing (mockup state-unreached): never read as this server. */
function UnreachedState({ name, onChoose }: { name: string; onChoose: () => void }) {
  const { t } = useTranslation("network");
  return (
    <Alert intent="warning" className="m-inset-md">
      <AlertTitle>{t(($) => $.unreached.title, { name })}</AlertTitle>
      <AlertDescription>
        {t(($) => $.unreached.line)}
        <Button size="small" appearance="primary" className="ms-inline-sm" onClick={onChoose}>
          {t(($) => $.unreached.choose)}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

function ConnectingState({ name, since, onCancel }: { name: string; since: number; onCancel: () => void }) {
  const { t } = useTranslation("shell");
  const [slow, setSlow] = useState(Date.now() - since >= SLOW_CONNECT_MS);
  useEffect(() => {
    if (slow) return;
    const timer = setTimeout(() => setSlow(true), Math.max(0, SLOW_CONNECT_MS - (Date.now() - since)));
    return () => clearTimeout(timer);
  }, [since, slow]);
  return (
    <EmptyState className="m-auto" aria-busy="true">
      <Spinner size="lg" label={t(($) => $.connecting.label, { name })} />
      <EmptyStateTitle render={<p />}>{t(($) => $.connecting.title, { name })}</EmptyStateTitle>
      {slow ? (
        <>
          <EmptyStateDescription>{t(($) => $.connecting.slow, { name })}</EmptyStateDescription>
          <EmptyStateActions>
            <Button appearance="secondary" onClick={onCancel}>{t(($) => $.action.cancel, { ns: "common" })}</Button>
          </EmptyStateActions>
        </>
      ) : null}
    </EmptyState>
  );
}

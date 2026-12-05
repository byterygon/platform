  const check = (label, on, dis) => `<span class="check${dis ? " dis" : ""}" role="checkbox" aria-checked="${on}"><span class="box${on ? " on" : ""}">${on ? ic("checkmark") : ""}</span>${label}</span>`;
  const swt = (label, on, dis) => `<span class="swt${on ? " on" : ""}${dis ? " dis" : ""}" role="switch" aria-checked="${on}"><span class="k"></span>${label}</span>`;
  // A button that a role does not allow: off, with the reason on hover (DOC-25 §4).
  const offBtn = (label, why, cls = "") => `<button class="b dis ${cls}" disabled title="${at(why)}">${label}</button>`;
  const need = (perm, role) => t("Needs {p} on {c} / lab. Your role there, {r}, does not include it.", { p: perm, c: CTX, r: role });

  // ---------- Shell (as the running app draws it; the NATS monitor mockup's, with Kubernetes selected) ----------
  function titleArea(tabs, acct) {
    return `<header class="m-title" aria-label="Title area">
      <button class="b ib" aria-label="${t("Expand the tool list")}">${ic("panel-left-contract")}</button>
      <span class="m-app">${ic("server", "", true)}Mightyconsole</span>
      <div class="m-tabs" role="tablist">${tabs.map((x) => `<div class="m-tab${x.sel ? " sel" : ""}" role="tab">${x.tool ? mk(x.tool, "sm") : ic(x.icon, "sm")}<span>${x.title}</span>${x.live ? '<span class="dot"></span>' : ""}${ic("dismiss", "x")}</div>`).join("")}</div>
      <span class="flex"></span>
      <button class="b m-search">${ic("search")}<span class="t">${t("Search commands")}</span>${kbd("Ctrl+K")}</button>
      <button class="b ib" aria-label="${t("Settings")}">${ic("settings")}</button>
      <button class="b ib" aria-label="${t("Help")}">${ic("question-circle")}</button>
      <button class="acct" aria-label="Account: ${P[acct].n}">${P[acct].i}</button>
    </header>`;
  }
  function statusBar(user, state = "Connected", ctx = CTX) {
    return `<footer class="m-status">
      <span class="it fg">${mk("k8s", "sm")}Kubernetes · ${PROFILE} / ${ctx}</span><span class="it"><span class="dot${state === "Connected" ? "" : " off"}"></span>${t(state)}</span>
      ${state === "Connected" ? `<span class="it">${ctx === CTX ? "v1.31.4+k3s1 · lab-admin" : "v1.31.2 · ci-deployer"}</span>` : ""}
      <span class="flex"></span>
      <span class="it">${ic("person")}${P[user].n} · ${t(ROLE[user])}</span>
      <span class="it">${ic("server")}https://console.example.org</span>
      <span class="it">${ic("options")}<span data-density-label></span></span>
      <span class="it">${ic("window")}<span data-theme-label></span></span>
      <span class="it">Mightyconsole 0.1.0</span>
    </footer>`;
  }
  const rail = () => `<nav class="m-rail" aria-label="Tools">${CATS.map((c) => TOOLS.filter((x) => x.cat === c).map((x) => `<div class="m-nav-item${x.id === "k8s" ? " sel" : ""}" title="${x.label}"><span class="markbox">${mk(x.id)}</span></div>`).join("")).join('<div class="m-nav-sep"></div>')}</nav>`;

  // The Kubernetes pane (§8.2): a profile is one kubeconfig, each context a child that connects by itself.
  const prow = (d, label, o = {}) => `<div class="m-row${o.sel ? " sel" : ""}${o.err ? " err" : ""}" role="treeitem" style="padding-inline-start: calc(var(--by-space-inline-sm) + ${d} * var(--by-space-4))">${o.chev ? ic(o.chev === "open" ? "chevron-down" : "chevron-right", "chev") : '<span class="sp"></span>'}${o.mark ? `<span class="markbox">${mk("k8s", "sm")}${o.mark === "on" ? '<span class="pd"></span>' : o.mark === "off" ? '<span class="pd off"></span>' : ""}</span>` : o.ctx ? `<span class="cdot ${o.ctx}"></span>` : o.icon ? ic(o.icon, "ri") : ""}<span>${label}</span>${o.star ? ic("star", "star", true) : ""}${o.meta ? `<span class="meta">${o.meta}</span>` : ""}</div>`;
  const nsRow = (d, ns) => `<div class="m-row" role="treeitem" style="padding-inline-start: calc(var(--by-space-inline-sm) + ${d} * var(--by-space-4))"><span class="sp"></span><span class="nssel" role="combobox" aria-label="${t("Namespace")}">${ic("stack", "sm")}<span class="t">${ns === "*" ? t("All namespaces") : ns}</span>${ic("chevron-down", "sm")}</span></div>`;
  function pane({ sel = "pods", ns = "lab", crd = false, state = "on", ctx = CTX } = {}) {
    const on = state === "on";
    const far = ["svc", "ing", "nodes", "map", "top"].includes(sel); // Workloads and Config fold so the opened group fits
    const g = (label, open, kids) => prow(2, t(label), { chev: open ? "open" : "closed", icon: "folder" }) + (open ? kids.join("") : "");
    const r = (label, id, icon) => prow(3, label, { icon, sel: sel === id });
    const tree = [
      prow(0, PROFILE, { chev: "open", mark: on ? "on" : "off" }),
      ...(ctx === CTX ? [] : [prow(1, CTX, { chev: "closed", ctx: "" })]),
      prow(1, ctx, { chev: on ? "open" : "closed", ctx: on ? "on" : state === "err" ? "bad" : "", sel: state === "err" }),
      ...(on ? [nsRow(2, ns), prow(2, t("Map of {n}", { n: ns === "*" ? t("all namespaces") : ns }), { icon: "flow", sel: sel === "map" }), prow(2, t("Top"), { icon: "flash", sel: sel === "top" }),
        g("Workloads", !crd && !far, [r("Pods", "pods", "cube"), r("Deployments", "deploy", "box-multiple"), r("StatefulSets", "sts", "database"), r("DaemonSets", "ds", "server"), r("ReplicaSets", "rs", "stack"), r("Jobs", "jobs", "play"), r("CronJobs", "cron", "calendar-clock")]),
        g("Network", sel === "svc" || sel === "ing", [r("Services", "svc", "link"), r("Ingresses", "ing", "globe"), r("EndpointSlices", "eps", "plug-connected"), r("NetworkPolicies", "np", "shield")]),
        g("Config", !crd && !far, [r("ConfigMaps", "cm", "document"), r("Secrets", "secrets", "key")]),
        g("Storage", false, []),
        g("Cluster", sel === "nodes", [r("Namespaces", "nsl", "stack"), r("Nodes", "nodes", "server"), r("Events", "ev", "history")]),
        g("Custom resources", crd, [
          prow(3, "Widgets", { icon: "braces", sel: sel === "widgets", star: true, meta: "lab.example.com" }),
          prow(3, "helm.cattle.io", { chev: "closed", icon: "folder" }),
          prow(3, "k3s.cattle.io", { chev: "closed", icon: "folder" }),
          prow(3, "lab.example.com", { chev: "open", icon: "folder" }),
          prow(4, "Widgets", { icon: "braces" }),
        ])] : []),
      ...(ctx === CTX ? [prow(1, "staging-east", { chev: "closed", ctx: "" })] : []),
      prow(1, "prod-eks", { chev: "closed", ctx: "bad", err: true, sel: state === "exec", meta: `<span title="${at(t("Exec plugins are off for this profile"))}">${ic("lock-closed", "sm")}</span>` }),
      prow(0, "dev-kind", { chev: "closed", mark: "off" }),
    ].join("");
    return `<aside class="m-pane layer anchor" aria-label="${t("Kubernetes connections")}">
      <div class="m-pane-head"><div class="tt"><div class="t">Kubernetes</div><div class="s">${t("{n} connections · {c} connected", { n: 2, c: on ? 1 : 0 })}</div></div>
        <button class="b ib" aria-label="${t("Import")}">${ic("arrow-import")}</button><button class="b ib" aria-label="${t("Add connection")}">${ic("add")}</button></div>
      <div class="m-pane-search"><div class="in">${ic("filter")}<span class="t">${t("Filter")}</span></div></div>
      <div class="m-tree" role="tree">${tree}</div>
    </aside>`;
  }
  const content = (inner) => `<main class="m-content layer">${inner}</main>`;
  // One frame: the title area with its tabs, rail, pane, the page, the status bar, and overlays.
  const TABS = () => ({
    pods: { tool: "k8s", title: "Pods · lab", live: true },
    deploys: { tool: "k8s", title: t("Deployments · all") },
    widgets: { tool: "k8s", title: "Widgets · lab", live: true },
    web: { tool: "k8s", title: "web" },
    sidecar: { tool: "k8s", title: "sidecar-demo-7b9c6d5f4-pq8rt" },
    crashy: { tool: "k8s", title: "crashy-5c7d9f8b6-lmn4x" },
    secret: { tool: "k8s", title: "db-credentials" },
    apply: { tool: "k8s", title: t("Apply · k3s-lab") },
    prod: { tool: "k8s", title: "prod-eks" },
    svc: { tool: "k8s", title: "web · Service" },
    ing: { tool: "k8s", title: "web · Ingress" },
    node: { tool: "k8s", title: "k3s-server" },
    map: { tool: "k8s", title: t("Map · lab"), live: true },
    mapshop: { tool: "k8s", title: t("Map · shop"), live: true },
    top: { tool: "k8s", title: t("Top · k3s-lab"), live: true },
  });
  const frame = ({ user = "alice", tab = "pods", page, overlay = "", state = "Connected", paneOpts = {}, tabs = ["pods", "web", "crashy"], ctx = CTX }) => {
    const list = [...new Set([...tabs, tab])].map((k) => ({ ...TABS()[k], sel: k === tab }));
    return `<div class="mc" data-frame lang="${LANG}">${titleArea(list, user)}<div class="m-body">${rail()}${pane(paneOpts)}${content(page)}</div>${statusBar(user, state, ctx)}${overlay}</div>`;
  };

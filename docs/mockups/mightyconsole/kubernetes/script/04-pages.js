  // ---------- Pages ----------
  const phase = (s, tone) => `<span class="ph-${tone}">${s}</span>`;
  const lnk = (s) => `<span class="lnk">${s}</span>`;
  const head = (title, kind, sub, actions = "") => `<div class="pg-head"><div class="pg-titles"><h2 class="pg-title">${title}${kind ? ` ${bdg("neu", kind)}` : ""}</h2><p class="pg-sub">${sub}</p></div><div class="pg-actions">${actions}</div></div>`;
  const liveTag = (on = true) => `<span class="live"><span class="dot${on ? "" : " off"}"></span>${t(on ? "Live" : "Paused")}</span>`;
  // YAML drawn with the editor's token roles: keys, strings, numbers, comments.
  function yl(src) {
    return src.split("\n").map((l) => {
      const m = l.match(/^(\s*(?:- )?)([\w./-]+):( ?)(.*)$/);
      if (!m) return l.replace(/^(\s*)(- )(.*)$/, (_, a, b, c) => `${a}${b}<span class="s">${at(c)}</span>`).replace(/^(\s*#.*)$/, '<span class="c">$1</span>');
      const v = m[4];
      const val = v === "" ? "" : /^-?\d+(\.\d+)?$/.test(v) || v === "true" || v === "false" ? `<span class="n">${v}</span>` : v.startsWith("#") ? `<span class="c">${at(v)}</span>` : v === "---" ? `<span class="kw">${v}</span>` : `<span class="s">${at(v)}</span>`;
      return `${m[1]}<span class="k">${m[2]}</span>:${m[3]}${val}`;
    });
  }
  // nums: the gutter's line numbers when folded regions hide lines (Monaco keeps the original numbers).
  const monaco = (lines, { cur = -1, cls = {}, tag = "", extra = "", nums } = {}) =>
    `<div class="mon"><div class="mon-g">${(nums ?? lines.map((_, i) => i + 1)).map((n) => `<span>${n}</span>`).join("")}</div><div class="mon-c">${lines.map((l, i) => `<div class="mon-l${i === cur ? " cur" : ""}${cls[i] ? " " + cls[i] : ""}">${l || " "}</div>`).join("")}</div>${tag ? `<span class="mon-tag">${tag}</span>` : ""}${extra}</div>`;

  // ---------- Resource list (§8.3): the server's printer columns through the Table API, live through the watch ----------
  const LISTS = {
    pods: { title: "Pods", gvr: "v1 · pods", cols: () => [t("Name"), t("Ready"), t("Status"), t("Restarts"), t("Age")], wide: () => ["IP", t("Node")], rows: () => PODS.map((p) => ({ name: p[0], cells: [p[1], phase(p[2], p[7]), p[3], p[4]], wide: [p[5], p[6]] })), n: "pods" },
    deploys: { title: "Deployments", gvr: "apps/v1 · deployments", cols: () => [t("Name"), t("Ready"), t("Up-to-date"), t("Available"), t("Age")], rows: () => DEPLOYS.map((d) => ({ ns: d[0], name: d[1], cells: [d[2] === "0/1" ? phase(d[2], "bad") : d[2], d[3], d[4], d[5]] })), n: "deployments" },
    widgets: { title: "Widgets", gvr: "lab.example.com/v1 · widgets", cols: () => [t("Name"), "Size", "Colour", "Ready", t("Age")], rows: () => WIDGETS.map((w) => ({ name: w[0], cells: [w[1], w[2], w[3] === "True" ? phase("True", "ok") : phase("False", "warn"), w[4]] })), n: "widgets" },
  };
  function listPage(kind, o = {}) {
    const L = LISTS[kind];
    const all = o.ns === "*";
    const rows = L.rows();
    const sel = new Set(o.sel ?? []);
    const wide = o.wide && L.wide;
    const th = `<tr><th style="width: 40px">${check("", sel.size > 0 && sel.size === rows.length)}</th>${all ? `<th>${t("Namespace")}</th>` : ""}${L.cols().map((c, i) => `<th class="${i === 0 ? "sorted" : ""}">${c}</th>`).join("")}${wide ? L.wide().map((c) => `<th>${c}</th>`).join("") : ""}<th></th></tr>`;
    const tr = rows.map((r) => {
      const cls = [sel.has(r.name) ? "sel" : "", o.flash === r.name ? "flash" : "", o.hover === r.name ? "hov" : ""].join(" ").trim();
      const more = `<span class="ra${o.hover === r.name ? " show" : ""}"><button class="b ib" aria-label="${t("More")}">${ic("more-horizontal")}</button></span>`;
      return `<tr class="${cls}"><td>${check("", sel.has(r.name))}</td>${all ? `<td class="muted">${r.ns}</td>` : ""}<td>${lnk(`<span class="mono">${r.name}</span>`)}</td>${r.cells.map((c) => `<td>${c}</td>`).join("")}${wide ? r.wide.map((c) => `<td class="mono">${c}</td>`).join("") : ""}<td class="r" style="position: relative">${more}${o.menu === r.name ? rowMenu() : ""}</td></tr>`;
    }).join("");
    const resync = o.resync ? `<div style="padding: var(--by-space-stack-sm) var(--by-space-inset-lg) 0">${al("info", "arrow-clockwise", t("Resynced at 10:46:02"), t("The watch fell too far behind (410 Gone): Mightyconsole listed again and replaced every row. Nothing was missed."), `<button class="b subtle sm">${t("Dismiss")}</button>`)}</div>` : "";
    const actions = `<button class="b subtle">${ic("arrow-clockwise")}${t("Refresh")}</button><button class="b ib" aria-label="${t("More")}">${ic("more-horizontal")}</button>`;
    const nsWord = all ? t("all namespaces") : `${t("namespace")} <b>${o.ns ?? "lab"}</b>`;
    const bar = `<div class="pg-bar"><div class="in" style="width: 240px">${ic("search")}<span class="t">${t("Search by name")}</span></div>
      <div class="in${o.label ? " val" : ""}" style="width: 220px">${ic("tag")}<span class="t${o.label ? " mono" : ""}">${o.label ?? t("Label selector, e.g. app=web")}</span></div>
      <div class="in" style="width: 220px">${ic("filter")}<span class="t">${t("Field selector, e.g. status.phase=Running")}</span></div>
      ${L.wide ? check(t("Wide"), !!o.wide) : ""}<span class="flex"></span>
      ${sel.size ? `<span class="muted">${t("{n} selected", { n: sel.size })}</span>` : ""}
      ${o.user === "bob" && sel.size ? offBtn(`${ic("delete")}${t("Delete…")}`, need("k8s.destroy", t("operator"))) : `<button class="b${sel.size ? "" : " dis"}">${ic("delete")}${t("Delete…")}</button>`}</div>`;
    const shown = o.label ? rows.filter((r) => r.name.startsWith("web")).length : rows.length;
    return `<div class="pg">${head(t(L.title) + " " + liveTag(), "", `<span class="mono">${L.gvr}</span> · ${nsWord} · ${CTX}`, actions)}${bar}${resync}
      <div class="pg-region"><div class="tbl-wrap"><table class="mg" aria-label="${t(L.title)}"><thead>${th}</thead><tbody>${tr}</tbody></table></div>
      <div class="pg-foot"><span>${t("{n} " + L.n, { n: o.label ? shown : rows.length })}${o.label ? ` · ${t("filtered by label")}` : ""}</span><span class="vsep"></span><span>${t("Columns from the server, as kubectl get shows them")}</span><span class="flex"></span><span class="mono muted">resourceVersion 48213</span></div></div></div>`;
  }
  const rowMenu = () => `<div class="menu" role="menu" aria-label="${t("Deployment actions")}" style="right: var(--by-space-inset-md); top: 30px; text-align: start">
      <div class="mi" role="menuitem">${ic("open", "sm")}<span>${t("Open")}</span></div>
      <div class="mi" role="menuitem">${ic("code", "sm")}<span>${t("Open YAML")}</span></div>
      <div class="ms"></div>
      <div class="mi hi" role="menuitem">${ic("number-symbol", "sm")}<span>${t("Scale…")}</span></div>
      <div class="mi" role="menuitem">${ic("arrow-clockwise", "sm")}<span>${t("Restart…")}</span></div>
      <div class="ms"></div>
      <div class="mi" role="menuitem">${ic("copy", "sm")}<span>${t("Copy name")}</span></div>
      <div class="ms"></div>
      <div class="mi danger" role="menuitem">${ic("delete", "sm")}<span>${t("Delete…")}</span></div></div>`;

  // ---------- Object tab (§8.3): Overview, YAML, Events; Logs and Terminal for pods ----------
  const VIEWS = { pod: ["Overview", "YAML", "Events", "Logs", "Terminal"], deploy: ["Overview", "YAML", "Events"], secret: ["Data", "YAML", "Events"], svc: ["Overview", "YAML", "Events"], ing: ["Overview", "YAML", "Events"], node: ["Overview", "YAML", "Events"] };
  const stabs = (kind, view, evN) => `<div class="stabs" role="tablist">${VIEWS[kind].map((v) => `<span class="stab${v === view ? " sel" : ""}" role="tab">${t(v)}${v === "Events" && evN ? ` <span class="n">${evN}</span>` : ""}</span>`).join("")}</div>`;
  function objHead(obj, user = "alice") {
    if (obj === "web") {
      const w = user === "dan" ? t("viewer") : "";
      const scale = w ? offBtn(`${ic("number-symbol")}${t("Scale…")}`, need("k8s.write", w)) : `<button class="b">${ic("number-symbol")}${t("Scale…")}</button>`;
      const restart = w ? offBtn(`${ic("arrow-clockwise")}${t("Restart…")}`, need("k8s.write", w)) : `<button class="b">${ic("arrow-clockwise")}${t("Restart…")}</button>`;
      const del = user === "alice" ? `<button class="b">${ic("delete")}${t("Delete…")}</button>` : offBtn(`${ic("delete")}${t("Delete…")}`, need("k8s.destroy", t(ROLE[user])));
      return head("web", "Deployment", `<span class="mono">apps/v1</span> · ${t("namespace")} <b>lab</b> · ${CTX} · ${t("created {a} ago", { a: "3h12m" })}`, `<span style="position: relative; display: inline-flex">${scale}${w ? `<div class="tipbox" style="right: 0; top: calc(100% + 4px); width: 300px; z-index: 6"><b>${t("Scale…")}</b><span>${need("k8s.write", w)}</span></div>` : ""}</span>${restart}${del}<button class="b ib" aria-label="${t("More")}">${ic("more-horizontal")}</button>`);
    }
    const more = `<button class="b ib" aria-label="${t("More")}">${ic("more-horizontal")}</button>`;
    const onMap = `<button class="b subtle">${ic("flow")}${t("Show on the map")}</button>`;
    if (obj === "svc") return head("web", "Service", `<span class="mono">v1</span> · ${t("namespace")} <b>lab</b> · ClusterIP · ${CTX}`, `${onMap}<button class="b">${ic("delete")}${t("Delete…")}</button>${more}`);
    if (obj === "ing") return head("web", "Ingress", `<span class="mono">networking.k8s.io/v1</span> · ${t("namespace")} <b>lab</b> · ${t("class {c}", { c: "traefik" })} · ${CTX}`, `${onMap}<button class="b">${ic("delete")}${t("Delete…")}</button>${more}`);
    if (obj === "node") return head("k3s-server", "Node", `<span class="mono">v1</span> · ${t("cluster-scoped")} · ${phase("Ready", "ok")} · ${CTX}`, `<button class="b">${ic("delete")}${t("Delete…")}</button>${more}`);
    if (obj === "secret") return head("db-credentials", "Secret", `<span class="mono">v1</span> · ${t("namespace")} <b>lab</b> · Opaque · ${t("{n} keys", { n: 3 })} · ${CTX}`, `<button class="b">${ic("delete")}${t("Delete…")}</button><button class="b ib" aria-label="${t("More")}">${ic("more-horizontal")}</button>`);
    const name = obj === "crashy" ? "crashy-5c7d9f8b6-lmn4x" : "sidecar-demo-7b9c6d5f4-pq8rt";
    const st = obj === "crashy" ? phase("CrashLoopBackOff", "bad") : phase("Running", "ok");
    return head(`<span class="mono">${name}</span>`, "Pod", `<span class="mono">v1</span> · ${t("namespace")} <b>lab</b> · ${st} · ${CTX}`, `<button class="b">${ic("delete")}${t("Delete…")}</button><button class="b ib" aria-label="${t("More")}">${ic("more-horizontal")}</button>`);
  }
  const tags = (list) => `<span class="tagset">${list.map((x) => `<span class="tag lock mono">${x}</span>`).join("")}</span>`;
  const condTable = (rows) => `<table class="tbl tight" aria-label="${t("Conditions")}"><thead><tr><th>${t("Type")}</th><th>${t("Status")}</th><th>${t("Reason")}</th><th>${t("Last change")}</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${r[0]}</td><td>${phase(r[1], r[4] ?? (r[1] === "True" ? "ok" : "warn"))}</td><td class="muted">${r[2]}</td><td class="muted">${t("{a} ago", { a: r[3] })}</td></tr>`).join("")}</tbody></table>`;
  function overviewDeploy(o = {}) {
    const desired = o.scaled ? 5 : 3, ready = o.scaled ? 3 : 3;
    const pods = o.scaled ? [...PODS.filter((p) => p[0].startsWith("web")), ["web-6d8f9c7b5-v2c8n", "0/1", "ContainerCreating", "0", "4s", "", "", "warn"], ["web-6d8f9c7b5-zk5rb", "0/1", "ContainerCreating", "0", "4s", "", "", "warn"]] : PODS.filter((p) => p[0].startsWith("web"));
    return `<div class="ov">
      <div><h4>${t("Replicas")}</h4><div class="reps"><div><span class="v">${desired}</span><span class="l">${t("desired")}</span></div><div><span class="v">${ready}</span><span class="l">${t("ready")}</span></div><div><span class="v">${o.scaled ? 5 : 3}</span><span class="l">${t("updated")}</span></div><div><span class="v">3</span><span class="l">${t("available")}</span></div></div>
        <dl class="kv" style="margin-top: var(--by-space-stack-md)"><dt>${t("Strategy")}</dt><dd>RollingUpdate · max surge 25% · max unavailable 25%</dd><dt>${t("Selector")}</dt><dd>${tags(["app=web"])}</dd></dl></div>
      <div><h4>${t("Metadata")}</h4><dl class="kv"><dt>UID</dt><dd class="mono">7c1e4b2a-0d9f-4e8a-b6c3-5f2d1a9e8b70</dd><dt>${t("Created")}</dt><dd>${t("{a} ago", { a: "3h12m" })} · 07:31:08</dd><dt>${t("Labels")}</dt><dd>${tags(["app=web", "tier=frontend"])}</dd><dt>${t("Annotations")}</dt><dd>${tags(["deployment.kubernetes.io/revision=2"])}</dd><dt>${t("Owner")}</dt><dd class="muted">${t("none")}</dd></dl></div>
      <div><h4>${t("Conditions")}</h4>${condTable([["Available", "True", "MinimumReplicasAvailable", "3h11m"], ["Progressing", "True", "NewReplicaSetAvailable", "3h11m"]])}</div>
      <div><h4>${t("Pods")} <span class="n">${pods.length}</span></h4><table class="tbl tight" aria-label="${t("Pods")}"><thead><tr><th>${t("Name")}</th><th>${t("Ready")}</th><th>${t("Status")}</th><th>${t("Restarts")}</th><th>${t("Age")}</th></tr></thead><tbody>${pods.map((p) => `<tr><td>${lnk(`<span class="mono">${p[0]}</span>`)}</td><td>${p[1]}</td><td>${phase(p[2], p[7])}</td><td>${p[3]}</td><td>${p[4]}</td></tr>`).join("")}</tbody></table></div>
    </div>`;
  }
  function overviewPod() {
    const c = [["app", "nginx:1.27", phase("Running", "ok"), "true", "0", "80/TCP"], ["proxy", "envoyproxy/envoy:v1.31", phase("Running", "ok"), "true", "0", "9901/TCP"]];
    return `<div class="ov">
      <div class="full"><h4>${t("Containers")} <span class="n">2</span></h4><table class="tbl tight" aria-label="${t("Containers")}"><thead><tr><th>${t("Name")}</th><th>${t("Image")}</th><th>${t("State")}</th><th>${t("Ready")}</th><th>${t("Restarts")}</th><th>${t("Ports")}</th><th></th></tr></thead><tbody>${c.map((r) => `<tr><td><b>${r[0]}</b></td><td class="mono">${r[1]}</td><td>${r[2]} <span class="muted">${t("since {a}", { a: "07:32:40" })}</span></td><td>${r[3]}</td><td>${r[4]}</td><td class="mono">${r[5]}</td><td class="r"><span class="rowacts"><button class="b subtle sm">${ic("list", "sm")}${t("Logs")}</button><button class="b subtle sm">${ic("window-console", "sm")}${t("Terminal")}</button></span></td></tr>`).join("")}</tbody></table></div>
      <div><h4>${t("Pod")}</h4><dl class="kv"><dt>${t("Node")}</dt><dd>${lnk("k3s-server")}</dd><dt>${t("Pod IP")}</dt><dd class="mono">10.42.0.19</dd><dt>${t("Host IP")}</dt><dd class="mono">172.20.0.2</dd><dt>QoS</dt><dd>Burstable</dd><dt>${t("Service account")}</dt><dd>default</dd></dl></div>
      <div><h4>${t("Metadata")}</h4><dl class="kv"><dt>UID</dt><dd class="mono">e3b8d0f1-5a62-4c97-9f04-2b7e6a1c8d35</dd><dt>${t("Created")}</dt><dd>${t("{a} ago", { a: "3h11m" })} · 07:32:31</dd><dt>${t("Labels")}</dt><dd>${tags(["app=sidecar-demo", "pod-template-hash=7b9c6d5f4"])}</dd><dt>${t("Owner")}</dt><dd>ReplicaSet ${lnk('<span class="mono">sidecar-demo-7b9c6d5f4</span>')}</dd></dl></div>
      <div class="full"><h4>${t("Conditions")}</h4>${condTable([["PodReadyToStartContainers", "True", "", "3h11m"], ["Initialized", "True", "", "3h11m"], ["Ready", "True", "", "3h11m"], ["ContainersReady", "True", "", "3h11m"], ["PodScheduled", "True", "", "3h11m"]])}</div>
    </div>`;
  }
  // §8.3 kind blocks: services (type, cluster IP, ports, selector, endpoints), ingresses (rules), nodes (capacity and allocatable, conditions, taints).
  const tbl = (label, cols, rows) => `<table class="tbl tight" aria-label="${label}"><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const meta = (uid, age, labels, extra = "") => `<div><h4>${t("Metadata")}</h4><dl class="kv"><dt>UID</dt><dd class="mono">${uid}</dd><dt>${t("Created")}</dt><dd>${t("{a} ago", { a: age })}</dd><dt>${t("Labels")}</dt><dd>${tags(labels)}</dd>${extra}</dl></div>`;
  function overviewSvc() {
    const web = PODS.filter((p) => p[0].startsWith("web"));
    return `<div class="ov">
      <div><h4>Service</h4><dl class="kv"><dt>${t("Type")}</dt><dd>ClusterIP</dd><dt>Cluster IP</dt><dd class="mono">10.43.112.7</dd><dt>${t("DNS name")}</dt><dd class="mono">web.lab.svc.cluster.local</dd><dt>${t("IP families")}</dt><dd>IPv4 · SingleStack</dd><dt>${t("Session affinity")}</dt><dd>None</dd><dt>${t("Selector")}</dt><dd>${tags(["app=web"])} <span class="muted">${t("matches {n} pods", { n: 3 })}</span></dd></dl></div>
      ${meta("2b9e61d4-8c03-4f7a-a1e5-9d6c40b7f218", "3h12m", ["app=web"], `<dt>${t("Routed from")}</dt><dd>Ingress ${lnk("web")} · <span class="muted mono">web.lab.example /</span></dd><dt>${t("Owner")}</dt><dd class="muted">${t("none")}</dd>`)}
      <div class="full"><h4>${t("Ports")} <span class="n">1</span></h4>${tbl(t("Ports"), [t("Name"), t("Port"), t("Target port"), t("Protocol"), t("Node port")], [["<b>http</b>", '<span class="mono">80</span>', '<span class="mono">8080</span> <span class="muted">(http)</span>', "TCP", '<span class="muted">—</span>']])}</div>
      <div class="full"><h4>${t("Endpoints")} <span class="n">${t("{n} ready of {m}", { n: 3, m: 3 })}</span><span class="flex"></span><span class="muted" style="font-weight: var(--by-font-weight-regular)">${t("From EndpointSlice {s}", { s: '<span class="mono">web-x9k2d</span>' })}</span></h4>${tbl(t("Endpoints"), [t("Address"), t("Ready"), t("Pod"), t("Node")], web.map((p) => [`<span class="mono">${p[5]}:8080</span>`, phase("True", "ok"), lnk(`<span class="mono">${p[0]}</span>`), lnk(p[6])]))}</div>
    </div>`;
  }
  function overviewIng() {
    return `<div class="ov">
      <div><h4>Ingress</h4><dl class="kv"><dt>${t("Class")}</dt><dd>traefik</dd><dt>${t("Address")}</dt><dd class="mono">172.20.0.2</dd><dt>${t("Default backend")}</dt><dd class="muted">${t("none")}</dd><dt>TLS</dt><dd><span class="mono">web.lab.example</span> · Secret ${lnk('<span class="mono">web-tls</span>')}</dd></dl></div>
      ${meta("5f0a7c3e-2d18-4b96-8e4f-c1a9b2d06e73", "3h12m", ["app=web"], `<dt>${t("Annotations")}</dt><dd>${tags(["traefik.ingress.kubernetes.io/router.entrypoints=websecure"])}</dd>`)}
      <div class="full"><h4>${t("Rules")} <span class="n">2</span></h4>${tbl(t("Rules"), [t("Host"), t("Path"), t("Path type"), t("Backend"), t("Endpoints")], [
        ['<span class="mono">web.lab.example</span>', '<span class="mono">/</span>', "Prefix", `Service ${lnk("web")}<span class="mono">:80</span>`, phase(t("{n} ready", { n: 3 }), "ok")],
        ['<span class="mono">web.lab.example</span>', '<span class="mono">/api</span>', "Prefix", `Service ${lnk("report-api")}<span class="mono">:8080</span>`, `${phase(t("none ready"), "warn")} · <span class="muted">${t("its selector matches no pod")}</span>`]])}</div>
    </div>`;
  }
  function overviewNode() {
    return `<div class="ov">
      <div><h4>Node</h4><dl class="kv"><dt>${t("Roles")}</dt><dd>${tags(["control-plane", "master"])}</dd><dt>${t("Scheduling")}</dt><dd>${t("Schedulable")}</dd><dt>${t("Taints")}</dt><dd>${tags(["dedicated=lab:PreferNoSchedule"])}</dd><dt>${t("Addresses")}</dt><dd><span class="mono">172.20.0.2</span> <span class="muted">InternalIP</span> · <span class="mono">k3s-server</span> <span class="muted">Hostname</span></dd><dt>Pod CIDR</dt><dd class="mono">10.42.0.0/24</dd><dt>${t("Pods")}</dt><dd>${lnk(t("{n} pods", { n: 14 }))} <span class="muted">${t("of {m} allowed", { m: 110 })}</span></dd></dl></div>
      <div><h4>${t("System")}</h4><dl class="kv"><dt>Kubelet</dt><dd class="mono">v1.31.4+k3s1</dd><dt>${t("OS")}</dt><dd>Ubuntu 24.04.1 LTS · <span class="mono">linux/arm64</span></dd><dt>${t("Kernel")}</dt><dd class="mono">6.8.0-49-generic</dd><dt>${t("Container runtime")}</dt><dd class="mono">containerd://1.7.23-k3s2</dd><dt>UID</dt><dd class="mono">a7d3f2c1-6e48-4b0a-9c25-08f1e3b7d946</dd><dt>${t("Created")}</dt><dd>${t("{a} ago", { a: "3h20m" })}</dd></dl></div>
      <div><h4>${t("Capacity")}</h4>${tbl(t("Capacity"), [t("Resource"), t("Capacity"), t("Allocatable")], [["cpu", "4", "4"], ["memory", "7.75 GiB", "7.75 GiB"], ["ephemeral-storage", "61.2 GiB", "59.5 GiB"], ["pods", "110", "110"], ["hugepages-2Mi", "0", "0"]].map((r) => [r[0], `<span class="mono">${r[1]}</span>`, `<span class="mono">${r[2]}</span>`]))}</div>
      <div><h4>${t("Conditions")}</h4>${condTable([["Ready", "True", "KubeletReady", "3h20m"], ["MemoryPressure", "False", "KubeletHasSufficientMemory", "3h20m", "ok"], ["DiskPressure", "False", "KubeletHasNoDiskPressure", "3h20m", "ok"], ["PIDPressure", "False", "KubeletHasSufficientPID", "3h20m", "ok"]])}</div>
      <div class="full"><h4>${t("Labels")} <span class="n">6</span></h4>${tags(["kubernetes.io/arch=arm64", "kubernetes.io/os=linux", "kubernetes.io/hostname=k3s-server", "node-role.kubernetes.io/control-plane=true", "node-role.kubernetes.io/master=true", "node.kubernetes.io/instance-type=k3s"])}</div>
    </div>`;
  }

  // ---------- Map of a namespace (OQ 84): GraphView left to right, Ingresses → Services → pods in their workload → nodes; the selected path is lit ----------
  function mapPage() {
    const tile = (icon) => `<span class="ktile">${ic(icon, "sm")}</span>`;
    const dot = (tone) => `<span class="sdot ${tone}"></span>`;
    const at2 = (x, y, w, h) => `left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px`;
    const curve = (x1, y1, x2, y2) => { const m = (x1 + x2) / 2; return `M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };
    // Columns (px in the map) and pod rows: a group's title takes 32 px, then one 34 px row per pod every 40 px.
    const SX = 196, SW = 136, GX = 364, GW = 250, NX = 628, NW = 136, PH = 34, row = (g, i) => g[4] + 32 + i * 40;
    // [workload, kind, ready, tone, top, pods, on the selected path]
    const GROUPS = [["web", "Deployment", "3/3", "ok", 48, ["web-6d8f9c7b5-2xkqp", "web-6d8f9c7b5-7hzlm", "web-6d8f9c7b5-q9wtn"], true], ["db", "StatefulSet", "1/1", "ok", 214, ["db-0"]],
      ["crashy", "Deployment", "0/1", "bad", 300, ["crashy-5c7d9f8b6-lmn4x"]], ["sidecar-demo", "Deployment", "1/1", "ok", 386, ["sidecar-demo-7b9c6d5f4-pq8rt"]], ["log-agent", "DaemonSet", "1/1", "ok", 472, ["log-agent-x7k2p"]]];
    const pod = (g, name, i) => { const r = PODS.find((p) => p[0] === name), bad = r[7] === "bad";
      return `<div class="kpod ${r[7]}${g[6] ? " hot" : ""}" role="treeitem" tabindex="-1" aria-label="${at(`Pod ${name}, ${r[2]}`)}" style="${at2(8, row(g, i) - g[4], GW - 16, PH)}">${dot(r[7])}<span class="kt"><span class="pn mono">${name}</span><span class="ps${bad ? " bad" : ""}">${bad ? `${r[2]} · ↻ 37` : `${r[2]} · ${r[1]} · ${r[4]}`}</span></span></div>`; };
    const group = (g) => `<div class="kgroup${g[6] ? " hot" : ""}${g[3] === "bad" ? " bad" : ""}" role="group" aria-label="${g[1]} ${g[0]}" style="${at2(GX, g[4], GW, 32 + g[5].length * 40 + 2)}"><span class="gh">${ic("box-multiple", "sm")}<b class="mono">${g[0]}</b><span>${g[1]}</span><span class="gc ${g[3]}">${g[2]}</span></span>${g[5].map((p, i) => pod(g, p, i)).join("")}</div>`;
    const NODE_Y = 274, NODE_C = NODE_Y + 23;

    // Edges: rules and EndpointSlices solid, spec.nodeName dashed; the selected path is a beam that particles ride.
    const web = GROUPS[0], db = GROUPS[1];
    // The Service's wire: out to a bus 16 px right of it, along the bus, then into each pod.
    const wire = (i) => { const y = row(web, i) + PH / 2, b = SX + SW + 16, d = Math.sign(y - 138) * 6;
      return d ? `M${SX + SW} 138 H${b - 6} Q${b} 138 ${b} ${138 + d} V${y - d} Q${b} ${y} ${b + 6} ${y} H${GX + 8}` : `M${SX + SW} 138 H${GX + 8}`; };
    const runs = GROUPS.flatMap((g) => g[5].map((_, i) => `<path class="kedge run${g[6] ? " on" : ""}" d="${curve(GX + GW - 8, row(g, i) + PH / 2, NX, NODE_C)}"/>`)).join("");
    const parts = ["kr0", "kr1", "kr2", "kr3"].map((id, i) => [0, 1].map((k) => `<circle r="2.6" class="kpart"><animateMotion dur="1.5s" begin="-${(k * 0.75 + i * 0.25).toFixed(2)}s" repeatCount="indefinite"><mpath href="#${id}"/></animateMotion></circle>`).join("")).join("");
    const svg = `<svg class="kedges" role="presentation">
      ${runs}<path class="kedge dim" d="${curve(SX + SW, 261, GX + 8, row(db, 0) + PH / 2)}"/>
      <path class="kedge warn" d="${curve(164, 210, SX, 343)}"/><path class="kedge warn" d="M264 366 V392"/><circle cx="264" cy="400" r="7" class="kvoid"/><path class="kvoid" d="M259.5 404.5 L268.5 395.5"/><text x="264" y="424" class="dk warn">${t("its selector matches no pod")}</text>
      <path class="kglow" d="${curve(164, 186, SX, 138)}"/>${web[5].map((_, i) => `<path class="kglow" d="${wire(i)}"/>`).join("")}
      <path id="kr0" class="kbeam" d="${curve(164, 186, SX, 138)}"/>${web[5].map((_, i) => `<path id="kr${i + 1}" class="kbeam" d="${wire(i)}"/>`).join("")}${parts}
    </svg>`;

    const cols = [[16, "Ingresses"], [SX, "Services"], [GX, "Workloads and pods"], [NX, "Nodes"]].map(([x, l]) => `<span class="kcol" style="left: ${x}px">${t(l)}</span>`).join("");
    const gate = `<div class="knode gate hot" role="treeitem" tabindex="-1" aria-label="Ingress web" style="${at2(16, 104, 148, 122)}"><div class="kh">${tile("globe")}<span class="kt"><b class="mono">web</b><span class="s">Ingress · traefik</span></span></div><span class="host">${ic("lock-closed", "sm")}<span class="mono">web.lab.example</span></span>
      <div class="krule on"><span class="mono">/</span><span class="ar">→</span><span class="mono">web</span></div><div class="krule warn"><span class="mono">/api</span><span class="ar">→</span><span class="mono">report-api</span></div></div>`;
    const cap = (y, name, sub, tone, o = {}) => `<div class="knode cap ${tone}${o.sel ? " sel" : ""}${o.dim ? " dim" : ""}" role="treeitem" tabindex="${o.sel ? 0 : -1}" aria-label="Service ${name}" style="${at2(SX, y, SW, 46)}"><div class="kh">${tile("link")}<span class="kt"><b class="mono">${name}</b><span class="s">${sub}</span></span>${dot(tone)}</div></div>`;
    const caps = cap(115, "web", t("{n} endpoints", { n: 3 }), "ok", { sel: true }) + cap(238, "db", t("headless · :5432"), "ok", { dim: true }) + cap(320, "report-api", t("no endpoints"), "warn");
    const node = `<div class="knode" role="treeitem" tabindex="-1" aria-label="Node k3s-server" style="${at2(NX, NODE_Y, NW, 46)}"><div class="kh">${tile("server")}<span class="kt"><b class="mono">k3s-server</b><span class="s">Node · ${t("Ready")}</span></span></div></div>`;
    const dock = `<div class="kdock"><span>${dot("ok")}${t("Ready")}</span><span>${dot("warn")}${t("Needs a look")}</span><span>${dot("bad")}${t("Failing")}</span><span><span class="beamkey"></span>${t("traffic")}</span><span><svg width="22" height="8" aria-hidden="true"><path d="M0 4 H22" class="kedge run key"/></svg>${t("runs on")}</span>
      <span class="vsep"></span><button class="b ib" aria-label="${t("Zoom out")}">${ic("subtract")}</button><span class="zoom mono">100%</span><button class="b ib" aria-label="${t("Zoom in")}">${ic("add")}</button><button class="b ib" aria-label="${t("Fit")}">${ic("arrow-reset")}</button></div>`;

    const step = (icon, kind, name, sub, last = false) => `<li class="${last ? "last" : ""}">${tile(icon)}<span class="kt"><span class="s">${kind}</span><b class="mono">${name}</b><span class="s">${sub}</span></span></li>`;
    const side = `<aside class="mside" aria-label="${t("Selected on the map")}"><div class="mside-h">${tile("link")}<span class="kt"><b class="mono">web</b><span class="s">ClusterIP · 10.43.112.7</span></span><button class="b ib" aria-label="${t("Close")}">${ic("dismiss")}</button></div>
      <div class="stack"><b>${t("How traffic reaches it")}</b><ol class="trace">${step("globe", "Ingress", "web", '<span class="mono">web.lab.example /</span>')}${step("link", "Service", "web", '<span class="mono">:80 → 8080</span> · ' + t("selector {s}", { s: '<span class="mono">app=web</span>' }))}${step("box-multiple", "Deployment", "web", t("{n} of {m} pods ready", { n: 3, m: 3 }))}${step("server", "Node", "k3s-server", "Ready", true)}</ol></div>
      <div style="display: flex; gap: var(--by-space-inline-md)"><button class="b primary">${ic("open")}${t("Open")}</button><button class="b">${ic("code")}${t("Open YAML")}</button></div>
      <p class="note">${ic("info")}${t("Click a node to see its links, double-click or Enter to open it. Arrow keys follow the edges.")}</p></aside>`;
    const bar = `<div class="pg-bar"><div class="in" style="width: 240px">${ic("search")}<span class="t">${t("Find on the map")}</span></div>${check(t("Nodes"), true)}${check(t("ReplicaSets"), false)}${check(t("Completed pods"), false)}<span class="flex"></span><span class="muted">${t("{n} objects · {c} completed pods hidden", { n: 14, c: 2 })}</span></div>`;
    return `<div class="pg">${head(t("Map of {n}", { n: "lab" }) + " " + liveTag(), "", `${t("Ingresses, Services, workloads, pods and nodes of namespace {n}", { n: "<b>lab</b>" })} · ${CTX}`, `<button class="b subtle">${ic("arrow-clockwise")}${t("Refresh")}</button><button class="b ib" aria-label="${t("More")}">${ic("more-horizontal")}</button>`)}${bar}
      <div class="pg-region" style="flex-direction: row"><div class="kmap" role="tree" aria-label="${t("Map of {n}", { n: "lab" })}">${cols}${svg}${GROUPS.map(group).join("")}${gate}${caps}${node}${dock}</div>${side}</div>
      <div class="pg-foot"><span>${t("Built in the browser from the lists this tab watches: Ingresses, Services, EndpointSlices, pods and nodes")}</span><span class="flex"></span><span class="mono muted">resourceVersion 48213</span></div></div>`;
  }

  // ---------- A bigger map (OQ 84): namespace shop on staging-east, three nodes, config and storage, network policies, folded pods ----------
  // o.policy: "in" selects NetworkPolicy allow-api-to-postgres, "out" selects api-egress (with blocked edges); both at zoom 100%, panned, with the minimap. Otherwise node ip-10-20-3-52 (NotReady) is selected at 85% (fit).
  function mapManyPage(o = {}) {
    const tile = (icon) => `<span class="ktile">${ic(icon, "sm")}</span>`;
    const dot = (tone) => `<span class="sdot ${tone}"></span>`;
    const at2 = (x, y, w, h) => `left: ${x}px; top: ${y}px; width: ${w}px; height: ${h}px`;
    const curve = (x1, y1, x2, y2) => { const m = (x1 + x2) / 2; return `M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`; };
    const pol = !!o.policy, out = o.policy === "out";
    // Drawn at 1:1 on a stage the zoom scales and pans. Columns: Ingresses, Services then config and storage then network policies, workloads with pod rows (title 28 px, a row every 36 px), nodes.
    const SX = 204, SW = 184, GX = 412, GW = 284, NX = 728, NW = 160, PH = 30, BAD = "ip-10-20-3-52", PAN = pol ? [-110, -120] : [0, 0];
    const row = (g, i) => g[3] + 28 + i * 36;
    const MM = []; // every box, for the minimap: [x, y, w, h, class]
    // Pod rows: [name, status, tone, node] or [null, folded text, tone, node or "" (on several nodes, one of them the selected one when hot)]; last: policies that select the workload
    const GROUPS = [
      ["storefront", "Deployment", "6/6", 48, "ok", [["storefront-7d9f8c6b5-x2k9p", "Running", "ok", "ip-10-20-1-14"], ["storefront-7d9f8c6b5-7h2kd", t("Running · not ready"), "warn", BAD], [null, t("+{n} more pods · Running", { n: 4 }), "ok", ""]], "HPA 3–10", 2],
      ["api", "Deployment", "7/8", 198, "warn", [["api-5f8b7c9d4-k8d2m", t("Pending · Unschedulable"), "warn", ""], ["api-5f8b7c9d4-p4n7c", "Running", "ok", "ip-10-20-2-37"], [null, t("+{n} more pods · Running", { n: 6 }), "ok", ""]], "HPA 4–12", 2],
      ["orders-worker", "Deployment", "4/4", 348, "ok", [[null, t("{n} pods · Running · one on this node", { n: 4 }), "ok", BAD]], "", 1],
      ["postgres", "StatefulSet", "1/2", 426, "warn", [["postgres-0", "Running", "ok", "ip-10-20-2-37"], ["postgres-1", t("Running · not ready"), "warn", BAD]], "", 2],
      ["node-exporter", "DaemonSet", "3/3", 540, "ok", [[null, t("{n} pods · one per node", { n: 3 }), "ok", BAD]], "", 1],
    ];
    const LIT = new Set(out ? ["api", "postgres"] : ["api", "orders-worker", "postgres"]); // what the selected policy names
    const BLOCK = new Set(pol ? ["storefront", "node-exporter"] : []); // out: Services in shop the selected pods may not reach; in: workloads of shop the selected pods do not let in
    const prow = (g, [name, st, tone, node], i) => { const hot = !pol && node === BAD, y = row(g, i) - g[3];
      return name === null ? `<div class="kpod more${hot ? " onsel" : ""}" style="${at2(8, y, GW - 16, PH)}">${ic("stack", "sm")}<span class="ps">${st}</span></div>`
        : `<div class="kpod ${tone}${hot ? " onsel" : ""}" role="treeitem" tabindex="-1" aria-label="${at(`Pod ${name}, ${st}`)}" style="${at2(8, y, GW - 16, PH)}">${dot(tone)}<span class="kt"><span class="pn mono">${name}</span><span class="ps${tone === "warn" ? " warn" : ""}">${st}${node ? ` · <span class="mono">${node}</span>` : ""}</span></span></div>`; };
    const shield = (n) => `<span class="kchip shield" title="${at(t("Selected by {n} network policies", { n }))}">${ic("shield", "sm")}${n}</span>`;
    const group = (g) => { const h = 28 + g[5].length * 36 + 4; MM.push([GX, g[3], GW, h, BLOCK.has(g[0]) ? "bad" : pol && LIT.has(g[0]) ? "on" : "g"]);
      return `<div class="kgroup${g[4] === "warn" ? " warnb" : ""}${pol && !LIT.has(g[0]) && !BLOCK.has(g[0]) ? " dim" : ""}${BLOCK.has(g[0]) ? " blocked" : ""}${pol && g[0] === (out ? "api" : "postgres") ? " polsel" : ""}" role="group" aria-label="${g[1]} ${g[0]}" style="${at2(GX, g[3], GW, h)}"><span class="gh">${ic("box-multiple", "sm")}<b class="mono">${g[0]}</b><span>${g[1]}</span>${g[6] ? `<span class="kchip">${g[6]}</span>` : ""}${shield(g[7])}<span class="gc ${g[4]}">${g[2]}</span></span>${g[5].map((p, i) => prow(g, p, i)).join("")}</div>`; };
    MM.push([GX, 618, GW, 52, "g"]);
    const cron = `<div class="kgroup${pol ? " dim" : ""}" role="group" aria-label="CronJob nightly-report" style="${at2(GX, 618, GW, 52)}"><span class="gh">${ic("calendar-clock", "sm")}<b class="mono">nightly-report</b><span>CronJob · <span class="mono">0 2 * * *</span></span>${shield(1)}</span><span class="gnote">${t("Last Job {a} ago · Complete · its pod is hidden", { a: "6h" })}</span></div>`;

    const box = (x, y, w, icon, name, sub, tone = "", b = {}) => { MM.push([x, y, w, b.sm ? 40 : 46, b.sel ? "sel" : "b"]);
      return `<div class="knode ${tone}${b.sel ? " sel" : ""}${b.sm ? " sm" : ""}${b.dim ? " dim" : ""}" role="treeitem" tabindex="${b.sel ? 0 : -1}" aria-label="${name}" style="${at2(x, y, w, b.sm ? 40 : 46)}"><div class="kh">${tile(icon)}<span class="kt"><b class="mono">${name}</b><span class="s">${sub}</span></span>${tone ? dot(tone) : ""}</div></div>`; };
    MM.push([16, 60, 164, 122, "b"]);
    const gate = `<div class="knode gate${pol ? " dim" : ""}" role="treeitem" tabindex="-1" aria-label="Ingress shop" style="${at2(16, 60, 164, 122)}"><div class="kh">${tile("globe")}<span class="kt"><b class="mono">shop</b><span class="s">Ingress · nginx</span></span></div><span class="host">${ic("lock-closed", "sm")}<span class="mono">shop.staging.example</span></span>
      <div class="krule"><span class="mono">/</span><span class="ar">→</span><span class="mono">storefront</span></div><div class="krule"><span class="mono">/api</span><span class="ar">→</span><span class="mono">api</span></div></div>`;
    const svcs = [[60, "storefront", t("{n} endpoints", { n: 6 })], [120, "api", t("{n} endpoints", { n: 7 })], [180, "postgres", t("headless · :5432")], [240, "node-exporter", t("{n} endpoints", { n: 3 })]].map(([y, n, s]) => box(SX, y, SW, "link", n, s, "ok", { dim: pol })).join("");
    const conf = [[322, "document", "storefront-config", "ConfigMap"], [366, "key", "api-db-credentials", "Secret"], [410, "hard-drive", "data-postgres-0", "PVC · Bound · 20 GiB"], [454, "hard-drive", "data-postgres-1", "PVC · Bound · 20 GiB"]].map(([y, i, n, s]) => box(SX, y, SW, i, n, s, "", { sm: true, dim: pol })).join("");
    const PSEL = out ? "api-egress" : "allow-api-to-postgres", PY = out ? 672 : 630; // the selected policy and its box's middle
    const pols = [[526, "default-deny-ingress", t("Ingress · all pods")], [568, "allow-ingress-nginx", t("Ingress · {n} workloads", { n: 2 })], [610, "allow-api-to-postgres", "Ingress · postgres"], [652, "api-egress", "Egress · api"]].map(([y, n, s]) => box(SX, y, SW, "shield", n, s, "", { sm: true, sel: pol && n === PSEL, dim: pol && n !== PSEL })).join("");
    const outside = out ? box(NX + 6, 352, NW - 6, "stack", "kube-dns", "kube-system · DNS") + box(NX + 6, 408, NW - 6, "globe", "203.0.113.0/24", "ipBlock · TCP 443") : "";
    const NY = out ? [150, 206, 262] : [150, 250, 380]; // with an Egress policy selected the nodes close up to make room for Outside shop
    const nodes = box(NX, NY[0], NW, "server", "ip-10-20-1-14", "Node · " + t("Ready"), "ok", { dim: pol }) + box(NX, NY[1], NW, "server", "ip-10-20-2-37", "Node · " + t("Ready"), "ok", { dim: pol }) + box(NX, NY[2], NW, "server", BAD, "Node · NotReady", "bad", { sel: !pol, dim: pol });
    const cols = [[16, 16, "Ingresses"], [SX, 16, "Services"], [SX, 300, "Config and storage"], [SX, 506, "Network policies"], [GX, 16, "Workloads and pods"], [NX, 16, "Nodes"], ...(out ? [[NX + 6, 330, "Outside shop"]] : [])].map(([x, y, l]) => `<span class="kcol" style="left: ${x}px; top: ${y}px">${t(l)}</span>`).join("");

    // Edges: rules and Services to their workload (pods folded), config and storage to what mounts it (dotted), the selected node's runs-on edges,
    // or the selected policy: the pods it applies to (beam) and who it lets in (green arcs on the right of the workloads).
    const G = Object.fromEntries(GROUPS.map((g) => [g[0], g]));
    const runs = pol ? "" : GROUPS.flatMap((g) => g[5].map((p, i) => (p[3] === BAD ? `<path class="kedge run hot" d="${curve(GX + GW - 8, row(g, i) + PH / 2, NX, 403)}"/>` : ""))).join("");
    const arc = (y1, y2, out) => `M${GX + GW} ${y1} C${GX + GW + out} ${y1} ${GX + GW + out} ${y2} ${GX + GW + 8} ${y2}`;
    const beam = (y2) => `<path class="kglow" d="${curve(SX + SW, PY, GX, y2)}"/><path class="kbeam" d="${curve(SX + SW, PY, GX, y2)}"/>`;
    // A blocked edge: red dashed, a ✕ where it turns; drawn to the Services of the namespace the selected pods may not reach.
    const block = (y1, y2, w) => `<path class="kedge block" d="${arc(y1, y2, w)}" marker-end="url(#kblock)"/><g class="kx" transform="translate(${GX + GW + 0.75 * w} ${(y1 + y2) / 2})"><circle r="7"/><path d="M-3 -3 L3 3 M3 -3 L-3 3"/></g>`;
    const allow = out ? `${beam(G.api[3] + 14)}
      <path class="kedge allow" d="${arc(G.api[3] + 100, G.postgres[3] + 40, 16)}" marker-end="url(#kallow)"/>
      <path class="kedge allow" d="${curve(GX + GW, G.api[3] + 112, NX + 4, 375)}" marker-end="url(#kallow)"/><path class="kedge allow" d="${curve(GX + GW, G.api[3] + 122, NX + 4, 431)}" marker-end="url(#kallow)"/>
      ${block(G.api[3] + 20, G.storefront[3] + 100, 22)}${block(G.api[3] + 132, G["node-exporter"][3] + 14, 34)}`
      : pol ? `${beam(G.postgres[3] + 14)}
      <path class="kedge allow" d="${arc(G.api[3] + 70, G.postgres[3] + 40, 34)}" marker-end="url(#kallow)"/><path class="kedge allow" d="${arc(G["orders-worker"][3] + 34, G.postgres[3] + 52, 20)}" marker-end="url(#kallow)"/>
      ${block(G.storefront[3] + 100, G.postgres[3] + 28, 46)}${block(G["node-exporter"][3] + 14, G.postgres[3] + 80, 18)}
      <text x="${GX + GW + 30}" y="${G["orders-worker"][3] - 8}" class="dk allow start">TCP 5432</text>` : "";
    const svg = `<svg class="kedges" role="presentation"><defs><marker id="kallow" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L8 4 L0 8 z" class="kallowf"/></marker><marker id="kblock" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L8 4 L0 8 z" class="kblockf"/></marker></defs>
      <g class="${pol ? "kdim" : ""}"><path class="kedge" d="${curve(180, 136, SX, 83)}"/><path class="kedge" d="${curve(180, 160, SX, 143)}"/>
      ${[[83, "storefront"], [143, "api"], [203, "postgres"], [263, "node-exporter"]].map(([y, g]) => `<path class="kedge" d="${curve(SX + SW, y, GX, G[g][3] + 14)}"/>`).join("")}
      ${[[342, G.storefront[3] + 120], [386, G.api[3] + 120], [386, G["orders-worker"][3] + 50], [430, row(G.postgres, 0) + PH / 2], [474, row(G.postgres, 1) + PH / 2]].map(([y1, y2]) => `<path class="kedge uses" d="${curve(SX + SW, y1, GX, y2)}"/>`).join("")}</g>
      ${runs}${allow}
    </svg>`;
    const stage = `${cols}${svg}${GROUPS.map(group).join("")}${cron}${gate}${svcs}${conf}${pols}${nodes}${outside}`;

    // The minimap: shown when the map is larger than the view; the frame is what the view shows, drag it to pan.
    const K = 0.19, VW = 777, VH = 580;
    const minimap = pol ? `<div class="kmini" role="img" aria-label="${t("Minimap")}"><svg width="${Math.round(900 * K)}" height="${Math.round(700 * K)}">${MM.map(([x, y, w, h, c]) => `<rect x="${(x * K).toFixed(1)}" y="${(y * K).toFixed(1)}" width="${(w * K).toFixed(1)}" height="${(h * K).toFixed(1)}" rx="1.5" class="m${c}"/>`).join("")}
      <rect x="${(-PAN[0] * K).toFixed(1)}" y="${(-PAN[1] * K).toFixed(1)}" width="${(VW * K).toFixed(1)}" height="${(VH * K).toFixed(1)}" rx="2" class="mview"/></svg></div>` : "";

    const nodePods = [["storefront-7d9f8c6b5-7h2kd", "Running · not ready"], ["orders-worker-6c9d8b7f5-m3x8q", "Running · not ready"], ["postgres-1", "Running · not ready"], ["node-exporter-v2r7t", "Running · not ready"]];
    const li = (rows) => `<ol class="trace">${rows.map(([icon, n, s], i) => `<li class="${i === rows.length - 1 ? "last" : ""}">${tile(icon)}<span class="kt"><b class="mono">${n}</b><span class="s">${s}</span></span></li>`).join("")}</ol>`;
    const side = out
      ? `<aside class="mside" aria-label="${t("Selected on the map")}"><div class="mside-h">${tile("shield")}<span class="kt"><b class="mono">api-egress</b><span class="s">NetworkPolicy · Egress</span></span><button class="b ib" aria-label="${t("Close")}">${ic("dismiss")}</button></div>
      <div class="stack"><b>${t("Applies to")}</b>${li([["box-multiple", "api", `<span class="mono">app=api</span> · ${t("{n} pods", { n: 8 })}`]])}</div>
      <div class="stack"><b>${t("Lets out")}</b>${li([["box-multiple", "postgres", "TCP 5432"], ["stack", "kube-dns", `kube-system · UDP 53, TCP 53`], ["globe", "203.0.113.0/24", "ipBlock · TCP 443"]])}</div>
      <div class="stack"><b class="bad">${t("Blocked")}</b>${li([["link", "storefront", `TCP 8080 · ${t("not in the Egress rules")}`], ["link", "node-exporter", `TCP 9100 · ${t("not in the Egress rules")}`]])}</div>
      <p class="note">${ic("info")}<span>${t("Blocked edges are drawn to the Services of {n} that these pods may not reach. Any other address not listed is refused too.", { n: "shop" })}</span></p>
      <div style="display: flex; gap: var(--by-space-inline-md)"><button class="b primary">${ic("open")}${t("Open")}</button><button class="b">${ic("code")}${t("Open YAML")}</button></div></aside>`
      : pol
      ? `<aside class="mside" aria-label="${t("Selected on the map")}"><div class="mside-h">${tile("shield")}<span class="kt"><b class="mono">allow-api-to-postgres</b><span class="s">NetworkPolicy · Ingress</span></span><button class="b ib" aria-label="${t("Close")}">${ic("dismiss")}</button></div>
      <div class="stack"><b>${t("Applies to")}</b>${li([["box-multiple", "postgres", `<span class="mono">app=postgres</span> · ${t("{n} pods", { n: 2 })}`]])}</div>
      <div class="stack"><b>${t("Lets in, on TCP 5432")}</b>${li([["box-multiple", "api", `<span class="mono">app=api</span> · ${t("{n} pods", { n: 8 })}`], ["box-multiple", "orders-worker", `<span class="mono">app=orders-worker</span> · ${t("{n} pods", { n: 4 })}`]])}</div>
      <div class="stack"><b class="bad">${t("Blocked")}</b>${li([["box-multiple", "storefront", t("not in the Ingress rules")], ["box-multiple", "node-exporter", t("not in the Ingress rules")]])}</div>
      <p class="note">${ic("shield")}<span>${t("Everything else is refused: {p} isolates every pod of {n}. Egress is not restricted.", { p: '<span class="mono">default-deny-ingress</span>', n: "shop" })}</span></p>
      <div style="display: flex; gap: var(--by-space-inline-md)"><button class="b primary">${ic("open")}${t("Open")}</button><button class="b">${ic("code")}${t("Open YAML")}</button></div></aside>`
      : `<aside class="mside" aria-label="${t("Selected on the map")}"><div class="mside-h">${tile("server")}<span class="kt"><b class="mono">${BAD}</b><span class="s">Node · NotReady</span></span><button class="b ib" aria-label="${t("Close")}">${ic("dismiss")}</button></div>
      ${al("bad", "error-circle", "NodeStatusUnknown", t("Kubelet stopped posting node status {a} ago.", { a: "4m" }))}
      <div class="stack"><b>${t("Pods of {n} on it", { n: "shop" })}</b>${li(nodePods.map(([n, s]) => ["cube", n, t(s)]))}</div>
      <div style="display: flex; gap: var(--by-space-inline-md)"><button class="b primary">${ic("open")}${t("Open")}</button><button class="b">${ic("code")}${t("Open YAML")}</button></div>
      <p class="note">${ic("info")}${t("Above 40 pods, edges to nodes are drawn only for what is selected; each pod row names its node.")}</p></aside>`;
    const dock = `<div class="kdock"><span>${dot("ok")}${t("Ready")}</span><span>${dot("warn")}${t("Needs a look")}</span><span>${dot("bad")}${t("Failing")}</span><span><svg width="22" height="8" aria-hidden="true"><path d="M0 4 H22" class="kedge run key"/></svg>${t("runs on")}</span><span><svg width="22" height="8" aria-hidden="true"><path d="M0 4 H22" class="kedge uses key"/></svg>${t("uses")}</span>${pol ? `<span><svg width="22" height="8" aria-hidden="true"><path d="M0 4 H22" class="kedge allow"/></svg>${t("allowed")}</span><span><svg width="22" height="8" aria-hidden="true"><path d="M0 4 H22" class="kedge block"/></svg>${t("blocked")}</span>` : ""}
      <span class="vsep"></span><button class="b ib" aria-label="${t("Zoom out")}">${ic("subtract")}</button><span class="zoom mono">${pol ? "100%" : "85%"}</span><button class="b ib" aria-label="${t("Zoom in")}">${ic("add")}</button><button class="b ib" aria-label="${t("Fit")}">${ic("arrow-reset")}</button></div>`;
    const bar = `<div class="pg-bar"><div class="in" style="width: 240px">${ic("search")}<span class="t">${t("Find on the map")}</span></div><button class="b" aria-haspopup="menu" title="${at(t("Nodes, Config and storage, Network policies shown; ReplicaSets and Completed pods hidden"))}">${ic("eye")}${t("Show: {n} of {m}", { n: 3, m: 5 })}${ic("chevron-down", "sm")}</button><span class="flex"></span><span class="muted">${t("{n} objects · {c} completed pods hidden", { n: 62, c: 1 })}</span></div>`;
    return `<div class="pg">${head(t("Map of {n}", { n: "shop" }) + " " + liveTag(), "", `${t("Ingresses, Services, workloads, pods and nodes of namespace {n}", { n: "<b>shop</b>" })} · staging-east`, `<button class="b subtle">${ic("arrow-clockwise")}${t("Refresh")}</button><button class="b ib" aria-label="${t("More")}">${ic("more-horizontal")}</button>`)}${bar}
      <div class="pg-region" style="flex-direction: row"><div class="kmap" role="tree" aria-label="${t("Map of {n}", { n: "shop" })}"><div class="kstage" style="transform: ${pol ? `translate(${PAN[0]}px, ${PAN[1]}px)` : "scale(0.85)"}">${stage}</div>${minimap}${dock}</div>${side}</div>
      <div class="pg-foot"><span>${t("Built in the browser from the lists this tab watches: Ingresses, Services, EndpointSlices, pods and nodes")}</span><span class="flex"></span><span class="mono muted">resourceVersion 912044</span></div></div>`;
  }

  const WEB_YAML = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  namespace: lab
  uid: 7c1e4b2a-0d9f-4e8a-b6c3-5f2d1a9e8b70
  resourceVersion: "48213"
  generation: 2
  creationTimestamp: "2026-12-04T07:31:08Z"
  labels:
    app: web
    tier: frontend
  annotations:
    deployment.kubernetes.io/revision: "2"
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
  strategy:
    type: RollingUpdate
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
        - name: web
          image: nginx:1.27
          ports:
            - containerPort: 80
status:
  availableReplicas: 3`;
  // view: "read" | "edit" | "diff" | "conflict"
  function yamlView(view = "read", o = {}) {
    const src = view === "edit" ? WEB_YAML.replace("replicas: 3", "replicas: 5").replace("nginx:1.27\n", "nginx:1.27.3\n") : WEB_YAML;
    const lines = yl(src);
    let bar, body, notice = "";
    if (view === "read") {
      bar = `<div class="pg-bar">${swt(t("Managed fields"), !!o.mf)}<span class="ro-note">${ic("eye", "sm")}${t("Read only · follows the live object")}</span><span class="flex"></span><button class="b subtle">${ic("copy")}${t("Copy")}</button>${o.user === "dan" ? offBtn(`${ic("code-text")}${t("Edit")}`, need("k8s.write", t("viewer"))) : `<button class="b primary">${ic("code-text")}${t("Edit")}</button>`}</div>`;
      body = `<div class="ed">${monaco(o.mf ? [...lines.slice(0, 14), ...yl(`  managedFields:
    - manager: kubectl-client-side-apply
      operation: Update
      apiVersion: apps/v1
      time: "2026-12-04T07:31:08Z"
      fieldsType: FieldsV1
      fieldsV1:
        f:metadata:
          f:labels:
            .: {}
            f:app: {}`), ...lines.slice(14)] : lines, { tag: "YAML" })}</div>`;
    } else if (view === "edit") {
      bar = `<div class="pg-bar">${bdg("info", t("Editing"))}<span class="ro-note">${t("Started from resourceVersion 48213")}</span><span class="flex"></span><button class="b">${t("Cancel")}</button><button class="b primary">${ic("play")}${t("Dry run and review…")}</button></div>`;
      body = `<div class="ed">${monaco(lines, { cur: 28, cls: { 15: "add", 28: "add" }, tag: t("YAML · edited") })}</div>`;
    } else {
      notice = view === "diff"
        ? `<div style="padding: var(--by-space-stack-sm) var(--by-space-inset-lg) 0">${al("ok", "checkmark-circle", t("The dry run passed: 2 changes"), t("The server accepted the change without saving it. Left: the live object. Right: what it becomes. Status, generation, resourceVersion and managedFields are left out."))}</div>`
        : `<div style="padding: var(--by-space-stack-sm) var(--by-space-inset-lg) 0">${al("bad", "error-circle", t("Apply conflicts with another field manager"), t("{m} set {f} with an update. Apply leaves it to them unless you take it over.", { m: '<span class="mono">kubectl-edit</span>', f: '<span class="mono">.spec.replicas</span>' }), `<button class="b sm" style="background: var(--by-color-status-danger-solid); color: var(--by-color-status-danger-solid-fg); border-color: transparent">${t("Force: take over .spec.replicas")}</button><button class="b sm">${t("Back to editing")}</button>`)}</div>`;
      bar = `<div class="pg-bar">${bdg("info", t("Review"))}<span class="ro-note">${t("Server-side apply as field manager {m}", { m: '<span class="mono">mightyconsole</span>' })}</span><span class="flex"></span><button class="b">${t("Back to editing")}</button><button class="b primary${view === "conflict" ? " dis" : ""}">${ic("checkmark")}${t("Apply")}</button></div>`;
      // Monaco's diff editor with unchanged regions hidden; fields every apply changes are dropped first (OQ 73).
      const keep = (src) => src.split("\n").filter((l) => !/^\s*(resourceVersion|generation|availableReplicas):|^status:/.test(l)).join("\n");
      const fold = (ls, n) => [`<span class="c">⋯ ${t("{n} unchanged lines", { n })}</span>`, ...ls.slice(n)];
      const L = fold(yl(keep(WEB_YAML)), 12), R = fold(yl(keep(WEB_YAML.replace("replicas: 3", "replicas: 5").replace("nginx:1.27\n", "nginx:1.27.3\n"))), 12);
      const ch = (i) => L[i] !== R[i];
      const mark = (kind) => Object.fromEntries(L.map((_, i) => [i, ch(i) ? kind : ""]).filter(([, v]) => v));
      body = `<div class="edcap"><span>${t("Live · resourceVersion 48213")}</span><span>${t("After apply · dry run")}</span></div><div class="ed two">${monaco(L, { cls: mark("del") })}${monaco(R, { cls: mark("add") })}</div>`;
    }
    return { bar, body, notice };
  }
  function eventsTable() {
    const ty = (x) => (x === "Warning" ? `<span class="evk warn">${ic("warning")}${t("Warning")}</span>` : `<span class="evk neu">${ic("info")}${t("Normal")}</span>`);
    return `<div class="tbl-wrap"><table class="mg" aria-label="${t("Events")}"><thead><tr><th>${t("Type")}</th><th>${t("Reason")}</th><th>${t("Message")}</th><th class="r">${t("Count")}</th><th>${t("First seen")}</th><th class="sorted">${t("Last seen")}</th></tr></thead><tbody>${EVENTS.map((e) => `<tr><td>${ty(e[0])}</td><td><b>${e[1]}</b></td><td>${at(e[2])}</td><td class="r">${e[3]}</td><td class="muted">${t("{a} ago", { a: e[4] })}</td><td class="muted">${t("{a} ago", { a: e[5] })}</td></tr>`).join("")}</tbody></table></div><div class="pg-foot"><span>${t("Events of this object, newest first · events.k8s.io/v1 · the cluster keeps them about an hour")}</span></div>`;
  }

  // ---------- Logs (§8.3): the LogViewer of packages/ui; container Select, Previous, tail, since, follow ----------
  const C_ = { g: "lg-ok", y: "lg-warn", r: "lg-err", d: "lg-dbg" };
  const logl = (rows) => `<div class="logv" role="log">${rows.map(([ts, txt, tone, err]) => `<div class="ln${err ? " err" : ""}"><span class="ts">${ts}</span><span class="tx">${tone ? `<span class="${C_[tone]}">${txt}</span>` : txt}</span></div>`).join("")}</div>`;
  function logsBar(o) {
    return `<div class="pg-bar" style="flex-wrap: wrap; row-gap: var(--by-space-stack-sm)">
      <span class="ctxs">${t("Container")}</span>${sel(o.container ?? "app")}
      ${check(t("Previous"), !!o.previous)}${check(t("Timestamps"), true)}
      ${sel(o.tail ?? t("Last 1,000 lines"))}${sel(t("Any time"))}${check(t("Wrap"), false)}
      <span class="flex"></span>
      ${o.waiting || o.previous ? "" : `<span class="live"><span class="dot"></span>${t("Following · {n} lines/s", { n: 12 })}</span><button class="b subtle sm">${ic("pause", "sm")}${t("Stop")}</button>`}
      <button class="b ib" aria-label="${t("Find")}">${ic("search")}</button><button class="b ib" aria-label="${t("Download the loaded lines")}">${ic("arrow-download")}</button></div>`;
  }
  function logsPage(o = {}) {
    let body;
    if (o.waiting) {
      body = `<div class="empty-state">${ic("timer", "es-ic")}<h2 class="pg-title" style="font-size: var(--by-text-subtitle-2-size)">${t("Container app is not running yet")}</h2><p class="pg-sub" style="white-space: normal; max-width: 560px; text-align: center">${t("Waiting: CrashLoopBackOff, back-off 5m0s. Trying again every 2 s; the logs start as soon as it runs.")}</p><button class="b">${ic("history")}${t("Show the previous container's logs")}</button></div>`;
    } else if (o.previous) {
      body = logl([
        ["10:41:51.208", "crashy 0.4.1 starting (pid 1)", "d"],
        ["10:41:51.210", "reading config from /etc/crashy/config.yaml"],
        ["10:41:51.211", "WARN  CRASHY_MODE not set, using \"strict\"", "y"],
        ["10:41:51.874", "connecting to db-0.db.lab.svc:5432"],
        ["10:41:52.010", "ERROR open /etc/crashy/config.yaml: no such file or directory", "r", true],
        ["10:41:52.011", "panic: config is required in strict mode", "r", true],
        ["10:41:52.011", ""],
        ["10:41:52.011", "goroutine 1 [running]:", "", true],
        ["10:41:52.012", "main.main()", "", true],
        ["10:41:52.012", "        /src/cmd/crashy/main.go:42 +0x1d8", "", true],
      ]) + `<div class="pg-foot"><span>${ic("history", "sm")} ${t("Previous container: exited with code 1 at 10:41:52 (restart 37)")}</span><span class="flex"></span><span>${t("10 lines")}</span></div>`;
    } else {
      const get = (i, p, code, ms) => [`10:46:${String(10 + i).padStart(2, "0")}.${String(100 + i * 37).slice(-3)}`, `10.42.0.1 - - "GET ${p} HTTP/1.1" <span class="${code >= 500 ? "lg-err" : code >= 400 ? "lg-warn" : "lg-ok"}">${code}</span> ${ms} "kube-probe/1.31"`];
      body = logl([
        ["10:46:08.004", "2026/12/04 10:46:08 [notice] 1#1: signal process started", "d"],
        get(1, "/healthz", 200, 615), get(2, "/", 200, 4821), get(3, "/api/orders?page=2", 200, 1290), get(4, "/favicon.ico", 404, 153),
        get(5, "/healthz", 200, 615), get(6, "/api/orders/48230", 200, 822), get(7, "/api/checkout", 502, 157),
        ["10:46:17.402", '2026/12/04 10:46:17 [error] 29#29: *311 connect() failed (111: Connection refused) while connecting to upstream, upstream: "http://127.0.0.1:9000/api/checkout"', "r", true],
        get(9, "/healthz", 200, 615), get(10, "/", 200, 4821), get(11, "/api/orders?page=3", 200, 1301), get(12, "/healthz", 200, 615), get(13, "/static/app.js", 304, 0),
        get(14, "/api/orders/48231", 200, 818), get(15, "/healthz", 200, 615), get(16, "/api/orders?page=4", 200, 1288), get(17, "/healthz", 200, 615), get(18, "/", 200, 4821),
        get(19, "/api/orders/48232", 200, 820), get(20, "/healthz", 200, 615), get(21, "/api/orders?page=5", 200, 1297), get(22, "/healthz", 200, 615), get(23, "/", 200, 4821), get(24, "/healthz", 200, 615),
      ]) + `<div class="pg-foot"><span>${t("1,000 lines loaded · following")}</span><span class="vsep"></span><span>${t("ANSI colours kept")}</span><span class="flex"></span><span>${t("Lines over 64 KiB are cut, with a note")}</span></div>`;
    }
    return `${logsBar(o)}<div class="pg-region" style="margin-top: 0">${body}</div>`;
  }

  // ---------- Terminal (§8.3): the Terminal of packages/ui on k8s.pods.exec ----------
  function termPage(o = {}) {
    const bar = `<div class="pg-bar"><span class="ctxs">${t("Container")}</span>${sel(o.container ?? "app")}<div class="in${o.cmd ? " val" : ""} mono" style="flex: 1">${ic("window-console")}<span class="t">${o.cmd ?? t("bash if present, else sh")}</span></div>
      ${o.state === "on" ? `<button class="b">${ic("dismiss")}${t("Disconnect")}</button>` : o.state === "deny" ? `<button class="b primary dis" disabled>${ic("play")}${t("Connect")}</button>` : `<button class="b primary">${ic("arrow-clockwise")}${t("Reconnect")}</button>`}</div>`;
    let body;
    if (o.state === "deny") {
      body = o.user === "dan"
        ? `<div class="empty-state">${ic("lock-closed", "es-ic")}<h2 class="pg-title" style="font-size: var(--by-text-subtitle-2-size)">${t("You may not open a terminal here")}</h2><p class="pg-sub" style="white-space: normal; max-width: 520px; text-align: center">${need("k8s.exec", t("viewer"))}</p><button class="b">${ic("copy")}${t("Copy access request")}</button></div>`
        : `<div class="empty-state">${ic("lock-closed", "es-ic")}<h2 class="pg-title" style="font-size: var(--by-text-subtitle-2-size)">${t("exec is not allowed")}</h2><p class="pg-sub" style="white-space: normal; max-width: 560px; text-align: center">${t("The cluster refused: user {u} may not create pods/exec in namespace lab (RBAC). Mightyconsole would let you; the cluster does not.", { u: '<span class="mono">ci-deployer</span>' })}</p><button class="b">${ic("copy")}${t("Copy details")}</button></div>`;
    } else {
      const lines = [
        '<span class="a-g">root@sidecar-demo-7b9c6d5f4-pq8rt</span>:<span class="a-b">/</span># ls /usr/share/nginx/html',
        "50x.html  index.html",
        '<span class="a-g">root@sidecar-demo-7b9c6d5f4-pq8rt</span>:<span class="a-b">/</span># curl -s localhost:9901/ready',
        "LIVE",
        '<span class="a-g">root@sidecar-demo-7b9c6d5f4-pq8rt</span>:<span class="a-b">/</span># env | grep ^APP_',
        "APP_ENV=lab",
        "APP_PORT=80",
        `<span class="a-g">root@sidecar-demo-7b9c6d5f4-pq8rt</span>:<span class="a-b">/</span># ${o.state === "ended" ? "exit" : '<span class="cur"></span>'}`,
        ...(o.state === "ended" ? ["exit"] : []),
      ];
      body = `<div class="term" role="application" aria-label="${t("Terminal, bash in app")}">${lines.map((l) => `<div>${l}</div>`).join("")}</div>
        ${o.state === "ended" ? `<div class="term-end">${ic("info")}<span>${t("Session ended: bash exited with code {c} at 10:52:19.", { c: 0 })}</span></div>` : ""}
        <div class="pg-foot"><span><span class="dot${o.state === "ended" ? " off" : ""}"></span> bash · TTY 132×34 · ${t("resized with the window")}</span><span class="vsep"></span><span>${t("Ctrl+Shift+C / V copy and paste")}</span><span class="flex"></span><span>${t("Recorded in the audit log: pod, container, command; never what is typed")}</span></div>`;
    }
    return `${bar}<div class="pg-region" style="margin-top: 0">${body}</div>`;
  }

  // ---------- Secret (§8.3): values hidden until Reveal, which is an audited read (k8s.secrets.read) ----------
  function secretData(o = {}) {
    const shown = !!o.revealed;
    const can = o.user !== "bob";
    const rows = SECRET_KEYS.map(([k, size, text, hex]) => `<tr><td class="mono"><b>${k}</b></td><td class="muted">${size}</td><td>${shown ? (text ? `<span class="secv">${text}</span>` : `<span class="secv">${hex}</span>`) : '<span class="secv hid">••••••••</span>'}</td><td class="r">${shown ? `<span class="rowacts">${text ? tg(["Text", "Hex"], "Text") : tg(["Text", "Hex"], "Hex")}<button class="b subtle sm">${ic("copy", "sm")}${t("Copy")}</button></span>` : ""}</td></tr>`).join("");
    const reveal = shown
      ? `<button class="b">${ic("eye-off")}${t("Hide values")}</button>`
      : can ? `<button class="b primary">${ic("eye")}${t("Reveal values")}</button>` : offBtn(`${ic("eye")}${t("Reveal values")}`, need("k8s.secrets.read", t("operator")));
    return `<div class="pg-bar"><span class="ro-note">${ic("lock-closed", "sm")}${shown ? t("Revealed at 10:47:03 by you · hidden again when the tab closes") : t("Values are hidden: lists, YAML and Overview never carry them")}</span><span class="flex"></span>${reveal}</div>
      <div class="pg-region" style="margin-top: 0"><div class="tbl-wrap"><table class="mg" aria-label="${t("Keys")}"><thead><tr><th style="width: 22%">${t("Key")}</th><th style="width: 10%">${t("Size")}</th><th>${t("Value")}</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      <div class="pg-foot"><span>${ic("history", "sm")} ${t("Reveal is recorded in the audit log (k8s.secrets.reveal): who, which secret, when; never the values.")}</span></div></div>`;
  }

  // ---------- Apply tab (§8.3): several documents, a dry run first, a result per document ----------
  const APPLY_YAML = `apiVersion: v1
kind: ConfigMap
metadata:
  name: web-config
  namespace: lab
data:
  APP_ENV: lab
  LOG_LEVEL: debug
---
apiVersion: v1
kind: Service
metadata:
  name: web-extra
  namespace: lab
 spec:
  selector:
    app: web
  ports:
    - port: 8080
      targetPort: 80
---
apiVersion: lab.example.com/v1
kind: Widget
metadata:
  name: gamma
  namespace: kube-system
spec:
  size: medium
  colour: violet`;
  function applyPage(o = {}) {
    const src = o.err ? APPLY_YAML : APPLY_YAML.replace("\n spec:", "\nspec:");
    const lines = yl(src).map((l, i) => (o.err && i === 14 ? `<span class="squig">${l}</span>` : l));
    const bar = `<div class="pg-bar"><span class="ctxs">${t("Documents without a namespace go to")}</span>${sel("lab")}<button class="b subtle">${ic("arrow-upload")}${t("Load file…")}</button><span class="flex"></span>
      <button class="b${o.err ? " dis" : ""}">${ic("play")}${t("Dry run")}</button><button class="b primary${o.err || !o.result ? " dis" : ""}">${ic("checkmark")}${t("Apply")}</button></div>`;
    const err = o.err ? `<div style="padding: var(--by-space-stack-sm) var(--by-space-inset-lg) 0">${al("bad", "error-circle", t("Line 15: bad indentation of a mapping entry"), t("Fix the YAML first: nothing is sent while a document does not parse."))}</div>` : "";
    const res = o.result ? `<div class="resl" aria-label="${t("Result per document")}">
        <div>${ic("checkmark-circle", "ok", true)}<span class="mono">ConfigMap lab/web-config</span><span class="muted">${t("configured")}</span><span class="flex"></span><span class="muted">${t("data.LOG_LEVEL changed")}</span></div>
        <div>${ic("add", "info")}<span class="mono">Service lab/web-extra</span><span class="muted">${t("created")}</span></div>
        <div>${ic("error-circle", "bad", true)}<span class="mono">Widget kube-system/gamma</span><span class="ph-bad">${t("error")}</span><span class="flex"></span><span>${t("Forbidden: lab-admin may not create widgets.lab.example.com in kube-system (RBAC)")}</span></div></div>` : "";
    const cls = o.err ? { 14: "err" } : {};
    return `<div class="pg">${head(t("Apply"), "", `${CTX} · ${t("server-side apply as field manager {m}", { m: '<span class="mono">mightyconsole</span>' })} · ${t("{n} documents", { n: 3 })}`, "")}${bar}${err}
      <div class="ed" style="${o.result ? "flex: 0 0 auto; height: 440px" : ""}">${monaco(lines, { cls, cur: o.err ? 14 : -1, tag: "YAML" })}</div>${o.result ? `<div class="sub-bar" style="border-bottom: 0"><span class="sec-t">${t("Applied at 10:49:30 · 2 of 3 documents")}</span><span class="flex"></span><span class="muted">${t("The dry run before it showed the same result")}</span></div>${res}` : ""}</div>`;
  }

  // ---------- States (§3.5 and §8.3) ----------
  function statePage(kind) {
    const es = (icon, title, text, acts) => `<div class="empty-state">${ic(icon, "es-ic")}<h2 class="pg-title" style="font-size: var(--by-text-subtitle-2-size)">${title}</h2><p class="pg-sub" style="white-space: normal; max-width: 580px; text-align: center">${text}</p><div style="display: flex; gap: var(--by-space-inline-md)">${acts}</div></div>`;
    if (kind === "loading") {
      const sk = (w) => `<span class="skel" style="width: ${w}px"></span>`;
      return `<div class="pg">${head(t("Pods"), "", `<span class="mono">v1 · pods</span> · ${t("namespace")} <b>lab</b> · ${CTX}`, "")}<div class="pg-region"><div class="tbl-wrap"><table class="mg"><thead><tr><th style="width: 40px"></th><th>${t("Name")}</th><th>${t("Ready")}</th><th>${t("Status")}</th><th>${t("Restarts")}</th><th>${t("Age")}</th></tr></thead><tbody>${[220, 120, 160, 140, 200, 240].map((w) => `<tr><td></td><td>${sk(w)}</td><td>${sk(28)}</td><td>${sk(70)}</td><td>${sk(20)}</td><td>${sk(44)}</td></tr>`).join("")}</tbody></table></div><div class="pg-foot"><span>${t("Connecting to k3s-lab, then listing pods…")}</span></div></div></div>`;
    }
    const body = {
      tls: es("plug-disconnected", t("Could not connect to k3s-lab"), t("TLS: the API server's certificate for k3s.lab.example is not signed by the kubeconfig's certificate-authority-data (x509: certificate signed by unknown authority)."), `<button class="b primary">${ic("arrow-clockwise")}${t("Retry")}</button><button class="b">${ic("settings")}${t("Edit connection")}</button><button class="b">${ic("copy")}${t("Copy details")}</button>`),
      exec: es("lock-closed", t("prod-eks signs in with a program, and that is off"), t("The kubeconfig's user prod-sso runs {p} to get a token (users[].exec). Exec plugins are off for platform-clusters: they would run that program on Mightyconsole's server.", { p: '<span class="mono">aws</span>' }), `<button class="b primary">${ic("settings")}${t("Edit connection")}</button><button class="b">${ic("copy")}${t("Copy details")}</button>`),
      rbac: es("lock-closed", t("The cluster refused to list Secrets in kube-system"), t("Forbidden: user lab-reader may not list secrets in namespace kube-system (RBAC). Pick another namespace, or ask the cluster's admins for the list verb."), `<button class="b">${ic("copy")}${t("Copy details")}</button>`),
      noperm: es("lock-closed", t("You may not read platform-clusters"), t("Kubernetes tabs need k8s.read on this connection. Nobody gave you a role on it."), `<button class="b">${ic("copy")}${t("Copy access request")}</button>`),
    }[kind];
    const title = kind === "rbac" ? head(t("Secrets"), "", `<span class="mono">v1 · secrets</span> · ${t("namespace")} <b>kube-system</b> · ${CTX}`, "") : "";
    return `<div class="pg">${title}<div class="pg-region"${title ? "" : ' style="border-top: 0"'}>${body}</div></div>`;
  }
  // ---------- Top (OQ 88): kubectl top for the cluster, from metrics.k8s.io, polled; usage now, no history ----------
  const meter = (pct, label) => { const tone = pct >= 90 ? "bad" : pct >= 75 ? "warn" : "ok"; return `<span class="meter" role="meter" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100" aria-label="${at(label)}"><span class="bar"><span class="fill ${tone}" style="width: ${Math.min(pct, 100)}%"></span></span><span class="pct${tone === "ok" ? "" : " ph-" + tone}">${pct}%</span></span>`; };
  function topPage(kind = "on") {
    const title = `${t("Top")} ${kind === "on" ? liveTag() : ""}`;
    const sub = `<span class="mono">metrics.k8s.io/v1beta1</span> · ${t("usage now, refreshed every 15 s, no history")} · ${t("all namespaces")} · ${CTX}`;
    const acts = `${kind === "on" ? `<button class="b subtle">${ic("pause")}${t("Pause")}</button>` : ""}<button class="b subtle">${ic("arrow-clockwise")}${t("Refresh")}</button><button class="b ib" aria-label="${t("More")}">${ic("more-horizontal")}</button>`;
    if (kind === "none") {
      return `<div class="pg">${head(t("Top"), "", sub, acts)}<div class="pg-region"><div class="empty-state">${ic("plug-disconnected", "es-ic")}<h2 class="pg-title" style="font-size: var(--by-text-subtitle-2-size)">${t("The Metrics API did not answer")}</h2><p class="pg-sub" style="white-space: normal; max-width: 600px; text-align: center">${t("metrics.k8s.io/v1beta1 is registered, but its service kube-system/metrics-server has no ready endpoints (503 Service Unavailable). Top reads CPU and memory from metrics-server; k3s ships it.")}</p><div style="display: flex; gap: var(--by-space-inline-md)"><button class="b primary">${ic("arrow-clockwise")}${t("Retry")}</button><button class="b">${ic("open")}${t("Open metrics-server")}</button><button class="b">${ic("copy")}${t("Copy details")}</button></div></div></div></div>`;
    }
    const tile = (label, value, of, pct, extra = "") => `<div class="tile"><span class="l">${label}</span><span class="v">${value}<span class="of"> ${of}</span></span>${pct === null ? extra : meter(pct, label)}</div>`;
    const tiles = `<div class="tiles">${tile(t("CPU"), nf(1.12, 2), t("of {n} cores", { n: 4 }), 28)}${tile(t("Memory"), "3.10 GiB", t("of {n}", { n: "7.75 GiB" }), 40)}${tile(t("Pods"), "14", t("of {n}", { n: 110 }), 13)}${tile(t("Near a limit"), "1", t("pod over 90%"), null, `<span class="muted">${t("{p}: memory {n}% of its limit", { p: '<span class="mono">db-0</span>', n: 92 })}</span>`)}</div>`;
    const nodes = `<div class="tsec"><h4>${t("Nodes")} <span class="n">1</span></h4><table class="tbl tight" aria-label="${t("Nodes")}"><thead><tr><th>${t("Name")}</th><th>${t("Status")}</th><th class="sorted">CPU</th><th>${t("CPU of allocatable")}</th><th>${t("Memory")}</th><th>${t("Memory of allocatable")}</th><th>${t("Pods")}</th></tr></thead><tbody>
      <tr><td>${lnk('<span class="mono">k3s-server</span>')}</td><td>${phase("Ready", "ok")}</td><td class="mono">1120m</td><td>${meter(28, "CPU")}</td><td class="mono">3.10 GiB</td><td>${meter(40, t("Memory"))}</td><td>14 / 110</td></tr></tbody></table></div>`;
    const rows = TOP_PODS.map(([pod, ns, cpu, cl, mem, ml]) => {
      const none = `<span class="muted">${t("no limit")}</span>`;
      if (cpu === null) return `<tr><td>${lnk(`<span class="mono">${pod}</span>`)}</td><td class="muted">${ns}</td><td colspan="4" class="muted">${t("No sample: the container is restarting ({s})", { s: phase("CrashLoopBackOff", "bad") })}</td></tr>`;
      return `<tr><td>${lnk(`<span class="mono">${pod}</span>`)}</td><td class="muted">${ns}</td><td class="mono">${cpu}m</td><td>${cl ? meter(Math.round((cpu / cl) * 100), "CPU") : none}</td><td class="mono">${mem}Mi</td><td>${ml ? meter(Math.round((mem / ml) * 100), t("Memory")) : none}</td></tr>`;
    }).join("");
    const pods = `<div class="tsec grow"><h4>${t("Pods")} <span class="n">12</span><span class="flex"></span><span class="muted" style="font-weight: var(--by-font-weight-regular)">${t("Completed pods have no usage and are left out")}</span></h4><div class="tbl-wrap"><table class="tbl tight" aria-label="${t("Pods")}"><thead><tr><th>${t("Name")}</th><th>${t("Namespace")}</th><th class="sorted">CPU ${ic("arrow-down", "sm")}</th><th>${t("CPU of limit")}</th><th>${t("Memory")}</th><th>${t("Memory of limit")}</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
    const bar = `<div class="pg-bar"><div class="in" style="width: 240px">${ic("search")}<span class="t">${t("Search by name")}</span></div><div style="width: 200px">${sel(t("All namespaces"))}</div>${check(t("Containers"), false)}<span class="flex"></span><span class="muted">${t("Sampled at {a} · next in {n} s", { a: "10:52:15", n: 9 })}</span></div>`;
    return `<div class="pg">${head(title, "", sub, acts)}${bar}<div class="pg-region top">${tiles}${nodes}${pods}</div></div>`;
  }

  // An object tab: head, view tabs, then the view's bar and body.
  function objPage(obj, view, o = {}) {
    const kind = obj === "web" ? "deploy" : ["secret", "svc", "ing", "node"].includes(obj) ? obj : "pod";
    const OV = { web: () => overviewDeploy(o), svc: overviewSvc, ing: overviewIng, node: overviewNode };
    let inner;
    if (view === "Overview") inner = `<div class="pg-region">${(OV[obj] ?? overviewPod)()}</div>`;
    else if (view === "YAML") { const y = yamlView(o.yaml ?? "read", o); inner = `${y.bar}${y.notice}<div class="pg-region" style="margin-top: 0; border-top: 0">${y.body}</div>`; }
    else if (view === "Events") inner = `<div class="pg-region">${eventsTable()}</div>`;
    else if (view === "Logs") inner = logsPage(o);
    else if (view === "Terminal") inner = termPage(o);
    else inner = secretData(o);
    return `<div class="pg">${objHead(obj, o.user)}${stabs(kind, view, obj === "crashy" ? 5 : obj === "web" ? 2 : 0)}${inner}</div>`;
  }

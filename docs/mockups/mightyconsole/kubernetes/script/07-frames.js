  // ---------- Frames ----------
  const SCREENS = [];
  const add = (part, id, title, html, notes) => SCREENS.push({ part, id, title, html, notes });
  const list = (kind, o = {}, f = {}) => frame({ tab: kind, page: listPage(kind, { user: f.user, ...o }), ...f });
  const TAB_OF = { web: "web", secret: "secret", crashy: "crashy", svc: "svc", ing: "ing", node: "node" };
  const SEL_OF = { web: "deploy", secret: "secrets", svc: "svc", ing: "ing", node: "nodes" };
  const obj = (o, view, opts = {}, f = {}) => frame({ tab: TAB_OF[o] ?? "sidecar", page: objPage(o, view, { user: f.user, ...opts }), paneOpts: { sel: SEL_OF[o] ?? "pods" }, ...f });

  // 1 Connect
  add("connect", "p-sheet", "Add a connection · a pasted kubeconfig lists its contexts (exec plugins off)",
    () => frame({ page: listPage("pods", {}), overlay: profileSheet() }),
    [["Profile", "<p>§8.1: one kubeconfig per profile, kept as a secret on the server. <code>k8s.kubeconfig.inspect</code> parses it without connecting and lists each context with its cluster, server, user, namespace and how it signs in.</p>"],
     ["Editor", "<p>Monaco (YAML), as every editor in the tool (Uy Son, 2026-12-05; OQ 86): paste, type or <i>Upload file…</i>, then edit in place. Inspect runs as you type (debounced) and the contexts below follow. Credential values (<code>*-data</code>, <code>token</code>, <code>password</code>) are masked by a decoration until <i>Show credentials</i>; the text itself is unchanged.</p>"],
     ["Exec plugin", "<p>prod-eks signs in by running <code>aws</code>. With <i>Allow exec plugins</i> off (the default, OQ 7), the row says connecting will fail and names the program; the profile still saves.</p>"],
     ["Reached from", "<p>Drawn as the connection tree's field (DOC-29, TSK-210, not merged yet). Until DOC-29 lands it is the DOC-23 route Select; OQ 70.</p>"]]);
  add("connect", "p-edit", "Edit a saved connection · the kubeconfig is write-only: Replace or Remove",
    () => frame({ page: listPage("pods", {}), overlay: profileSheet({ edit: true }) }),
    [["Write-only", "<p>DOC-21 §3 and DOC-25 §3.4: a saved secret is never sent back to the browser, so the form shows <i>Set</i> with Replace… and Remove. Replace opens the same Monaco editor, empty, with Upload file….</p>"],
     ["Contexts", "<p>The list comes from inspecting the saved kubeconfig on the server (names, servers, users, how each signs in; no credential), so ticks and the default stay editable.</p>"],
     ["Open question", "<p>Editing the saved kubeconfig in place would need the server to send it with credentials replaced by placeholders and merge them back on save. That changes DOC-25's write-only rule, so it is OQ 87 for Uy Son.</p>"]]);
  add("connect", "p-exec", "Add a connection · Allow exec plugins turned on",
    () => frame({ page: listPage("pods", {}), overlay: profileSheet({ exec: true }) }),
    [["Warning", "<p>Turning the switch on names the program and where it runs. The program is looked up on Mightyconsole's server, not in the browser.</p>"]]);
  add("connect", "p-tree", "The tree · a profile with three contexts, k3s-lab connected, namespace lab",
    () => list("pods", {}),
    [["Tree", "<p>§8.2: the profile row carries the mark; each context is a child with its own dot (connected, not connected, failed). Under a connected context: the namespace Select, then Workloads, Network, Config, Storage, Cluster, Custom resources.</p>"],
     ["No counts", "<p>The groups carry no counts: discovery does not give them, and listing every kind to count it would be a request per kind. OQ 71.</p>"],
     ["prod-eks", "<p>Failed with a lock: its exec plugin is off. Opening it shows the reason (States).</p>"]]);

  // 2 Lists
  add("lists", "l-pods", "Pods in lab · live, a row the watch just changed flashes, three selected",
    () => list("pods", { sel: ["web-6d8f9c7b5-2xkqp", "web-6d8f9c7b5-7hzlm", "web-6d8f9c7b5-q9wtn"], flash: "crashy-5c7d9f8b6-lmn4x" }),
    [["Columns", "<p>The server's printer columns (Table API), the same as <code>kubectl get pods</code>: Name, Ready, Status, Restarts, Age. Wide adds the columns kubectl shows with <code>-o wide</code> (OQ 72).</p>"],
     ["Live", "<p><code>k8s.resources.watch</code> keeps the rows current; crashy's row flashes because its restart count changed (no flash with reduced motion).</p>"],
     ["Selection", "<p>Checkboxes select; Delete… acts on the selection (Delete, below).</p>"]]);
  add("lists", "l-selectors", "Pods · a label selector, the Wide columns",
    () => list("pods", { label: "app=web", wide: true }),
    [["Selectors", "<p>Label and field selectors go to the server with the list and the watch; the name search filters the loaded rows in the browser.</p>"]]);
  add("lists", "l-all", "Deployments in all namespaces · Namespace column, row menu, Resynced",
    () => list("deploys", { ns: "*", hover: "web", menu: "web", resync: true }, { paneOpts: { sel: "deploy", ns: "*" } }),
    [["All namespaces", "<p>The namespace Select's first item. The Namespace column comes first.</p>"],
     ["Resynced", "<p>After a 410 Gone the server lists again and sends one RESYNC with every row; the note says so and can be dismissed.</p>"],
     ["Row menu", "<p>Open, Open YAML, Scale…, Restart…, Copy name, Delete… — the actions of §8.4 the kind allows.</p>"]]);
  add("lists", "l-crd", "A custom resource · Widgets of lab.example.com, pinned, with their printer columns",
    () => list("widgets", {}, { paneOpts: { sel: "widgets", crd: true } }),
    [["Discovery", "<p>Custom resources come from discovery, grouped by API group; pinned ones (<code>extras.pinnedResources</code>) come first with a star. Columns from the CRD's <code>additionalPrinterColumns</code>.</p>"]]);

  // 3 Object
  add("object", "o-deploy", "Deployment web · Overview",
    () => obj("web", "Overview"),
    [["Overview", "<p>§8.3: replicas desired, ready, updated, available; strategy; selector; metadata with labels and annotations as tags; conditions; its pods (links).</p>"],
     ["Actions", "<p>Scale…, Restart…, Delete… in the header, as Docker's container tab puts its own.</p>"]]);
  add("object", "o-pod", "Pod sidecar-demo · Overview with two containers",
    () => obj("sidecar", "Overview"),
    [["Pod", "<p>Containers with image, state, ready, restarts and ports, each with Logs and Terminal; node, IPs, QoS; the owner reference links to its ReplicaSet.</p>"]]);
  add("object", "o-svc", "Service web · Overview with its ports and endpoints",
    () => obj("svc", "Overview", {}, { tabs: ["pods", "ing", "svc"] }),
    [["Service", "<p>§8.3: type, cluster IP, ports, selector, endpoints. The endpoints come from the Service's EndpointSlices (<code>kubernetes.io/service-name</code>), each with its pod and node as links.</p>"],
     ["Routed from", "<p>Not in §8.3: the Ingresses whose rules name this Service, found in the Ingress list the context already loads. OQ 85, decided: drawn as is.</p>"],
     ["Show on the map", "<p>Opens the namespace's map with this Service selected (section 4, OQ 84).</p>"]]);
  add("object", "o-ing", "Ingress web · Overview with two rules, one with no endpoints",
    () => obj("ing", "Overview", {}, { tabs: ["pods", "svc", "ing"] }),
    [["Rules", "<p>§8.3: host, path, path type and backend per rule; the backend links to its Service. The Endpoints column counts the ready addresses behind it, so <code>/api</code> shows at once that report-api's selector matches no pod.</p>"],
     ["Ingress", "<p>Class, the address the controller published (<code>status.loadBalancer</code>), default backend, TLS hosts with their Secret as a link. Ingresses have no conditions, so no Conditions block.</p>"]]);
  add("object", "o-node", "Node k3s-server · Overview: capacity, conditions, taints",
    () => obj("node", "Overview", {}, { tabs: ["pods", "node"] }),
    [["Node", "<p>§8.3: capacity and allocatable, conditions, taints; with roles (from the <code>node-role.kubernetes.io/*</code> labels), addresses, pod CIDR, kubelet, OS, kernel and container runtime from <code>status.nodeInfo</code>.</p>"],
     ["Conditions", "<p>For MemoryPressure, DiskPressure and PIDPressure, False is the healthy value and is green.</p>"],
     ["Pods", "<p>Not in §8.3: the count of pods on the node (a list with <code>spec.nodeName=k3s-server</code>), linking to Pods with that field selector. OQ 85, decided: drawn as is.</p>"],
     ["Actions", "<p>Delete asks for the typed name (§8.4). Cordon and drain come later, so they are not drawn.</p>"]]);
  add("object", "o-yaml", "YAML · read only, without managedFields",
    () => obj("web", "YAML"),
    [["YAML", "<p>Monaco (YAML) of the live object; the server sends JSON, the browser prints YAML. It follows the live object until Edit.</p>"]]);
  add("object", "o-events", "Events of crashy's pod",
    () => obj("crashy", "Events"),
    [["Events", "<p><code>k8s.events.forObject</code>: type, reason, message, count, first and last seen.</p>"]]);

  // 4 Map
  add("map", "m-map", "Map of lab · Service web selected: the path from the Ingress rule through the Service to the three pods of web is lit",
    () => frame({ tab: "map", page: mapPage(), paneOpts: { sel: "map" }, tabs: ["pods", "map"] }),
    [["What it is", "<p>OQ 84, decided by Uy Son on 2026-12-05: built in TSK-82. One tab per namespace, <code>k8s.map { namespace }</code>, opened from the tree's <i>Map of lab</i>, a Service's or Ingress's <i>Show on the map</i>, and the palette. GraphView, four columns left to right: Ingresses, Services, workloads with their pods, nodes. Redrawn five times the same day; Uy Son asked to keep the first drawing's columns, make them prettier, and leave node numbers off the map (they are on Top and the node's Overview).</p>"],
     ["Boxes", "<p>An Ingress lists its rules. A workload is a box (owner references; a ReplicaSet folds into its Deployment unless <i>ReplicaSets</i> is ticked) with its kind and ready count, its pods as rows: status dot, name, phase · ready · age; crashy shows CrashLoopBackOff and its restarts (↻ 37). A node is a box with its name and readiness only.</p>"],
     ["Edges", "<p>Solid: an Ingress rule to its Service, a Service to the pods its EndpointSlices name (out to a bus, then into each pod). Dashed: a pod to the node it runs on (<code>spec.nodeName</code>). A Service whose selector matches nothing ends in ∅.</p>"],
     ["Selection", "<p>Clicking a Service, Ingress, workload or pod lights its path as a beam, with particles running along it (none with reduced motion; they do not show request rates), and dims the rest. The side pane traces how traffic reaches it, with Open and Open YAML. Double-click or Enter opens it; arrow keys move along the edges.</p>"],
     ["Data", "<p>No new RPC: the browser joins the lists the tab watches (Ingresses, Services, EndpointSlices, pods, nodes). Above 300 objects it asks to narrow with the search or a label selector. HTML boxes over SVG edges, as GraphView draws.</p>"]]);
  add("map", "m-map-many", "Map of shop on staging-east · three nodes, config and storage, network policies, folded pods; node ip-10-20-3-52 (NotReady) selected",
    () => frame({ tab: "mapshop", page: mapManyPage(), paneOpts: { sel: "map", ns: "shop", ctx: "staging-east" }, tabs: ["pods", "map", "mapshop"], ctx: "staging-east" }),
    [["What it shows", "<p>The same tab on a bigger namespace: 61 objects on a cluster with three nodes. The zoom is at 85% so the whole namespace fits; the boxes keep their size, the stage scales. With more layers than the toolbar holds, its checkboxes become one <i>Show: 3 of 5</i> menu (Nodes, Config and storage, Network policies, ReplicaSets, Completed pods).</p>"],
     ["Many pods", "<p>A workload shows at most two pod rows, the ones that need a look first (not ready, Pending, failing), then one folded row: <i>+4 more pods · Running</i>. Clicking it unfolds the workload. A DaemonSet or a workload whose pods are all alike folds to one row. Each pod row names its node, so the map needs no edge to say where a pod runs. Completed pods stay hidden: the CronJob says when its last Job ran.</p>"],
     ["Several nodes", "<p>Nodes are stacked in the last column, with their name and readiness only. Above 40 pods the dashed runs-on edges are drawn only for what is selected. Here the NotReady node is selected: its four pods are lit and joined to it, and the side pane says why it is NotReady and lists its pods of <i>shop</i>.</p>"],
     ["Other resources", "<p><i>Config and storage</i> (ticked by default, under the Services) shows the ConfigMaps, Secrets and PersistentVolumeClaims the pods use, with dotted edges to the workload or the pod that mounts them (from the pod spec's volumes, envFrom and env). A HorizontalPodAutoscaler is a chip on its workload's title (<i>HPA 3–10</i>). A CronJob is a box with its schedule. <i>Network policies</i> (ticked by default) lists the NetworkPolicies under config and storage; a shield chip on each workload counts the policies that select its pods (m-map-policy shows one selected). A Secret on the map shows only its name and type, never a value.</p>"],
     ["Data", "<p>Adds ConfigMaps, Secrets (metadata only, as the Secrets list), PersistentVolumeClaims, HorizontalPodAutoscalers, CronJobs and Jobs to the lists the tab watches while <i>Config and storage</i> is ticked, and NetworkPolicies while <i>Network policies</i> is ticked. No new RPC.</p>"]]);
  add("map", "m-map-policy", "Map of shop · zoom 100%, panned, with the minimap; NetworkPolicy allow-api-to-postgres selected: who may reach postgres, and who is blocked",
    () => frame({ tab: "mapshop", page: mapManyPage({ policy: "in" }), paneOpts: { sel: "map", ns: "shop", ctx: "staging-east" }, tabs: ["pods", "map", "mapshop"], ctx: "staging-east" }),
    [["Minimap", "<p>When the map is larger than the view, a minimap shows the whole namespace in small at the bottom right, above the dock, with the view as a frame: drag the frame or click in the minimap to pan; the wheel zooms; <i>Fit</i> zooms out until everything shows and hides the minimap. The selected object and what it names keep their colour in the minimap.</p>"],
     ["A policy selected", "<p>Selecting a NetworkPolicy lights the pods it applies to (its <code>podSelector</code>: postgres) and draws who it lets in as green arrows with the port (api and orders-worker on TCP 5432); everything else dims. The side pane lists both and says what refuses the rest (<code>default-deny-ingress</code>). Sources in another namespace (<code>namespaceSelector</code>) or an <code>ipBlock</code> are listed in the pane, not drawn. Egress rules: m-map-egress.</p>"],
     ["Blocked edges", "<p>Red dashed edges with a ✕ come from the workloads of the namespace that may not reach the selected pods: storefront and node-exporter have no rule letting them into postgres. They keep their colour with a dashed red border; the pane lists them under <i>Blocked</i>. Drawn only from workloads of the namespace; sources outside it are refused too, as the pane says. A CronJob's pods count once they run.</p>"],
     ["What it is not", "<p>The map reads the policies; it does not test traffic and does not know whether the cluster's network plugin enforces NetworkPolicy (flannel alone does not). The pane says <i>as written</i>, not <i>as enforced</i>.</p>"]]);
  add("map", "m-map-egress", "Map of shop · NetworkPolicy api-egress selected: where api may go out, and the edges it blocks",
    () => frame({ tab: "mapshop", page: mapManyPage({ policy: "out" }), paneOpts: { sel: "map", ns: "shop", ctx: "staging-east" }, tabs: ["pods", "map", "mapshop"], ctx: "staging-east" }),
    [["Egress", "<p>An Egress policy is drawn from the pods it applies to outward: api is lit, a green arrow goes to each destination it lets out, with the port. Destinations in the namespace are the workloads (postgres, TCP 5432); destinations outside it get boxes in an <i>Outside shop</i> group under the nodes: a namespace and pod selector (kube-dns in kube-system, UDP and TCP 53) or an <code>ipBlock</code> (203.0.113.0/24, TCP 443, with its <code>except</code> ranges in the pane).</p>"],
     ["Blocked edges", "<p>A red dashed edge with a ✕ marks a Service of the namespace the selected pods may not reach: here storefront (TCP 8080) and node-exporter (TCP 9100), which api-egress does not list. They are drawn only to Services of the namespace, the destinations a pod could name; everything else not listed is refused too, and the pane says so. The blocked workloads keep their colour with a dashed red border; the rest dims.</p>"],
     ["How blocked is worked out", "<p>From the policies alone, as Kubernetes defines them: traffic from A to B on a port is allowed when A has no Egress policy or one of its Egress rules allows B on that port, and B has no Ingress policy or one of its Ingress rules allows A. An Ingress policy draws its blocked edges the same way, into the pods it applies to (m-map-policy). As written, not as enforced: the map does not test traffic.</p>"]]);

  // 5 Top
  add("top", "t-top", "Top of k3s-lab · nodes and pods by CPU, one pod near its memory limit",
    () => frame({ tab: "top", page: topPage(), paneOpts: { sel: "top" }, tabs: ["pods", "map", "top"] }),
    [["What it is", "<p><code>kubectl top</code> in a tab (Uy Son, 2026-12-05; OQ 88): <code>k8s.top { namespace }</code>, opened from the tree's <i>Top</i> under the context and the palette. All namespaces by default; the Select narrows the pods.</p>"],
     ["Data", "<p>NodeMetrics and PodMetrics of <code>metrics.k8s.io/v1beta1</code>, joined with the nodes' allocatable and the pods' limits from the lists the context already loads. The Metrics API has no watch, so the tab polls every 15 s (metrics-server's window) while it is visible, and Pause stops it.</p>"],
     ["Numbers", "<p>CPU in millicores and memory in MiB, as kubectl. The meters compare a pod with its limit (amber from 75%, red from 90%); a pod without a limit says so instead of a meter. Containers splits each pod by container.</p>"],
     ["Not here", "<p>No history and no charts: metrics charts stay later (§8.4, DOC-20). Usage only, no requests or cost.</p>"]]);
  add("top", "t-none", "Top · the Metrics API does not answer (metrics-server has no ready pod)",
    () => frame({ tab: "top", page: topPage("none"), paneOpts: { sel: "top" }, tabs: ["pods", "map", "top"] }),
    [["Error", "<p>The aggregated API answers 503 when metrics-server is down; when <code>metrics.k8s.io</code> is not registered at all, the text says to install metrics-server. Open metrics-server opens its Deployment.</p>"]]);

  // 6 Edit and apply
  add("apply", "y-edit", "YAML · editing (replicas 5, image nginx:1.27.3)",
    () => obj("web", "YAML", { yaml: "edit" }),
    [["Edit", "<p>Edit makes the editor writable. Dry run and review… sends a server-side apply with <code>dryRun</code>.</p>"]]);
  add("apply", "y-diff", "YAML · the dry run's diff, then Apply",
    () => obj("web", "YAML", { yaml: "diff" }),
    [["Diff", "<p>Monaco's diff editor: live on the left, the dry run's result on the right. Fields the server always changes are left out (OQ 73).</p>"]]);
  add("apply", "y-conflict", "YAML · a field-manager conflict, with Force",
    () => obj("web", "YAML", { yaml: "conflict" }),
    [["Conflict", "<p>The apply names the managers that own the fields. Force takes them over (<code>force: true</code>); Apply stays off until a choice is made.</p>"]]);
  add("apply", "a-error", "Apply tab · several documents, a parse error marked before any call",
    () => frame({ tab: "apply", page: applyPage({ err: true }), tabs: ["pods", "web", "apply"] }),
    [["Apply tab", "<p>An empty YAML editor opened from the context's menu or the palette (<code>k8s.apply</code>). Documents are parsed in the browser (<code>yaml</code>); a document that does not parse is marked and nothing is sent.</p>"]]);
  add("apply", "a-result", "Apply tab · a result per document",
    () => frame({ tab: "apply", page: applyPage({ result: true }), tabs: ["pods", "web", "apply"] }),
    [["Result", "<p>Created, configured, unchanged or an error per document. Apply is off until a dry run has run on the current text.</p>"]]);

  // 5 Actions
  add("actions", "x-scale", "Scale web · a popover with the replicas",
    () => obj("web", "Overview", {}, { overlay: scalePop() }),
    [["Scale", "<p>§8.4: a NumberInput, Write, runs at once (no confirmation) and shows a Toast.</p>"]]);
  add("actions", "x-scaled", "Scale web · done: 5 desired, the new pods starting, a Toast",
    () => obj("web", "Overview", { scaled: true }, { overlay: toast(t("Scaled web to 5 replicas")) }),
    [["After", "<p>The watch brings the new pods in as they start.</p>"]]);
  add("actions", "x-restart", "Restart web · a plain confirmation",
    () => obj("web", "Overview", {}, { overlay: restartDlg() }),
    [["Restart", "<p>Write, confirmed with a plain dialog (§8.4). The dialog follows the Byterygon rule of TSK-206: header, body divider, footer on the canvas.</p>"]]);
  add("actions", "x-delete", "Delete 3 pods · the destroy confirmation with the propagation",
    () => list("pods", { sel: ["web-6d8f9c7b5-2xkqp", "web-6d8f9c7b5-7hzlm", "web-6d8f9c7b5-q9wtn"] }, { overlay: deleteDlg() }),
    [["Delete", "<p>Destructive: the confirmation of DOC-25 names the tool, profile, context, server, user and the objects. Background by default; Foreground and Orphan selectable.</p>"]]);
  add("actions", "x-delete-ns", "Delete namespace lab · the typed name",
    () => list("pods", {}, { overlay: deleteDlg({ ns: true }) }),
    [["Typed name", "<p>Namespaces, PersistentVolumes and claims, CRDs and nodes also ask to type the name.</p>"]]);

  // 6 Pods: logs and terminal
  add("pod", "g-logs", "Logs of sidecar-demo · container app, following",
    () => obj("sidecar", "Logs"),
    [["LogViewer", "<p>The LogViewer of <code>packages/ui</code> (built for Docker). Differences from Docker's: a container Select instead of stdout/stderr, Previous, and tail 100, 1,000, 10,000, all.</p>"]]);
  add("pod", "g-previous", "Logs of crashy · the previous container",
    () => obj("crashy", "Logs", { previous: true }),
    [["Previous", "<p>The logs of the container that crashed before this restart, with how it ended. Without one: \"No previous container\".</p>"]]);
  add("pod", "g-waiting", "Logs of crashy · the container is not running yet",
    () => obj("crashy", "Logs", { waiting: true }),
    [["Waiting", "<p>Retries every 2 s and starts as soon as the container runs; a button goes to the previous container's logs.</p>"]]);
  add("pod", "g-term", "Terminal in sidecar-demo · container app",
    () => obj("sidecar", "Terminal", { state: "on" }),
    [["Terminal", "<p>The Terminal of <code>packages/ui</code> on <code>k8s.pods.exec</code>: container Select and Command (bash if present, else sh); no user or working directory, which exec does not have. Resizes with the window.</p>"]]);
  add("pod", "g-ended", "Terminal · the session ended with its exit code",
    () => obj("sidecar", "Terminal", { state: "ended" }),
    [["Ended", "<p>The exit code and Reconnect.</p>"]]);
  add("pod", "g-forbidden", "Terminal · the cluster refuses exec (RBAC)",
    () => obj("sidecar", "Terminal", { state: "deny" }),
    [["Forbidden", "<p>The refusal of the cluster, worded apart from a refusal of Mightyconsole (Roles below).</p>"]]);

  // 7 Secrets
  add("secrets", "s-hidden", "Secret db-credentials · values hidden",
    () => obj("secret", "Data"),
    [["Hidden", "<p>Key names and sizes only: list and get redact <code>data</code> and <code>stringData</code> on the server.</p>"]]);
  add("secrets", "s-revealed", "Secret db-credentials · revealed: text and hex",
    () => obj("secret", "Data", { revealed: true }),
    [["Reveal", "<p><code>k8s.secrets.reveal</code> (<code>k8s.secrets.read</code>, admins by default) decodes the base64; text when it is UTF-8, hex otherwise. It is a sensitive read: recorded in the audit log.</p>"]]);

  // 8 Roles and states
  add("states", "r-viewer", "Dan, viewer · Scale, Restart, Delete and Edit off with the reason",
    () => obj("web", "Overview", {}, { user: "dan" }),
    [["Viewer", "<p>k8s.read only. Each button names the permission it needs on hover (k8s.write, k8s.destroy).</p>"]]);
  add("states", "r-noexec", "Dan, viewer · no k8s.exec",
    () => obj("sidecar", "Terminal", { state: "deny" }, { user: "dan" }),
    [["Mightyconsole refuses", "<p>Before any call to the cluster: Dan has no k8s.exec.</p>"]]);
  add("states", "r-noreveal", "Bob, operator · Reveal off without k8s.secrets.read",
    () => obj("secret", "Data", {}, { user: "bob" }),
    [["Operator", "<p>Reads, writes and execs, but does not reveal secrets or delete.</p>"]]);
  add("states", "st-loading", "States · connecting and listing", () => frame({ page: statePage("loading") }),
    [["Loading", "<p>Skeleton rows while <code>k8s.connect</code> and the first list run.</p>"]]);
  add("states", "st-tls", "States · the API server's certificate is not trusted", () => frame({ page: statePage("tls"), state: "Disconnected", paneOpts: { state: "err" } }),
    [["Connect error", "<p>The error kube-rs gives, in words, with Retry and Edit connection.</p>"]]);
  add("states", "st-exec", "States · prod-eks needs an exec plugin that is off", () => frame({ tab: "prod", page: statePage("exec"), state: "Disconnected", ctx: "prod-eks", paneOpts: { state: "exec" } }),
    [["Exec plugin", "<p>Acceptance: \"an exec plugin is refused with the program named while the profile switch is off\".</p>"]]);
  add("states", "st-rbac", "States · the cluster refuses to list (Forbidden)", () => frame({ page: statePage("rbac"), paneOpts: { sel: "secrets", ns: "kube-system" } }),
    [["Forbidden", "<p>The verb and resource RBAC denied, and the user the cluster saw.</p>"]]);
  add("states", "st-noperm", "States · no k8s.read on the profile (Finn)", () => frame({ user: "finn", page: statePage("noperm"), state: "Disconnected", paneOpts: { state: "off" } }),
    [["No permission", "<p>As other tools: the refusal with Copy access request.</p>"]]);

  // ---------- Review sheet ----------
  const PARTS = [
    ["connect", "1 · Connect", "A kubeconfig per profile, a context per connection"],
    ["lists", "2 · Resource lists", "kubectl's columns for every kind, live through the watch"],
    ["object", "3 · Object tab", "Overview, YAML and Events of one object"],
    ["map", "4 · Map", "How traffic reaches the pods of a namespace, and where they run"],
    ["top", "5 · Top", "CPU and memory of the cluster's nodes and pods, as kubectl top"],
    ["apply", "6 · Edit and apply", "Server-side apply, always after a dry run"],
    ["actions", "7 · Scale, restart, delete", "Write actions run at once; destructive ones are confirmed"],
    ["pod", "8 · Logs and terminal", "The LogViewer and the Terminal of packages/ui on a pod"],
    ["secrets", "9 · Secrets", "Hidden until revealed, and the reveal is audited"],
    ["states", "10 · Roles and states", "What a viewer and an operator see; loading, errors, refusals"],
  ];
  const params = new URLSearchParams(location.search);
  const read = (k, d) => { try { return localStorage.getItem("tsk82k8s-" + k) ?? d; } catch { return d; } };
  const write = (k, v) => { try { localStorage.setItem("tsk82k8s-" + k, v); } catch { /* storage off */ } };
  const state = { theme: params.get("theme") ?? read("theme", "auto"), density: params.get("density") ?? read("density", "comfortable"), lang: params.get("lang") ?? read("lang", "en") };
  const solo = params.get("solo");

  function render() {
    LANG = state.lang === "vi" ? "vi" : "en";
    MISSING.clear();
    const host = document.getElementById("parts");
    host.innerHTML = PARTS.map(([k, eyebrow, lead]) => {
      const items = SCREENS.filter((s) => s.part === k && (!solo || s.id === solo));
      if (solo && !items.length) return "";
      return `<section class="part${solo ? " solo-host" : ""}" id="part-${k}">${solo ? "" : `<div class="part-head"><p class="eyebrow">${eyebrow}</p><h2 class="s">${lead}</h2></div>`}
        ${items.map((s) => `<figure class="screen${solo ? " solo-host" : ""}" id="${s.id}">${solo ? "" : `<figcaption class="screen-head"><h3 class="s">${s.title}</h3><code>?solo=${s.id}</code></figcaption>`}<div class="frame-wrap"><div class="frame-scale">${s.html()}</div></div>${solo ? "" : `<div class="notes">${s.notes.map(([h, b]) => `<div><h4>${h}</h4>${b}</div>`).join("")}</div>`}</figure>`).join("")}</section>`;
    }).join("");
    if (solo) document.querySelectorAll(".sheet > section.part.solo-host").forEach((e) => (e.style.display = "block"));
    document.getElementById("toc").innerHTML = PARTS.map(([k, eyebrow]) => `<a href="#part-${k}">${eyebrow}</a>`).join("") + '<a href="#questions">Open questions</a>';
    // Self-check for the translation: every string a frame drew in Vietnamese has an entry.
    if (LANG === "vi" && MISSING.size) console.warn("kubernetes mockup: no Vietnamese for", JSON.stringify([...MISSING]));
    apply();
  }
  const mq = matchMedia("(prefers-color-scheme: dark)");
  function resolvedTheme() {
    if (state.theme !== "auto") return state.theme;
    const root = document.documentElement.getAttribute("data-theme");
    return root === "dark" || root === "light" ? root : mq.matches ? "dark" : "light";
  }
  function apply() {
    const theme = resolvedTheme();
    document.querySelectorAll("[data-frame]").forEach((f) => {
      f.setAttribute("data-theme", theme);
      f.setAttribute("data-density", state.density);
      f.querySelectorAll("[data-theme-label]").forEach((e) => (e.textContent = t(theme === "dark" ? "Dark" : "Light")));
      f.querySelectorAll("[data-density-label]").forEach((e) => (e.textContent = t(state.density === "compact" ? "Compact" : "Comfortable")));
    });
    document.querySelectorAll(".seg").forEach((seg) => seg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(state[seg.dataset.ctl] === b.dataset.v))));
    fit();
  }
  function fit() {
    document.querySelectorAll(".frame-wrap").forEach((w) => {
      const s = solo ? 1 : Math.min(1, w.clientWidth / 1440);
      w.firstElementChild.style.transform = `scale(${s})`;
      w.style.height = 900 * s + "px";
    });
  }
  document.querySelectorAll(".seg").forEach((seg) => seg.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    state[seg.dataset.ctl] = b.dataset.v;
    write(seg.dataset.ctl, b.dataset.v);
    if (seg.dataset.ctl === "lang") render(); else apply();
  }));

  if (solo) document.body.classList.add("solo");
  mq.addEventListener("change", apply);
  new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  addEventListener("resize", fit);
  render();
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
})();

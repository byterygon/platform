  // ---------- Data (examples shaped like the lab's k3s, not anyone's real cluster) ----------
  const TOOLS = [
    { id: "nats", label: "NATS", slug: "natsdotio", hex: "27AAE1", cat: "Messaging", n: 2 },
    { id: "kafka", label: "Kafka", fl: "stream", cat: "Messaging", n: 0 },
    { id: "k8s", label: "Kubernetes", slug: "kubernetes", hex: "326CE5", cat: "Infrastructure", n: 2 },
    { id: "docker", label: "Docker", fl: "box-multiple", cat: "Infrastructure", n: 0 },
    { id: "temporal", label: "Temporal", slug: "temporal", hex: "000000", cat: "Workflows and agents", n: 0 },
    { id: "langgraph", label: "LangGraph", slug: "langgraph", hex: "7FC8FF", cat: "Workflows and agents", n: 0 },
  ];
  const CATS = ["Messaging", "Infrastructure", "Workflows and agents"];
  const byId = (id) => TOOLS.find((x) => x.id === id);
  // Roles from the catalogue (authz/catalogue.rs): viewer k8s.read; operator + k8s.write, k8s.exec; admin + k8s.destroy, k8s.secrets.read.
  const P = {
    alice: { n: "Alice Martin", i: "AM", e: "alice.martin@example.org" },
    bob: { n: "Bob Nguyen", i: "BN", e: "bob.nguyen@example.org" },
    dan: { n: "Dan Okafor", i: "DO", e: "dan.okafor@example.org" },
    finn: { n: "Finn Nolan", i: "FN", e: "finn.nolan@example.org" },
  };
  const ROLE = { alice: "admin", bob: "operator", dan: "viewer", finn: "no role" };

  // ---------- Language: frames are written in English; t() gives Vietnamese when the sheet asks for it ----------
  let LANG = "en";
  const MISSING = new Set();
  const t = (s, vars) => {
    let out = s;
    if (LANG === "vi") { if (VI[s] !== undefined) out = VI[s]; else MISSING.add(s); }
    return vars ? out.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : out;
  };
  const nf = (x, d = 0) => new Intl.NumberFormat(LANG === "vi" ? "vi-VN" : "en-US", { minimumFractionDigits: d, maximumFractionDigits: d }).format(x);

  // The profile: one kubeconfig, three contexts. k3s-lab is connected; prod-eks needs an exec plugin.
  const PROFILE = "platform-clusters";
  const CTX = "k3s-lab";
  const SERVER = "https://k3s.lab.example:6443";
  const CONTEXTS = [
    { name: "k3s-lab", cluster: "k3s-lab", server: SERVER, user: "lab-admin", ns: "lab", auth: "clientCert", def: true },
    { name: "staging-east", cluster: "staging-east", server: "https://api.staging-east.example:6443", user: "ci-deployer", ns: "default", auth: "token" },
    { name: "prod-eks", cluster: "prod-eks", server: "https://4f2a9c.gr7.eu-west-1.eks.example", user: "prod-sso", ns: "payments", auth: "exec", program: "aws" },
  ];

  // Pods in lab, as the Table API answers (kubectl get pods): Name, Ready, Status, Restarts, Age. Wide adds IP, Node.
  // [name, ready, status, restarts, age, ip, node, tone]
  const PODS = [
    ["crashy-5c7d9f8b6-lmn4x", "0/1", "CrashLoopBackOff", "37 (2m14s ago)", "3h10m", "10.42.0.21", "k3s-server", "bad"],
    ["db-0", "1/1", "Running", "0", "3h14m", "10.42.0.12", "k3s-server", "ok"],
    ["log-agent-x7k2p", "1/1", "Running", "0", "3h14m", "10.42.0.9", "k3s-server", "ok"],
    ["migrate-7tq2v", "0/1", "Completed", "0", "3h13m", "10.42.0.13", "k3s-server", "neu"],
    ["report-28934520-h4w9d", "0/1", "Completed", "0", "12m", "10.42.0.30", "k3s-server", "neu"],
    ["sidecar-demo-7b9c6d5f4-pq8rt", "2/2", "Running", "0", "3h11m", "10.42.0.19", "k3s-server", "ok"],
    ["web-6d8f9c7b5-2xkqp", "1/1", "Running", "0", "3h12m", "10.42.0.14", "k3s-server", "ok"],
    ["web-6d8f9c7b5-7hzlm", "1/1", "Running", "0", "3h12m", "10.42.0.15", "k3s-server", "ok"],
    ["web-6d8f9c7b5-q9wtn", "1/1", "Running", "0", "3h12m", "10.42.0.16", "k3s-server", "ok"],
  ];
  // Deployments in every namespace: Namespace, Name, Ready, Up-to-date, Available, Age.
  const DEPLOYS = [
    ["kube-system", "coredns", "1/1", "1", "1", "3h20m"],
    ["kube-system", "local-path-provisioner", "1/1", "1", "1", "3h20m"],
    ["kube-system", "metrics-server", "1/1", "1", "1", "3h20m"],
    ["lab", "crashy", "0/1", "1", "0", "3h10m"],
    ["lab", "sidecar-demo", "1/1", "1", "1", "3h11m"],
    ["lab", "web", "3/3", "3", "3", "3h12m"],
  ];
  // The lab's CRD: widgets.lab.example.com, additionalPrinterColumns Size, Colour, Ready.
  const WIDGETS = [["alpha", "small", "teal", "True", "3h13m"], ["beta", "large", "orange", "False", "3h13m"]];
  const SECRET_KEYS = [["username", "3 B", "app", null], ["password", "24 B", "example-password-not-real", null], ["keystore.p12", "2.4 KiB", null, "30 82 09 6c 02 01 03 30 82 09 32 06 09 2a 86 48 86 f7 0d 01 07 01 a0 82 …"]];
  // Events of crashy's pod: [type, reason, message, count, first, last]
  const EVENTS = [
    ["Warning", "BackOff", "Back-off restarting failed container app in pod crashy-5c7d9f8b6-lmn4x_lab", "412", "3h9m", "14s"],
    ["Normal", "Pulled", "Container image \"busybox:1.36\" already present on machine", "38", "3h10m", "2m14s"],
    ["Normal", "Created", "Created container: app", "38", "3h10m", "2m14s"],
    ["Normal", "Started", "Started container app", "38", "3h10m", "2m14s"],
    ["Normal", "Scheduled", "Successfully assigned lab/crashy-5c7d9f8b6-lmn4x to k3s-server", "1", "3h10m", "3h10m"],
  ];

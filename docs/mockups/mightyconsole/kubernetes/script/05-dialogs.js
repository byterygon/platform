  // ---------- Profile sheet (§8.1): the ProfileSheet of the app with the Kubernetes fields ----------
  // The kubeconfig in Monaco (YAML): folded regions keep their line numbers; credential values are masked by a decoration.
  function kubeconfigEditor() {
    const mask = (size) => `<span class="mask" title="${at(t("Hidden in the editor; Show credentials to see it"))}">•••• ${size}</span>`;
    const fold = (n) => ` <span class="fold">⋯ ${n}</span>`;
    const src = ["apiVersion: v1", "kind: Config", "current-context: k3s-lab", "clusters:", "contexts:", "users:", "  - name: lab-admin", "    user:", "      client-certificate-data: M1", "      client-key-data: M2", "  - name: ci-deployer", "  - name: prod-sso"];
    const lines = yl(src.join("\n")).map((l, i) => l.replace('<span class="s">M1</span>', mask("1.2 KiB")).replace('<span class="s">M2</span>', mask("1.7 KiB")) + ({ 3: fold(t("3 clusters")), 4: fold(t("3 contexts")), 10: fold("token"), 11: fold("exec · aws") }[i] ?? ""));
    return `<div class="kcbar"><button class="b subtle sm">${ic("arrow-upload", "sm")}${t("Upload file…")}</button><button class="b subtle sm">${ic("eye", "sm")}${t("Show credentials")}</button><button class="b subtle sm">${ic("dismiss", "sm")}${t("Clear")}</button><span class="flex"></span><span class="ph-ok kcok">${ic("checkmark-circle", "sm")}${t("Valid · 3 contexts")}</span></div>
      <div class="kced">${monaco(lines, { nums: [1, 2, 3, 4, 19, 34, 35, 36, 37, 38, 39, 42], cur: 9, tag: "YAML" })}</div>`;
  }
  function profileSheet({ exec = false, edit = false } = {}) {
    const authW = { clientCert: t("client certificate"), token: t("token"), exec: t("exec plugin") };
    const ctx = CONTEXTS.map((c) => `<div>${check("", true)}<span class="nm"><span><b>${c.name}</b>${c.def ? ` <span class="def">· ${t("default")}</span>` : ""}</span><span class="s mono">${c.server} · ${c.user} · ${c.ns}</span></span>${bdg(c.auth === "exec" ? (exec ? "warn" : "bad") : "neu", authW[c.auth])}<span class="radio${c.def ? " on" : ""}" role="radio" aria-checked="${!!c.def}" title="${t("Default context")}"><span class="rd"></span></span>
      ${c.program ? `<span class="ex">${ic("warning")}<span>${exec ? t("Signs in by running {p} on Mightyconsole's server, as the server's user.", { p: `<b class="mono">${c.program}</b>` }) : t("Signs in by running {p}. Exec plugins are off, so connecting to {c} fails and names the program.", { p: `<b class="mono">${c.program}</b>`, c: c.name })}</span></span>` : ""}</div>`).join("");
    return `<div class="scrim"></div><aside class="drw" role="dialog" aria-label="${edit ? t("Edit {p}", { p: PROFILE }) : t("Add Kubernetes connection")}">
      <div class="sheet-h"><div class="tt" style="flex: 1"><h2 class="dt" style="margin: 0; font-size: var(--by-text-subtitle-1-size)">${mk("k8s", "sm")} ${edit ? t("Edit {p}", { p: PROFILE }) : t("Add Kubernetes connection")}</h2><p class="dd" style="margin: var(--by-space-stack-xs) 0 0; color: var(--by-color-fg-muted)">${t("One kubeconfig; each context is a connection of its own.")} ${inf(t("Profiles are kept on the server. It stores secrets encrypted and never shows them again."))}</p></div><button class="b ib" aria-label="${t("Close")}">${ic("dismiss")}</button></div>
      <div class="sheet-b">
        <div class="fgrid">${field(t("Name"), input(PROFILE))}${field(t("Label colour"), sel(t("None")))}</div>
        ${edit ? field(`${t("Kubeconfig")} ${bdg("neu sm", t("secret"))}`, `<div class="wo">${ic("lock-closed")}<span><b>${t("Set")}</b> · ${t("3 contexts · saved on 4 Dec by {u}", { u: P.alice.n })}</span><span class="flex"></span><button class="b sm">${ic("arrow-upload", "sm")}${t("Replace…")}</button><button class="b subtle sm">${ic("delete", "sm")}${t("Remove")}</button></div>`, t("Write-only: the server never sends it back (DOC-25 §3.4). Replace opens an empty editor, where you paste or upload the new one."))
          : field(`${t("Kubeconfig")} ${bdg("neu sm", t("secret"))}`, kubeconfigEditor(), t("Paste, type or upload a file, then edit it here. Checked on the server as you type, without connecting (k8s.kubeconfig.inspect)."))}
        <div class="field"><label>${t("Contexts in the tree")}</label><div class="ctxl">${ctx}</div><span class="hint">${t("Ticked contexts appear under the connection; the default opens first.")}</span></div>
        <div class="stack">${swt(t("Allow exec plugins"), exec)}<span class="hint2">${t("Off by default: an exec plugin runs a program named in the kubeconfig on Mightyconsole's server.")}</span></div>
        ${exec ? al("warn", "warning", t("prod-eks will run aws on the server"), t("aws must be installed there and finds its own credentials (environment, files of the server's user). Auth providers that need a browser login are not supported.")) : ""}
        ${field(`${t("Reached from")} ${inf(t("The machine or proxy that opens the connection to the API server (DOC-29, the connection tree). This server means Mightyconsole dials it itself."))}`, sel(t("This server")), t("Applies to every context of this kubeconfig."))}
        <div class="stack">${swt(t("Show managed fields in YAML"), false)}</div>
        ${field(t("Owner"), sel(t("Personal")))}
      </div>
      <div class="sheet-f"><button class="b" style="margin-inline-end: auto">${ic("plug-connected")}${t("Test k3s-lab")}</button><button class="b">${t("Cancel")}</button><button class="b primary">${t("Save")}</button></div></aside>`;
  }

  // ---------- Scale (§8.4): a popover on the button, Write, runs at once with a Toast ----------
  const scalePop = () => `<div class="pop" role="dialog" aria-label="${t("Scale web")}" style="right: 311px; top: 112px">
      ${field(t("Replicas"), `<div class="num"><div class="in val focus mono"><span class="t">5<span class="caret"></span></span></div><span class="st"><button class="b" aria-label="${t("More")}">${ic("chevron-up", "sm")}</button><button class="b" aria-label="${t("Fewer")}">${ic("chevron-down", "sm")}</button></span></div>`, t("Now 3. Through the scale subresource."))}
      <div class="pf"><button class="b">${t("Cancel")}</button><button class="b primary">${t("Scale")}</button></div></div>`;
  const toast = (text) => `<div class="toast" role="status">${ic("checkmark-circle", "", true)}<span>${text}</span></div>`;

  // ---------- Restart (§8.4): a plain confirmation, Write ----------
  const restartDlg = () => `<div class="scrim"></div><div class="dlg sx mid" role="dialog" aria-label="${t("Restart web on k3s-lab?")}">
      <div class="dhd"><h2 class="dt">${t("Restart web on k3s-lab?")}</h2></div>
      <div class="dbd"><p style="margin: 0">${t("Replaces the 3 pods of web one by one, as its RollingUpdate strategy allows (kubectl rollout restart). Nothing else in the Deployment changes.")}</p>
        <p class="note">${ic("info")}${t("Sets the annotation kubectl.kubernetes.io/restartedAt on the pod template.")}</p></div>
      <div class="df"><button class="b">${t("Cancel")}</button><button class="b primary">${ic("arrow-clockwise")}${t("Restart")}</button></div></div>`;

  // ---------- Delete (§8.4): Destructive, the destroy confirmation of DOC-25 with the propagation ----------
  function deleteDlg({ ns = false } = {}) {
    const what = ns ? t("namespace {n}", { n: "<b>lab</b>" }) : t("3 pods in {n}", { n: "<b>lab</b>" });
    const title = ns ? t("Delete namespace lab on k3s-lab?") : t("Delete 3 pods on k3s-lab?");
    return `<div class="scrim"></div><div class="dlg wide sx" role="alertdialog" aria-label="${at(title)}">
      <div class="dhd"><h2 class="dt">${title}</h2></div>
      <div class="dbd">
      <dl class="dl"><dt>${t("Tool")}</dt><dd>${mk("k8s", "sm")} Kubernetes</dd><dt>${t("Profile")}</dt><dd><b>${PROFILE}</b> · ${t("context")} <b>${CTX}</b></dd><dt>Server</dt><dd class="mono">${SERVER}</dd><dt>${t("User")}</dt><dd class="mono">lab-admin</dd><dt>${t("Deletes")}</dt><dd>${what}</dd></dl>
      ${ns ? `<div class="stack"><b>${t("What happens")}</b><span>${t("Everything in lab goes with it: 6 Deployments and StatefulSets, 9 pods, 4 Services, 2 Secrets, 3 PersistentVolumeClaims and the volumes they hold. This cannot be undone.")}</span></div>`
        : `<div class="stack"><b>${t("What happens")}</b><span class="mono">web-6d8f9c7b5-2xkqp, web-6d8f9c7b5-7hzlm, web-6d8f9c7b5-q9wtn</span><span>${t("Their ReplicaSet creates new pods in their place.")}</span></div>`}
      <div class="field"><label>${t("Dependents")} ${inf(t("Background: the object goes now, its dependents after. Foreground: the object waits until its dependents are gone. Orphan: dependents stay."))}</label><span class="segb" style="height: var(--by-size-control-md)"><span class="sel">${t("Background")}</span><span>${t("Foreground")}</span><span>${t("Orphan")}</span></span></div>
      ${ns ? field(t("Type {s} to confirm", { s: '<span class="mono">lab</span>' }), `<div class="in val mono focus"><span class="t">lab<span class="caret"></span></span></div>`, t("Asked for namespaces, PersistentVolumes and claims, CRDs and nodes. The server checks it too.")) : ""}
      </div>
      <div class="df"><span class="note l">${ic("history")}${t("Recorded as {u}", { u: P.alice.n })}</span><button class="b">${t("Cancel")}</button>${dangerBtn(`${ic("delete")}${ns ? t("Delete namespace") : t("Delete 3 pods")}`)}</div></div>`;
  }

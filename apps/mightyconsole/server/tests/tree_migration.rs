//! The migration from routes to the connection tree (DOC-29 "Migration", TSK-211): every
//! connection takes exactly the hops it took before, with the same secrets and trusted keys; a
//! host reached two ways is copied (`c`, `c-2`) and a Docker profile names its copy; a missing
//! route is reached from nothing; a confirmed command stays confirmed; an unused map line is
//! adopted; the old routes and links stay in the backup; a second run changes nothing; the start
//! runs it (TSK-213).

use crate::support::*;
use mightyconsole_server::core::route::RoutePlan;
use mightyconsole_server::profiles::tree::{LineMethod, Parent, Thing};
use net_route::Hop;
use serde_json::{Value, json};

fn admin_id(t: &TestServer) -> String {
    t.server
        .store()
        .account_by_username("admin")
        .unwrap()
        .expect("the default administrator")
        .principal_id()
}

/// A plan as compared before and after: the hops with every field but an SSH host's display
/// name (a copy is named `c-2`), or `System`, or `Direct`.
fn shape(plan: Option<RoutePlan>) -> String {
    match plan {
        None => "Direct".into(),
        Some(RoutePlan::System) => "System".into(),
        Some(RoutePlan::Hops { route, .. }) => {
            let hops: Vec<Hop> = route
                .hops
                .into_iter()
                .map(|hop| match hop {
                    Hop::Ssh(mut h) => {
                        h.name.clear();
                        Hop::Ssh(h)
                    }
                    Hop::SshCommand(mut h) => {
                        h.ssh.name.clear();
                        Hop::SshCommand(h)
                    }
                    other => other,
                })
                .collect();
            // Debug hides secret values: compare them by equality as well.
            format!(
                "{hops:?}|{}",
                hops.iter()
                    .map(|h| format!("{:?}", secrets_of(h)))
                    .collect::<Vec<_>>()
                    .join(",")
            )
        }
    }
}

/// The secret material of a hop, exposed for the comparison only.
fn secrets_of(hop: &Hop) -> Vec<String> {
    let ssh = |h: &net_route::SshHop| match &h.auth {
        net_route::SshAuth::Password(p) => vec![p.expose().to_owned()],
        net_route::SshAuth::PrivateKey { key, passphrase } => {
            let mut out = vec![key.expose().to_owned()];
            out.extend(passphrase.as_ref().map(|p| p.expose().to_owned()));
            out
        }
        _ => Vec::new(),
    };
    match hop {
        Hop::Ssh(h) => ssh(h),
        Hop::SshCommand(h) => ssh(&h.ssh),
        Hop::Command(c) => c
            .env
            .iter()
            .map(|(k, v)| format!("{k}={}", v.expose()))
            .collect(),
        _ => Vec::new(),
    }
}

async fn made(tab: &mut Tab, id: u32, procedure: &str, input: Value) -> Value {
    tab.call(id, procedure, input).await;
    tab.result(id).await
}

#[tokio::test]
async fn a_start_over_routes_gives_every_connection_its_line() {
    let t = start().await;
    let admin = t.browser_as(&admin_id(&t), &[]).await;
    let mut a = t.tab(&admin).await;
    let me = json!({ "kind": "personal" });
    let host = made(
        &mut a,
        1,
        "sshHosts.create",
        json!({ "name": "b", "owner": me,
                "fields": { "host": "b.lan", "username": "ops", "auth": "password" },
                "secrets": { "password": "pw" } }),
    )
    .await["id"]
        .clone();
    let route = made(
        &mut a,
        2,
        "routes.create",
        json!({ "name": "r", "owner": me, "hops": [{ "kind": "ssh", "sshHostId": host }] }),
    )
    .await["id"]
        .clone();
    let profile = made(
        &mut a,
        3,
        "profiles.create",
        json!({ "tool": "temporal", "name": "t", "owner": me,
                "fields": { "address": "t.internal:7233", "routeId": route } }),
    )
    .await["id"]
        .as_str()
        .unwrap()
        .to_owned();
    drop(a);
    let dir = t._dir;
    t.server.shutdown().await.unwrap();

    let options = mightyconsole_server::StartOptions {
        jq_worker: Some(env!("CARGO_BIN_EXE_mightyconsole-server").into()),
        ..Default::default()
    };
    let server = mightyconsole_server::Server::start_with(config(dir.path(), None), options)
        .await
        .expect("starts again");
    let thing = Thing::Connection {
        id: profile.clone(),
    };
    let path = server.profiles().tree().unwrap().path(&thing).unwrap();
    let methods: Vec<LineMethod> = path.iter().map(|l| l.method).collect();
    assert_eq!(methods, [LineMethod::Tcp, LineMethod::SshChannel]);
    assert_eq!(
        path[1].from,
        Some(Parent::SshHost {
            id: host.as_str().unwrap().into()
        })
    );
    let stored = server.store().profile(&profile).unwrap().unwrap();
    assert!(stored.fields.get("routeId").is_none());
    server.shutdown().await.unwrap();
}

#[tokio::test]
async fn every_connection_takes_the_hops_it_took_before() {
    let t = start().await;
    let admin = t.browser_as(&admin_id(&t), &[]).await;
    let mut a = t.tab(&admin).await;
    let me = json!({ "kind": "personal" });
    let host = |name: &str, password: &str| {
        json!({ "name": name, "owner": me,
                "fields": { "host": format!("{name}.lan"), "username": "ops", "auth": "password",
                            "hostKey": { "algorithm": "ssh-ed25519", "fingerprintSha256": format!("SHA256:{name}") } },
                "secrets": { "password": password } })
    };
    let b = made(&mut a, 1, "sshHosts.create", host("b", "pw-b")).await["id"].clone();
    let c = made(&mut a, 2, "sshHosts.create", host("c", "pw-c")).await["id"].clone();
    let proxy = |name: &str| {
        json!({ "name": name, "owner": me,
                "fields": { "kind": "httpConnect", "host": format!("{name}.lan"), "port": 3128, "tls": false } })
    };
    let p = made(&mut a, 3, "proxies.create", proxy("p")).await["id"].clone();
    let q = made(&mut a, 4, "proxies.create", proxy("q")).await["id"].clone();
    let route = |name: &str, hops: Value| json!({ "name": name, "owner": me, "hops": hops });
    let ssh = |id: &Value| json!({ "kind": "ssh", "sshHostId": id });
    let r_bc = made(
        &mut a,
        5,
        "routes.create",
        route("b-c", json!([ssh(&b), ssh(&c)])),
    )
    .await;
    let r_b = made(&mut a, 6, "routes.create", route("b", json!([ssh(&b)]))).await;
    let r_cmd = made(
        &mut a,
        7,
        "routes.create",
        route(
            "cmd",
            json!([{ "kind": "command", "program": "/usr/bin/ssh", "args": ["-W", "{host}:{port}", "jump"],
                     "env": [{ "name": "TOKEN", "secret": true, "value": "tok-1" }] },
                   { "kind": "proxy", "proxyId": p }]),
        ),
    )
    .await;
    let cmd_link = r_cmd["hops"][0]["linkId"].clone();
    made(
        &mut a,
        8,
        "routes.confirm",
        json!({ "id": r_cmd["id"], "links": [cmd_link] }),
    )
    .await;
    let r_gone = made(&mut a, 9, "routes.create", route("gone", json!([ssh(&b)]))).await;
    let r_system = made(
        &mut a,
        10,
        "routes.create",
        json!({ "name": "sys", "owner": me, "kind": "system", "hops": [] }),
    )
    .await;
    // Eight hops, the most a route takes: hosts h1..h8 behind one another.
    let mut eight = Vec::new();
    for i in 1..=8 {
        let id = made(
            &mut a,
            100 + i,
            "sshHosts.create",
            host(&format!("h{i}"), "pw-h"),
        )
        .await["id"]
            .clone();
        eight.push(ssh(&id));
    }
    let r_eight = made(&mut a, 11, "routes.create", route("eight", json!(eight))).await;
    let profile = |name: &str, tool: &str, fields: Value| json!({ "tool": tool, "name": name, "owner": me, "fields": fields });
    let temporal = |route: &Value| json!({ "address": "t.internal:7233", "routeId": route["id"] });
    let mut ids = Vec::new();
    for (n, input) in [
        profile("T b-c", "temporal", temporal(&r_bc)),
        profile("T cmd", "temporal", temporal(&r_cmd)),
        profile("T gone", "temporal", temporal(&r_gone)),
        profile("T sys", "temporal", temporal(&r_system)),
        profile(
            "T direct",
            "temporal",
            json!({ "address": "t.internal:7233" }),
        ),
        // Docker on c Direct, and on c through b: c and c-2 (DOC-29's example).
        profile(
            "D direct",
            "docker",
            json!({ "transport": "ssh", "sshHostId": c }),
        ),
        profile(
            "D via b",
            "docker",
            json!({ "transport": "ssh", "sshHostId": c, "routeId": r_b["id"] }),
        ),
        profile("T eight", "temporal", temporal(&r_eight)),
        // A route that passes the Docker host it ends at: c through b and c.
        profile(
            "D through itself",
            "docker",
            json!({ "transport": "ssh", "sshHostId": c, "routeId": r_bc["id"] }),
        ),
    ]
    .into_iter()
    .enumerate()
    {
        let id = u32::try_from(n).unwrap() + 20;
        ids.push(
            made(&mut a, id, "profiles.create", input).await["id"]
                .as_str()
                .unwrap()
                .to_owned(),
        );
    }
    a.confirmed(
        40,
        "routes.delete",
        json!({ "id": r_gone["id"], "name": "gone" }),
    )
    .await;
    a.result(40).await;
    // A line drawn on the map that no route uses: b → q.
    made(
        &mut a,
        41,
        "links.create",
        json!({ "owner": me, "from": { "kind": "sshHost", "id": b }, "to": { "kind": "proxy", "id": q },
                "spec": { "method": "ssh", "args": [], "env": [] } }),
    )
    .await;

    let service = t.server.profiles();
    let stored = |id: &str| t.server.store().profile(id).unwrap().unwrap();
    let before: Vec<Result<String, String>> = ids
        .iter()
        .map(|id| {
            service
                .resolve_path(&stored(id))
                .map(|r| shape(r.map(|r| r.plan)))
                .map_err(|e| format!("{e:?}"))
        })
        .collect();
    assert!(
        before[2]
            .as_ref()
            .is_err_and(|e| e.contains("Route missing"))
    );
    // The comparison sees real hops and their secrets.
    let bc = before[0].as_ref().unwrap();
    assert!(
        bc.contains("pw-b") && bc.contains("pw-c") && bc.contains("b.lan"),
        "{bc}"
    );
    assert!(before[1].as_ref().unwrap().contains("TOKEN=tok-1"));
    assert_eq!(before[3].as_ref().unwrap(), "System");
    assert_eq!(before[4].as_ref().unwrap(), "Direct");

    let report = service.migrate_to_tree(None, 1_000).unwrap();
    assert_eq!(report.connections, ids.len());
    assert_eq!(report.unreached, ["T gone"]);
    // c Direct (D direct), c from b (T b-c, D via b), c from c (D through itself).
    let copies: Vec<(&str, &str)> = report
        .copies
        .iter()
        .map(|c| (c.name.as_str(), c.copy_name.as_str()))
        .collect();
    assert_eq!(copies, [("c", "c-2"), ("c", "c-3")], "{report:?}");
    let copy = &report.copies[0];

    for (i, id) in ids.iter().enumerate() {
        let profile = stored(id);
        assert!(profile.fields.get("routeId").is_none(), "{}", profile.name);
        let after = service
            .resolve_path(&profile)
            .map(|r| shape(r.map(|r| r.plan)))
            .map_err(|e| format!("{e:?}"));
        if i == 2 {
            assert!(after.is_err_and(|e| e.contains("Reached from nothing")));
            continue;
        }
        assert_eq!(after, before[i], "{}", profile.name);
    }
    // Docker over SSH becomes a unix socket on its host (TSK-212): the Direct one on c, the one
    // through b on the copy, which carries c's password and trusted key.
    let docker_from = |id: &str| {
        let profile = stored(id);
        assert_eq!(profile.fields["transport"], "socket", "{}", profile.name);
        assert!(
            profile.fields.get("sshHostId").is_none(),
            "{}",
            profile.name
        );
        let line = service
            .tree()
            .unwrap()
            .line(&Thing::Connection { id: id.into() })
            .unwrap();
        assert_eq!(line.method, LineMethod::SshChannel);
        line.from
    };
    assert_eq!(
        docker_from(&ids[5]),
        Some(Parent::SshHost {
            id: c.as_str().unwrap().into()
        })
    );
    assert_eq!(
        docker_from(&ids[6]),
        Some(Parent::SshHost {
            id: copy.copy_id.clone()
        })
    );
    assert_eq!(
        docker_from(&ids[8]),
        Some(Parent::SshHost {
            id: report.copies[1].copy_id.clone()
        })
    );
    let copied = t.server.store().ssh_host(&copy.copy_id).unwrap().unwrap();
    assert_eq!(copied.fields["hostKey"]["fingerprintSha256"], "SHA256:c");
    assert_eq!(
        service.host_secret_status(&copy.copy_id).unwrap()[0].field,
        "password"
    );
    // The confirmed command stays confirmed: T cmd resolved above.
    let tree = service.tree().unwrap();
    // The unused map line was adopted: q hangs under b.
    let q_line = tree
        .line(&Thing::Proxy {
            id: q.as_str().unwrap().into(),
        })
        .unwrap();
    assert_eq!(
        q_line.from,
        Some(Parent::SshHost {
            id: b.as_str().unwrap().into()
        })
    );
    assert_eq!(q_line.method, LineMethod::SshChannel);
    // The rewritten profiles' records are kept, and the routes and links too.
    assert!(t.server.store().profile_backup(&ids[0]).unwrap().is_some());

    // A second run changes nothing.
    let again = service.migrate_to_tree(None, 2_000).unwrap();
    assert_eq!((again.lines, again.connections), (0, 0), "{again:?}");
    assert!(again.copies.is_empty());
}

#[tokio::test]
async fn an_import_carries_lines_and_an_old_file_s_routes_follow_the_same_rule() {
    let t = start().await;
    let admin = t.browser_as(&admin_id(&t), &[]).await;
    let mut a = t.tab(&admin).await;
    let me = json!({ "kind": "personal" });
    // A new file's chain: the host first, then the connection reached from it by a command.
    let host = made(
        &mut a,
        1,
        "sshHosts.import",
        json!({ "sourceId": "h1", "name": "b", "owner": me,
                "fields": { "host": "b.lan", "username": "ops", "auth": "agent" },
                "line": { "from": { "kind": "server" }, "method": "tcp" } }),
    )
    .await;
    let b = host["host"]["id"].clone();
    assert_eq!(host["host"]["line"]["method"], "tcp");
    let imported = made(
        &mut a,
        2,
        "profiles.import",
        json!({ "sourceId": "p1", "owner": me,
                "record": { "tool": "temporal", "version": 1, "name": "T", "fields": { "address": "t.internal:7233" } },
                "line": { "from": { "kind": "sshHost", "id": b }, "method": "sshCommand",
                          "command": "nc {host} {port}" } }),
    )
    .await;
    let line = &imported["profile"]["line"];
    assert_eq!(line["method"], "sshCommand");
    assert!(
        line.get("confirmed").is_none(),
        "an imported command arrives not confirmed"
    );

    // An old file: a route, and a profile that names it. The import applies the migration's rule
    // to the importer's things only.
    let route = made(
        &mut a,
        3,
        "routes.create",
        json!({ "name": "via b", "owner": me, "hops": [{ "kind": "ssh", "sshHostId": b }] }),
    )
    .await;
    let old = made(
        &mut a,
        4,
        "profiles.create",
        json!({ "tool": "temporal", "name": "Old", "owner": me,
                "fields": { "address": "t.internal:7233", "routeId": route["id"] } }),
    )
    .await;
    made(
        &mut a,
        5,
        "sshHosts.create",
        json!({ "name": "shared", "owner": { "kind": "shared" },
                "fields": { "host": "s.lan", "username": "ops", "auth": "agent" } }),
    )
    .await;
    let mine = mightyconsole_server::profiles::table::Ownership::Personal { user: admin_id(&t) };
    let report = t
        .server
        .profiles()
        .migrate_to_tree(Some(&mine), 1_000)
        .unwrap();
    assert_eq!(report.connections, 1, "{report:?}");
    let tree = t.server.profiles().tree().unwrap();
    let old_line = tree
        .line(&Thing::Connection {
            id: old["id"].as_str().unwrap().into(),
        })
        .unwrap();
    assert_eq!(
        old_line.from,
        Some(Parent::SshHost {
            id: b.as_str().unwrap().into()
        })
    );
    assert_eq!(old_line.method, LineMethod::SshChannel);
    // The shared host is another owner's: left for its own migration.
    assert_eq!(
        tree.lines
            .keys()
            .filter(|t| matches!(t, Thing::SshHost { .. }))
            .count(),
        1
    );
}

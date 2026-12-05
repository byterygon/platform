//! The migration from routes to the connection tree (DOC-29 "Migration", TSK-211). The start
//! runs it (TSK-213), and `lines.adopt` runs it for one person after an old file's import.
//!
//! Rule: after it every connection takes **exactly the hops it took before**, with its secrets.
//!
//! - Each connection's chain is built from its route (and, for Docker over SSH, the SSH host it
//!   logs into): the hop of a proxy or an SSH host is the line into the next thing, as a route's
//!   links were. A connection without a route was Direct: this server over TCP. The System
//!   route is a system-proxy line.
//! - When two chains reach one SSH host or proxy differently, it is copied (`c`, `c-2`, …) with
//!   its secrets and trusted host key, and the rest of that chain hangs under the copy. A Docker
//!   profile whose host was copied hangs under the copy (also a route that passes its own Docker
//!   host `c`: Docker then logs into `c-2`, reached from `c`, the same login at the same address).
//! - Docker over SSH becomes a unix socket on its host (TSK-212): `transport` `socket`, no
//!   `sshHostId`, a line from the host (or its copy) over an SSH channel. One saved with that line
//!   already has only its record rewritten. One whose host is gone, or whose route is missing,
//!   keeps its record: it is never turned into this server's own socket.
//!   Connections without a route go first, so the original keeps the way most knew it by.
//! - Confirmed commands stay confirmed, unconfirmed ones unconfirmed (two lines merged into one
//!   keep a confirmation only when both had it). A command's secret variables are copied from
//!   its link to its line.
//! - A connection whose route is missing, or whose route's path is broken, is reached from
//!   nothing: never Direct.
//! - A line drawn on the map that no route uses is adopted only into a thing that has no line yet,
//!   from a source that has one (so no loop), when it is the only such line into it. Every other
//!   SSH host and proxy is reached from this server over TCP, as its Test dialled before.
//! - The routes and links are kept in `tree_backup` (by `route/<id>` and `link/<id>`), the
//!   profiles it rewrites (a route dropped, a copied host named) in `profiles_backup`.
//! - It runs once per thing: a thing that has a line already is left as it is, so a second run
//!   changes nothing. `owner` limits it to one owner's things (an import of an old file).

use std::collections::{BTreeMap, BTreeSet};

use redb::ReadableTable as _;
use serde::Serialize;
use serde_json::json;

use super::routes::{Graph, LinkFields, Method, Node, RouteFields, RouteKind, route_id_of};
use super::spec::ROUTE_FIELD;
use super::table::{
    self, LINES, Ownership, PROFILES, PROXIES, SSH_HOSTS, StoredProfile, TREE_BACKUP, WriteError,
};
use super::tree::{LINE_TOOL, LineFields, LineMethod, Parent, Thing};
use super::{ProfileError, ProfileService, new_id, now_text};
use crate::secrets::{Owner as SecretOwner, Secret};

/// Who the migration writes as.
const BY: &str = "system:migration";

/// An SSH host or proxy the migration copied, for the one-time notice (mockup "migrate").
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Copied {
    /// `sshHost` or `proxy`.
    pub tool: String,
    /// The original's id and name.
    pub id: String,
    pub name: String,
    /// The copy's.
    pub copy_id: String,
    pub copy_name: String,
}

/// What the migration did.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeMigration {
    /// Lines written.
    pub lines: usize,
    /// Connections that took a line.
    pub connections: usize,
    /// Connections left reached from nothing (a missing or broken route).
    pub unreached: Vec<String>,
    pub copies: Vec<Copied>,
}

/// A connection's way before the tree.
enum Chain {
    Direct,
    System,
    Links(Vec<(String, LinkFields)>),
    /// A missing route, or one whose path is broken.
    Nothing,
}

/// The line a route's link becomes, into `to` from `from`.
fn line_of_link(to: &Thing, from: Parent, link: &LinkFields) -> LineFields {
    LineFields {
        to: to.clone(),
        from: Some(from),
        method: match link.method {
            Method::Tcp => LineMethod::Tcp,
            Method::Command => LineMethod::Command,
            Method::Connect => LineMethod::Connect,
            Method::Ssh => LineMethod::SshChannel,
            Method::SshCommand => LineMethod::SshCommand,
        },
        program: link.program.clone(),
        args: link.args.clone(),
        env: link.env.clone(),
        cwd: link.cwd.clone(),
        command: link.command.clone(),
        confirmed: link.confirmed.clone(),
    }
}

/// A line with no settings: TCP, the system proxy or an SSH channel (or from nothing).
fn simple(to: &Thing, from: Option<Parent>, method: LineMethod) -> LineFields {
    LineFields {
        to: to.clone(),
        method: if from.is_some() {
            method
        } else {
            LineMethod::Tcp
        },
        from,
        program: None,
        args: Vec::new(),
        env: Vec::new(),
        cwd: None,
        command: None,
        confirmed: None,
    }
}

/// Whether two lines take the same way (from, method, settings).
fn same_way(a: &LineFields, b: &LineFields) -> bool {
    a.same_as(&LineFields {
        to: a.to.clone(),
        ..b.clone()
    })
}

fn node_thing(node: &Node) -> Option<Thing> {
    match node {
        Node::SshHost { id } => Some(Thing::SshHost { id: id.clone() }),
        Node::Proxy { id } => Some(Thing::Proxy { id: id.clone() }),
        Node::Server | Node::Target => None,
    }
}

/// A line planned, with its secret variables, and whether it is stored already.
struct Planned {
    line: LineFields,
    secrets: Vec<(String, Secret)>,
    stored: bool,
}

struct Planner<'a> {
    graph: &'a Graph,
    lines: BTreeMap<Thing, Planned>,
    /// The copies made of each original, in order.
    copies_of: BTreeMap<Thing, Vec<Thing>>,
    /// The copies' rows and their originals.
    new_rows: Vec<(StoredProfile, Thing)>,
    /// Hosts and proxies as names are taken (the stored ones and the copies).
    hosts: Vec<StoredProfile>,
    proxies: Vec<StoredProfile>,
    profile_updates: BTreeMap<String, StoredProfile>,
    report: TreeMigration,
    now_ms: u64,
}

impl Planner<'_> {
    fn row(&self, thing: &Thing) -> Option<StoredProfile> {
        match thing {
            Thing::SshHost { id } => self.hosts.iter().find(|r| r.id == *id).cloned(),
            Thing::Proxy { id } => self.proxies.iter().find(|r| r.id == *id).cloned(),
            Thing::Connection { id } => self.graph.profiles.iter().find(|r| r.id == *id).cloned(),
        }
    }

    /// A Docker profile over SSH as a unix socket: `transport` `socket`, no `sshHostId` (its line
    /// from the host says where the socket is).
    fn make_socket(&mut self, profile: &StoredProfile) {
        let mut next = self
            .profile_updates
            .get(&profile.id)
            .cloned()
            .unwrap_or_else(|| profile.clone());
        if let Some(fields) = next.fields.as_object_mut() {
            fields.insert(super::docker::TRANSPORT_FIELD.into(), json!("socket"));
            fields.remove(super::ssh_hosts::HOST_FIELD);
        }
        self.profile_updates.insert(profile.id.clone(), next);
    }

    /// The line `desired` into `node`, or into a copy of it when `node` is reached another way
    /// already. Returns the thing that took it.
    fn assign(
        &mut self,
        node: &Thing,
        desired: LineFields,
        secrets: Vec<(String, Secret)>,
    ) -> Thing {
        match self.lines.get_mut(node) {
            None => {
                self.lines.insert(
                    node.clone(),
                    Planned {
                        line: desired,
                        secrets,
                        stored: false,
                    },
                );
                return node.clone();
            }
            Some(planned) if same_way(&planned.line, &desired) => {
                if desired.confirmed.is_none() && !planned.stored {
                    planned.line.confirmed = None;
                }
                return node.clone();
            }
            Some(_) => {}
        }
        for copy in self.copies_of.get(node).cloned().unwrap_or_default() {
            if let Some(planned) = self.lines.get_mut(&copy)
                && same_way(&planned.line, &desired)
            {
                if desired.confirmed.is_none() {
                    planned.line.confirmed = None;
                }
                return copy;
            }
        }
        let Some(original) = self.row(node) else {
            return node.clone();
        };
        let mut row = original.clone();
        row.id = new_id(self.now_ms);
        row.etag = 0;
        row.created_at = now_text(self.now_ms);
        row.updated_at = row.created_at.clone();
        row.created_by = BY.into();
        row.updated_by = BY.into();
        let (rows, copy) = match node {
            Thing::Proxy { .. } => (&mut self.proxies, Thing::Proxy { id: row.id.clone() }),
            _ => (&mut self.hosts, Thing::SshHost { id: row.id.clone() }),
        };
        row.name = free_name(rows, &row.owner, &row.tool, &original.name);
        rows.push(row.clone());
        self.report.copies.push(Copied {
            tool: row.tool.clone(),
            id: original.id.clone(),
            name: original.name.clone(),
            copy_id: row.id.clone(),
            copy_name: row.name.clone(),
        });
        self.new_rows.push((row, node.clone()));
        self.copies_of
            .entry(node.clone())
            .or_default()
            .push(copy.clone());
        self.lines.insert(
            copy.clone(),
            Planned {
                line: LineFields {
                    to: copy.clone(),
                    ..desired
                },
                secrets,
                stored: false,
            },
        );
        copy
    }
}

/// `base`, `base-2`, `base-3`, … whichever no row of `tool` that `owner` sees has.
fn free_name(rows: &[StoredProfile], owner: &Ownership, tool: &str, base: &str) -> String {
    let taken = |name: &str| {
        rows.iter().any(|r| {
            r.tool == tool
                && r.name.to_lowercase() == name.to_lowercase()
                && table::same_names(&r.owner, owner)
        })
    };
    let base: String = base.chars().take(super::MAX_NAME_CHARS - 4).collect();
    (2..)
        .map(|n| format!("{base}-{n}"))
        .find(|name| !taken(name))
        .unwrap_or(base)
}

impl ProfileService {
    /// The chain a connection took before the tree.
    fn chain_of(&self, graph: &Graph, profile: &StoredProfile) -> Chain {
        let Some(route_id) = route_id_of(&profile.fields) else {
            return Chain::Direct;
        };
        let Some(route) = graph.routes.iter().find(|r| r.id == route_id) else {
            return Chain::Nothing;
        };
        match RouteFields::of(route).map(|f| f.kind) {
            Ok(RouteKind::System) => Chain::System,
            Ok(RouteKind::Path) => match graph.route_links(route) {
                Ok(links) if path_reads(&links) => Chain::Links(links),
                _ => Chain::Nothing,
            },
            Err(_) => Chain::Nothing,
        }
    }

    /// Migrates the things of `owner` (all with `None`) that have no line yet to the connection
    /// tree in one transaction (see the module docs). Returns what it did.
    pub fn migrate_to_tree(
        &self,
        owner: Option<&Ownership>,
        now_ms: u64,
    ) -> Result<TreeMigration, ProfileError> {
        let graph = self.graph()?;
        let tree = self.tree()?;
        let in_scope = |o: &Ownership| owner.is_none_or(|w| w == o);
        let mut planner = Planner {
            graph: &graph,
            lines: BTreeMap::new(),
            copies_of: BTreeMap::new(),
            new_rows: Vec::new(),
            hosts: graph.hosts.values().cloned().collect(),
            proxies: graph.proxies.values().cloned().collect(),
            profile_updates: BTreeMap::new(),
            report: TreeMigration::default(),
            now_ms,
        };
        for (thing, row) in &tree.lines {
            if let Ok(line) = LineFields::of(row) {
                planner.lines.insert(
                    thing.clone(),
                    Planned {
                        line,
                        secrets: Vec::new(),
                        stored: true,
                    },
                );
            }
        }
        let mut profiles: Vec<&StoredProfile> = graph
            .profiles
            .iter()
            .filter(|p| in_scope(&p.owner))
            .filter(|p| {
                !planner
                    .lines
                    .contains_key(&Thing::Connection { id: p.id.clone() })
            })
            .collect();
        // Direct ones first: the original keeps the way most profiles knew it by.
        profiles.sort_by_key(|p| (route_id_of(&p.fields).is_some(), p.id.clone()));
        for profile in profiles {
            let conn = Thing::Connection {
                id: profile.id.clone(),
            };
            let docker_host = (profile.tool == "docker" && super::docker::is_ssh(&profile.fields))
                .then(|| super::ssh_hosts::host_id_of(&profile.fields))
                .flatten()
                .filter(|h| graph.hosts.contains_key(*h))
                .map(|h| Thing::SshHost { id: h.to_owned() });
            let chain = self.chain_of(&graph, profile);
            // The thing the last hop reaches: the Docker host, or the connection itself.
            let end = docker_host.clone().unwrap_or_else(|| conn.clone());
            let reached: Option<Thing> = match chain {
                Chain::Nothing => {
                    planner.report.unreached.push(profile.name.clone());
                    planner.lines.insert(
                        conn.clone(),
                        Planned {
                            line: simple(&conn, None, LineMethod::Tcp),
                            secrets: Vec::new(),
                            stored: false,
                        },
                    );
                    None
                }
                Chain::Direct | Chain::System => {
                    let method = if matches!(chain, Chain::System) {
                        LineMethod::SystemProxy
                    } else {
                        LineMethod::Tcp
                    };
                    let line = simple(&end, Some(Parent::Server), method);
                    Some(planner.assign(&end, line, Vec::new()))
                }
                Chain::Links(links) => {
                    let mut parent = Parent::Server;
                    let mut last = None;
                    for (i, (link_id, link)) in links.iter().enumerate() {
                        let to = if i + 1 == links.len() {
                            end.clone()
                        } else {
                            match node_thing(&link.to) {
                                Some(t) => t,
                                None => break,
                            }
                        };
                        let secrets: Vec<(String, Secret)> = self
                            .open(&SecretOwner::link(link_id))?
                            .into_iter()
                            .collect();
                        let line = line_of_link(&to, parent.clone(), link);
                        let took = planner.assign(&to, line, secrets);
                        if let Some(next) = took.as_parent() {
                            parent = next;
                        }
                        last = Some(took);
                    }
                    last
                }
            };
            // Docker over SSH becomes a unix socket on the host it logs into (or that host's
            // copy), reached from it over an SSH channel: its `sshHostId` becomes the line's
            // `from` (TSK-212).
            if let (Some(_), Some(Thing::SshHost { id })) = (&docker_host, &reached) {
                let line = simple(
                    &conn,
                    Some(Parent::SshHost { id: id.clone() }),
                    LineMethod::SshChannel,
                );
                planner.assign(&conn, line, Vec::new());
                planner.make_socket(profile);
            }
            if profile.fields.get(ROUTE_FIELD).is_some() {
                let mut next = planner
                    .profile_updates
                    .get(&profile.id)
                    .cloned()
                    .unwrap_or_else(|| profile.clone());
                if let Some(fields) = next.fields.as_object_mut() {
                    fields.remove(ROUTE_FIELD);
                }
                planner.profile_updates.insert(profile.id.clone(), next);
            }
            planner.report.connections += 1;
        }
        // Docker over SSH saved with its line already (from its host, over an SSH channel): only
        // the record becomes a socket.
        for profile in graph.profiles.iter().filter(|p| in_scope(&p.owner)) {
            let host = (profile.tool == "docker" && super::docker::is_ssh(&profile.fields))
                .then(|| super::ssh_hosts::host_id_of(&profile.fields))
                .flatten();
            let line = tree.line(&Thing::Connection {
                id: profile.id.clone(),
            });
            if let (Some(host), Some(line)) = (host, line)
                && line.method == LineMethod::SshChannel
                && line.from
                    == Some(Parent::SshHost {
                        id: host.to_owned(),
                    })
            {
                planner.make_socket(profile);
            }
        }
        // Lines drawn on the map that no route uses, into a thing that has none yet.
        let used: BTreeSet<String> = graph
            .routes
            .iter()
            .filter_map(|r| RouteFields::of(r).ok())
            .flat_map(|f| f.links)
            .collect();
        loop {
            let mut into: BTreeMap<Thing, Vec<(&String, LinkFields)>> = BTreeMap::new();
            for (id, row) in &graph.links {
                if used.contains(id) || !in_scope(&row.owner) {
                    continue;
                }
                if let Ok(link) = LinkFields::of(row)
                    && let Some(to) = node_thing(&link.to)
                    && !planner.lines.contains_key(&to)
                {
                    into.entry(to).or_default().push((id, link));
                }
            }
            let mut adopted = false;
            for (to, links) in into {
                let [(id, link)] = links.as_slice() else {
                    continue;
                };
                let parent = match node_thing(&link.from) {
                    None if link.from == Node::Server => Parent::Server,
                    Some(from) if planner.lines.contains_key(&from) => match from.as_parent() {
                        Some(p) => p,
                        None => continue,
                    },
                    _ => continue,
                };
                let secrets = self
                    .open(&SecretOwner::link(id.as_str()))?
                    .into_iter()
                    .collect();
                let line = line_of_link(&to, parent, link);
                planner.assign(&to, line, secrets);
                adopted = true;
            }
            if !adopted {
                break;
            }
        }
        // Every other SSH host and proxy: this server over TCP, as its Test dialled.
        let rest: Vec<Thing> = graph
            .hosts
            .values()
            .filter(|r| in_scope(&r.owner))
            .map(|r| Thing::SshHost { id: r.id.clone() })
            .chain(
                graph
                    .proxies
                    .values()
                    .filter(|r| in_scope(&r.owner))
                    .map(|r| Thing::Proxy { id: r.id.clone() }),
            )
            .filter(|t| !planner.lines.contains_key(t))
            .collect();
        for thing in rest {
            let line = simple(&thing, Some(Parent::Server), LineMethod::Tcp);
            planner.assign(&thing, line, Vec::new());
        }
        self.write_migration(owner, planner)
    }

    /// Writes what the planner made, in one transaction.
    fn write_migration(
        &self,
        owner: Option<&Ownership>,
        planner: Planner<'_>,
    ) -> Result<TreeMigration, ProfileError> {
        let now_ms = planner.now_ms;
        let in_scope = |o: &Ownership| owner.is_none_or(|w| w == o);
        // The copies' secrets, opened before the write.
        let mut copy_secrets = Vec::new();
        for (row, original) in &planner.new_rows {
            let (from, to) = match original {
                Thing::Proxy { id } => (SecretOwner::proxy(id), SecretOwner::proxy(&row.id)),
                Thing::SshHost { id } => {
                    (SecretOwner::ssh_host(id), SecretOwner::ssh_host(&row.id))
                }
                Thing::Connection { .. } => continue,
            };
            let values: Vec<(String, Secret)> = self.open(&from)?.into_iter().collect();
            copy_secrets.push((to, values));
        }
        let mut report = planner.report;
        let graph = planner.graph;
        self.store.write(|write| {
            for route in graph.routes.iter().filter(|r| in_scope(&r.owner)) {
                backup_tree_in(write, &format!("route/{}", route.id), route)?;
            }
            for link in graph.links.values().filter(|r| in_scope(&r.owner)) {
                backup_tree_in(write, &format!("link/{}", link.id), link)?;
            }
            for (row, original) in &planner.new_rows {
                let def = match original {
                    Thing::Proxy { .. } => PROXIES,
                    _ => SSH_HOSTS,
                };
                table::put_in(write, def, row.clone(), None)?;
            }
            for (owner, values) in &copy_secrets {
                self.write_secrets(write, owner, values, &[], BY, now_ms)?;
            }
            for (thing, planned) in &planner.lines {
                if planned.stored {
                    continue;
                }
                let thing_owner = match thing {
                    Thing::Connection { id } => graph.profiles.iter().find(|p| p.id == *id),
                    Thing::SshHost { id } => planner.hosts.iter().find(|r| r.id == *id),
                    Thing::Proxy { id } => planner.proxies.iter().find(|r| r.id == *id),
                }
                .map(|r| r.owner.clone())
                .ok_or(WriteError::Missing)?;
                let key = thing.key();
                let fields = serde_json::to_value(&planned.line)
                    .map_err(|e| WriteError::Store(e.to_string()))?;
                let mut row = self.new_row(BY, LINE_TOOL, thing_owner, key.clone(), fields, now_ms);
                row.id = key.clone();
                row.name = key.clone();
                table::put_in(write, LINES, row, None)?;
                self.write_secrets(
                    write,
                    &SecretOwner::line(key),
                    &planned.secrets,
                    &[],
                    BY,
                    now_ms,
                )?;
                report.lines += 1;
            }
            for (id, next) in &planner.profile_updates {
                let Some(before) = graph.profiles.iter().find(|p| p.id == *id) else {
                    continue;
                };
                table::backup_in(write, before)?;
                let mut next = next.clone();
                next.updated_at = now_text(now_ms);
                next.updated_by = BY.into();
                table::put_in(write, PROFILES, next, Some(before.etag))?;
            }
            Ok(())
        })?;
        Ok(report)
    }
}

/// Keeps a route or a link the migration replaced ([`TREE_BACKUP`]); a copy kept already stays.
fn backup_tree_in(
    write: &redb::WriteTransaction,
    key: &str,
    row: &StoredProfile,
) -> Result<(), WriteError> {
    let mut t = write
        .open_table(TREE_BACKUP)
        .map_err(|e| WriteError::Store(e.to_string()))?;
    if t.get(key)
        .map_err(|e| WriteError::Store(e.to_string()))?
        .is_some()
    {
        return Ok(());
    }
    let bytes = serde_json::to_vec(row).map_err(|e| WriteError::Store(e.to_string()))?;
    t.insert(key, bytes.as_slice())
        .map_err(|e| WriteError::Store(e.to_string()))?;
    Ok(())
}

/// Whether a route's links are a path from this server to the target.
fn path_reads(links: &[(String, LinkFields)]) -> bool {
    let mut at = Node::Server;
    for (i, (_, link)) in links.iter().enumerate() {
        if link.from != at || (link.to == Node::Target) != (i + 1 == links.len()) {
            return false;
        }
        at = link.to.clone();
    }
    at == Node::Target
}

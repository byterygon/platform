//! The lines of the connection tree as the service saves, checks and resolves them (DOC-29,
//! TSK-211; the model is [`super::tree`]).
//!
//! - **The wire.** A line travels in the save call of the thing it goes into
//!   (`profiles.create`/`update`, `sshHosts.create`/`update`, `proxies.create`/`update`, and the
//!   moves), so "a connection's own Reached from removes its secrets unless the same save sets
//!   them" holds in one transaction. Left out, the line stays as it is. `lines.confirm` confirms
//!   a command line.
//! - **A thing without a line** keeps today's behaviour (its route, or Direct) until the
//!   migration gives every thing one (TSK-213). A thing above another is never read that way:
//!   without a line it is unreached ([`super::tree::PathError::Unreached`]).
//! - **Checks.** Each line is checked by itself before the write (method, fields, host access)
//!   and against the tree read in the write (owner, loop, length, net-route's shape), so two
//!   saves at once cannot make a loop.
//! - **Confirmation** (DOC-23 (bm)): a command or SSH command line starts not confirmed, and a
//!   changed one is not confirmed again; nothing below it is tested or connected until a person
//!   confirms it. A confirmation is never handed to another owner.
//! - **Host access** (DOC-23 (bn)): saving or confirming a local command or a system-proxy line,
//!   or changing one, needs `profiles.hostAccess`.

use std::collections::{BTreeMap, BTreeSet};

use ambidex::{Ctx, rpc};
use schemars::JsonSchema;
use security_types::Principal;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use super::routes::{EnvInput, LinkConfirmation, Resolution, User, route_id_of, takes_routes};
use super::routes_api::EnvView;
use super::table::{self, LINES, Ownership, StoredProfile, WriteError};
use super::tree::{LINE_TOOL, LineFields, LineMethod, LineSpec, Parent, Thing, Tree};
use super::{Access, ProfileError, ProfileService, invalid, now_text};
use crate::core::{Empty, ToolError, ToolResult};
use crate::secrets::{Owner as SecretOwner, Secret};

// ---- the wire --------------------------------------------------------------------------------

/// A thing's Reached from, as a save sends it.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LineInput {
    /// This server, an SSH host or a proxy of the thing's owner; `null`: reached from nothing.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub from: Option<Parent>,
    pub method: LineMethod,
    /// `command`: the program (an absolute path or a name on the server's `PATH`).
    #[serde(default)]
    #[ts(optional = nullable)]
    pub program: Option<String>,
    /// `command`: the arguments; `{host}` and `{port}` are the next address.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub args: Option<Vec<String>>,
    /// `command`: extra variables; a secret's value is write-only, `null` keeps the stored one.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub env: Option<Vec<EnvInput>>,
    #[serde(default)]
    #[ts(optional = nullable)]
    pub cwd: Option<String>,
    /// `sshCommand`: the line run on the host.
    #[serde(default)]
    #[ts(optional = nullable)]
    pub command: Option<String>,
}

impl std::fmt::Debug for LineInput {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("LineInput")
            .field("from", &self.from)
            .field("method", &self.method)
            .finish_non_exhaustive()
    }
}

impl LineInput {
    pub fn spec(&self) -> LineSpec {
        LineSpec {
            from: self.from.clone(),
            method: self.method,
            program: self.program.clone(),
            args: self.args.clone().unwrap_or_default(),
            env: self.env.clone().unwrap_or_default(),
            cwd: self.cwd.clone(),
            command: self.command.clone(),
        }
    }
}

/// A thing's Reached from as the caller may see it: never a secret value.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct LineView {
    /// `null`: reached from nothing.
    pub from: Option<Parent>,
    pub method: LineMethod,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub program: Option<String>,
    pub args: Vec<String>,
    pub env: Vec<EnvView>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub cwd: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub command: Option<String>,
    /// A command (local or on the host) a person must confirm before anything below it runs.
    pub needs_confirmation: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub confirmed: Option<LinkConfirmation>,
    /// What `lines.confirm` names: it confirms only the line read.
    pub etag: String,
}

/// `lines.confirm`: the thing whose Reached from a person read.
#[derive(Debug, Clone, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LineConfirmInput {
    pub thing: Thing,
    /// The line's etag as the form read it: a line changed since is not confirmed unread.
    pub etag: String,
}

/// `lines.impact`: the thing whose line or address a save is about to change.
#[derive(Debug, Clone, Deserialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ImpactInput {
    pub thing: Thing,
}

/// One thing below another, as the caller sees it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ImpactItem {
    pub thing: Thing,
    pub name: String,
    /// `sshHost`, `proxy`, or the connection's tool.
    pub tool: String,
}

/// What a change of a thing's line or address reaches (DOC-29's impact check).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ImpactOutput {
    /// Everything below it that the caller sees.
    pub affected: Vec<ImpactItem>,
    /// How many more are below it that the caller does not see.
    pub hidden: u32,
    /// All of them: what the save names as `impactSeen`.
    pub total: u32,
}

/// The procedures of lines themselves (a line is saved with its thing).
pub struct LinesApi(pub Option<std::sync::Arc<ProfileService>>);

#[rpc::router(namespace = "lines")]
impl LinesApi {
    /// Confirms the command of a thing's Reached from (a local command or an SSH command), as the
    /// form showed it: until then nothing below it is tested or connected. A local command needs
    /// `profiles.hostAccess`.
    /// What a change of the thing's line or address reaches: the things below it the caller sees
    /// and a count of the others. A save that changes either names `total` as `impactSeen`.
    #[rpc::query(perm = "profiles.personal", risk = Risk::Read)]
    async fn impact(&self, ctx: Ctx, input: ImpactInput) -> ToolResult<ImpactOutput> {
        let s = super::routes_api::service(&self.0)?;
        let p = ctx.principal().clone();
        Ok(super::routes_api::blocking(move || s.impact(&p, &input.thing)).await?)
    }

    #[rpc::mutation(perm = "profiles.personal", risk = Risk::Write)]
    async fn confirm(&self, ctx: Ctx, input: LineConfirmInput) -> ToolResult<Empty> {
        let s = super::routes_api::service(&self.0)?;
        let p = ctx.principal().clone();
        let etag = super::routes_api::etag_of(&input.etag)?;
        super::routes_api::blocking(move || {
            s.confirm_line(&p, &input.thing, etag, security_types::unix_now_ms())
        })
        .await?;
        Ok(Empty {})
    }

    /// After an import of an export file that has routes: gives the caller's own things that
    /// have no Reached from their line, as the migration does (DOC-29 "Migration"). Nothing
    /// of anyone else is touched, and a thing with a line stays as it is.
    #[rpc::mutation(perm = "profiles.personal", risk = Risk::Write)]
    async fn adopt(&self, ctx: Ctx, _input: Empty) -> ToolResult<Empty> {
        let s = super::routes_api::service(&self.0)?;
        let user = ctx.principal().id.clone();
        super::routes_api::blocking(move || {
            s.migrate_to_tree(
                Some(&Ownership::Personal { user }),
                security_types::unix_now_ms(),
            )
        })
        .await?;
        Ok(Empty {})
    }
}

// ---- planning a line -------------------------------------------------------------------------

/// A line checked by itself, ready for [`ProfileService::write_line_in`]: its fields, the secret
/// variables to set and the stored ones to remove.
pub(crate) struct PlannedLine {
    pub fields: LineFields,
    set: Vec<(String, Secret)>,
    remove: Vec<String>,
}

/// Whether two lines take the same way (from, method, settings), whatever their confirmation.
fn same_way(a: Option<&LineFields>, b: Option<&LineFields>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => a.same_as(&LineFields {
            to: a.to.clone(),
            ..b.clone()
        }),
        (None, None) => true,
        _ => false,
    }
}

impl ProfileService {
    /// The lines with the things they join, read now.
    pub fn tree(&self) -> Result<Tree, ProfileError> {
        Ok(Tree::of(
            self.store.rows(LINES)?,
            self.store.ssh_hosts()?,
            self.store.rows(super::table::PROXIES)?,
            self.store.profiles()?,
        ))
    }

    /// The line into a thing, as stored.
    pub fn line_of(&self, thing: &Thing) -> Result<Option<LineFields>, ProfileError> {
        self.store
            .row(LINES, &thing.key())?
            .map(|row| LineFields::of(&row))
            .transpose()
    }

    /// The line `spec` makes into `thing`, checked by itself: the method and fields, the host
    /// access a local command or the system proxy needs, the confirmation kept when nothing it
    /// runs changed, and the secret variables (a value given, or the one stored under the same
    /// name).
    pub(crate) fn plan_line(
        &self,
        p: &Principal,
        thing: &Thing,
        spec: &LineSpec,
    ) -> Result<PlannedLine, ProfileError> {
        let current = self.line_of(thing)?;
        let (mut fields, given) = LineFields::of_spec(thing, spec)?;
        let unchanged = current.as_ref().is_some_and(|c| c.same_as(&fields));
        let local = fields.method.needs_host_access()
            || current
                .as_ref()
                .is_some_and(|c| c.method.needs_host_access());
        if local && !unchanged {
            self.may_reach_host(p)?;
        }
        if unchanged {
            fields.confirmed = current.and_then(|c| c.confirmed);
        }
        let stored: BTreeSet<String> = self
            .vault
            .status(&self.store, &SecretOwner::line(thing.key()))?
            .into_iter()
            .map(|s| s.field)
            .collect();
        let wanted: BTreeSet<String> = fields
            .env
            .iter()
            .filter(|v| v.secret)
            .map(|v| format!("env.{}", v.name))
            .collect();
        let mut set: Vec<(String, Secret)> = given
            .into_iter()
            .map(|(k, v)| (k, Secret::new(v.into_bytes())))
            .collect();
        for field in &wanted {
            if !set.iter().any(|(k, _)| k == field) && !stored.contains(field) {
                return Err(invalid(
                    "line.env",
                    format!(
                        "enter the value of the secret variable {}",
                        field.trim_start_matches("env.")
                    ),
                ));
            }
        }
        set.sort_by(|a, b| a.0.cmp(&b.0));
        let remove = stored.difference(&wanted).cloned().collect();
        Ok(PlannedLine {
            fields,
            set,
            remove,
        })
    }

    /// Writes a planned line of `owner` in `write`, after checking it against the tree read in
    /// the same write (the thing's own row is already in it). A refusal is left in `refused`
    /// and the write fails as stale; the caller answers `refused` instead.
    pub(crate) fn write_line_in(
        &self,
        write: &redb::WriteTransaction,
        by: &str,
        owner: &Ownership,
        planned: PlannedLine,
        refused: &mut Option<ProfileError>,
        now_ms: u64,
    ) -> Result<(), WriteError> {
        let tree = Tree::in_write(write)?;
        if let Err(e) = tree.check_line(owner, &planned.fields) {
            *refused = Some(e);
            return Err(WriteError::Stale);
        }
        let key = planned.fields.to.key();
        let fields =
            serde_json::to_value(&planned.fields).map_err(|e| WriteError::Store(e.to_string()))?;
        let current = tree.lines.get(&planned.fields.to);
        let (row, expected) = match current {
            Some(row) => {
                let mut next = row.clone();
                next.fields = fields;
                next.owner = owner.clone();
                next.updated_at = now_text(now_ms);
                next.updated_by = by.to_owned();
                (next, Some(row.etag))
            }
            None => {
                let mut row =
                    self.new_row(by, LINE_TOOL, owner.clone(), key.clone(), fields, now_ms);
                row.id = key.clone();
                row.name = key.clone();
                (row, None)
            }
        };
        table::put_in(write, LINES, row, expected)?;
        let remove: Vec<&str> = planned.remove.iter().map(String::as_str).collect();
        self.write_secrets(
            write,
            &SecretOwner::line(key),
            &planned.set,
            &remove,
            by,
            now_ms,
        )?;
        Ok(())
    }

    /// Deletes the line into a thing with its secrets, in `write` (the thing is being deleted).
    pub(crate) fn delete_line_in(
        write: &redb::WriteTransaction,
        thing: &Thing,
    ) -> Result<(), WriteError> {
        table::delete_in(write, LINES, &SecretOwner::line(thing.key()))?;
        Ok(())
    }

    /// The things reached from `parent`, and whether `p` sees each (a delete or a move is
    /// refused while there are any).
    pub(crate) fn reached_from(&self, p: &Principal, parent: &Parent, tree: &Tree) -> Vec<User> {
        tree.children(parent)
            .into_iter()
            .map(|thing| {
                let row = tree.row(&thing);
                User {
                    id: row.map_or_else(String::new, |r| r.id.clone()),
                    tool: row.map_or_else(|| "sshHost".into(), |r| r.tool.clone()),
                    name: tree.name(&thing),
                    visible: row
                        .is_some_and(|r| self.thing_access(p, &thing, r, tree) > Access::None),
                }
            })
            .collect()
    }

    /// What `p` may do with a thing's row.
    pub(crate) fn thing_access(
        &self,
        p: &Principal,
        thing: &Thing,
        row: &StoredProfile,
        tree: &Tree,
    ) -> Access {
        match thing {
            Thing::Connection { .. } => self.access(p, row),
            Thing::SshHost { .. } | Thing::Proxy { .. } => {
                self.owned_access(p, &row.owner, || self.uses_below(p, thing, tree))
            }
        }
    }

    /// Whether `p` may use a connection below a thing (who uses one sees what it goes through,
    /// never its secrets).
    pub(crate) fn uses_below(&self, p: &Principal, thing: &Thing, tree: &Tree) -> bool {
        tree.below(thing).iter().any(|t| match t {
            Thing::Connection { id } => tree
                .profiles
                .get(id)
                .is_some_and(|profile| self.access(p, profile).may_use()),
            _ => false,
        })
    }

    /// The line of a thing as `p` sees it (none for another user's personal thing seen as
    /// metadata).
    pub fn line_view(
        &self,
        thing: &Thing,
        access: Access,
    ) -> Result<Option<LineView>, ProfileError> {
        if access == Access::Metadata {
            return Ok(None);
        }
        let Some(row) = self.store.row(LINES, &thing.key())? else {
            return Ok(None);
        };
        let line = LineFields::of(&row)?;
        let stored: BTreeSet<String> = self
            .vault
            .status(&self.store, &SecretOwner::line(thing.key()))?
            .into_iter()
            .map(|s| s.field)
            .collect();
        Ok(Some(LineView {
            env: line
                .env
                .iter()
                .map(|v| EnvView {
                    name: v.name.clone(),
                    secret: v.secret,
                    value: if v.secret { None } else { v.value.clone() },
                    set: !v.secret || stored.contains(&format!("env.{}", v.name)),
                })
                .collect(),
            needs_confirmation: line.method.needs_confirmation(),
            from: line.from,
            method: line.method,
            program: line.program,
            args: line.args,
            cwd: line.cwd,
            command: line.command,
            confirmed: line.confirmed,
            etag: row.etag.to_string(),
        }))
    }

    /// The row of a thing with `p`'s access to it (not found when `p` does not see it).
    fn thing_row(
        &self,
        p: &Principal,
        thing: &Thing,
    ) -> Result<(StoredProfile, Access), ProfileError> {
        match thing {
            Thing::Connection { id } => self.get(p, id),
            Thing::SshHost { id } => self.get_host(p, id),
            Thing::Proxy { id } => self.get_proxy(p, id).map(|(row, access, _)| (row, access)),
        }
    }

    /// The event a change of a thing's line sends: the thing's own.
    fn thing_changed(&self, thing: &Thing, row: &StoredProfile) {
        match thing {
            Thing::Connection { .. } => self.changed(row),
            Thing::SshHost { .. } => self.host_changed(row),
            Thing::Proxy { .. } => self.proxy_changed(row),
        }
    }

    /// `lines.confirm`: a person read the command of the line into `thing` as the form showed
    /// it and lets it run. A local command needs `profiles.hostAccess`.
    pub fn confirm_line(
        &self,
        p: &Principal,
        thing: &Thing,
        etag: u64,
        now_ms: u64,
    ) -> Result<(), ProfileError> {
        let (row, access) = self.thing_row(p, thing)?;
        if !access.may_edit() {
            return Err(ProfileError::Forbidden(
                "you may not confirm how this is reached".into(),
            ));
        }
        let line_row = self
            .store
            .row(LINES, &thing.key())?
            .ok_or_else(|| invalid("thing", "it has no Reached from to confirm"))?;
        if line_row.etag != etag {
            return Err(ProfileError::Conflict(
                "how this is reached changed since it was read: read it again before confirming"
                    .into(),
            ));
        }
        let mut fields = LineFields::of(&line_row)?;
        if !fields.method.needs_confirmation() {
            return Err(invalid(
                "thing",
                "its Reached from runs no command to confirm",
            ));
        }
        if fields.method.needs_host_access() {
            self.may_reach_host(p)?;
        }
        if fields.confirmed.is_some() {
            return Ok(());
        }
        let at = now_text(now_ms);
        fields.confirmed = Some(LinkConfirmation {
            by: p.id.clone(),
            at: at.clone(),
        });
        let mut next = line_row.clone();
        next.fields = serde_json::to_value(&fields).unwrap_or_default();
        next.updated_at = at;
        next.updated_by = p.id.clone();
        // At the etag read: a change in between is refused, never confirmed unread.
        self.store.put_row(LINES, next, Some(etag), |_, _| Ok(()))?;
        self.thing_changed(thing, &row);
        Ok(())
    }

    /// `lines.impact`: everything below a thing `p` sees, as `p` sees it.
    pub fn impact(&self, p: &Principal, thing: &Thing) -> Result<ImpactOutput, ProfileError> {
        self.thing_row(p, thing)?;
        let tree = self.tree()?;
        let below = tree.below(thing);
        let mut affected = Vec::new();
        for t in &below {
            let Some(row) = tree.row(t) else { continue };
            if self.thing_access(p, t, row, &tree) > Access::None {
                affected.push(ImpactItem {
                    thing: t.clone(),
                    name: row.name.clone(),
                    tool: row.tool.clone(),
                });
            }
        }
        affected.sort_by(|a, b| a.name.cmp(&b.name));
        let total = u32::try_from(below.len()).unwrap_or(u32::MAX);
        let shown = u32::try_from(affected.len()).unwrap_or(u32::MAX);
        Ok(ImpactOutput {
            affected,
            hidden: total - shown,
            total,
        })
    }

    /// Whether a save of an SSH host or a proxy changes the way to what is below it: another
    /// address, or a line that takes another way (a thing without one was reached Direct).
    pub(crate) fn changes_the_way(
        &self,
        thing: &Thing,
        planned: Option<&PlannedLine>,
        address_changed: bool,
    ) -> Result<bool, ProfileError> {
        if address_changed {
            return Ok(true);
        }
        let Some(planned) = planned else {
            return Ok(false);
        };
        let stored = self.line_of(thing)?;
        let legacy = LineFields::of_spec(thing, &LineSpec::direct())?.0;
        Ok(own_line_changed(
            stored.as_ref(),
            Some(&legacy),
            &planned.fields,
        ))
    }

    /// The impact check (DOC-29), in the write: a change of the way to things below `thing` is
    /// saved only when the person saw them all, `seen` being the `total` `lines.impact` answered.
    /// A refusal is left in `refused`.
    pub(crate) fn check_impact_in(
        &self,
        write: &redb::WriteTransaction,
        thing: &Thing,
        seen: Option<u32>,
        refused: &mut Option<ProfileError>,
    ) -> Result<(), WriteError> {
        let tree = Tree::in_write(write)?;
        let below = u32::try_from(tree.below(thing).len()).unwrap_or(u32::MAX);
        if below > 0 && seen != Some(below) {
            *refused = Some(ProfileError::Conflict(format!(
                "{below} reached through {} would take another way: show what this changes \
                 (lines.impact) and save again with impactSeen",
                tree.name(thing)
            )));
            return Err(WriteError::Stale);
        }
        Ok(())
    }

    /// How a stored connection goes out: its Reached from when it has one, else its route
    /// (`None`: Direct). What connect resolves, and what the migration must keep.
    pub fn resolve_path(
        &self,
        profile: &StoredProfile,
    ) -> Result<Option<Resolution>, ProfileError> {
        match self.line_resolution(&Thing::Connection {
            id: profile.id.clone(),
        })? {
            Some(route) => Ok(route),
            None => self.route_plan(&profile.tool, &profile.owner, &profile.fields),
        }
    }

    /// How a connection of `system` goes out along `route` (Direct without one).
    pub fn via(
        &self,
        system: &str,
        route: Option<Resolution>,
    ) -> Result<crate::core::route::Via, ToolError> {
        self.hub.via(system, route)
    }

    /// Opens the secrets of one owner (the hop builders' [`super::tree::Open`]).
    fn open_owner(&self, owner: &SecretOwner) -> Result<BTreeMap<String, Secret>, ProfileError> {
        self.open(owner)
    }

    /// How a stored thing with a line is reached, for a connection or a test: `None` when it has
    /// no line (today's route, or Direct, decides), `Some(None)` for this server over TCP.
    pub(crate) fn line_resolution(
        &self,
        thing: &Thing,
    ) -> Result<Option<Option<Resolution>>, ProfileError> {
        // Whether it has a line is the stored row's to say: a row that does not read is an
        // error, never a fall back to the route or Direct.
        let Some(line) = self.line_of(thing)? else {
            return Ok(None);
        };
        let tree = self.tree()?;
        if let Thing::Connection { id } = thing
            && let Some(profile) = tree.profiles.get(id)
        {
            check_connection_line(&profile.tool, &profile.fields, &line)?;
        }
        Ok(Some(tree.resolve(thing, &|o| self.open_owner(o))?))
    }

    /// A form's draft Reached from resolved for its Test: the draft `spec` in place of the
    /// stored line of `thing`, whose row is `row` (the stored one with the draft's fields, or one
    /// made up for a thing not saved yet). A line the person typed (another than the stored one)
    /// runs without a stored confirmation, as a draft route did: they are reading it; the stored
    /// line, unchanged, needs its own. The draft's secret variables are those given, then the
    /// stored ones when `keep_stored`. Returns the resolution and whether the draft takes another
    /// way than the stored line, or than `legacy` (the way the stored thing took before the
    /// tree) when it has none: the caller then sends none of the stored secrets.
    pub(crate) fn draft_resolution(
        &self,
        p: &Principal,
        thing: &Thing,
        row: StoredProfile,
        spec: &LineSpec,
        keep_stored: bool,
        legacy: Option<&LineFields>,
    ) -> Result<(Option<Resolution>, bool), ProfileError> {
        let (mut fields, given) = LineFields::of_spec(thing, spec)?;
        if fields.method.needs_host_access() {
            self.may_reach_host(p)?;
        }
        let stored = self.line_of(thing)?;
        let other_way = own_line_changed(stored.as_ref(), legacy, &fields);
        match &stored {
            Some(s) if s.same_as(&fields) => fields.confirmed = s.confirmed.clone(),
            _ => {
                fields.confirmed = Some(LinkConfirmation {
                    by: p.id.clone(),
                    at: "draft".into(),
                });
            }
        }
        if let Thing::Connection { .. } = thing {
            check_connection_line(&row.tool, &row.fields, &fields)?;
        }
        let owner = row.owner.clone();
        let mut tree = self.tree()?;
        match thing {
            Thing::Connection { id } => tree.profiles.insert(id.clone(), row.clone()),
            Thing::SshHost { id } => tree.hosts.insert(id.clone(), row.clone()),
            Thing::Proxy { id } => tree.proxies.insert(id.clone(), row.clone()),
        };
        tree.check_line(&owner, &fields)?;
        let line_row = StoredProfile {
            id: thing.key(),
            tool: LINE_TOOL.into(),
            fields: serde_json::to_value(&fields).unwrap_or_default(),
            ..row
        };
        let tree = tree.with(line_row)?;
        let own = SecretOwner::line(thing.key());
        let given: BTreeMap<String, Secret> = given
            .into_iter()
            .map(|(k, v)| (k, Secret::new(v.into_bytes())))
            .collect();
        let open = |o: &SecretOwner| -> Result<BTreeMap<String, Secret>, ProfileError> {
            if *o != own {
                return self.open_owner(o);
            }
            let mut out: BTreeMap<String, Secret> = given
                .iter()
                .map(|(k, v)| (k.clone(), Secret::new(v.expose().to_vec())))
                .collect();
            if keep_stored && !other_way {
                for (k, v) in self.open_owner(o)? {
                    out.entry(k).or_insert(v);
                }
            }
            Ok(out)
        };
        Ok((tree.resolve(thing, &open)?, other_way))
    }

    /// The line a moved thing takes to its new owner: `spec` when given (not confirmed: a
    /// confirmation is never handed to another owner), else [`handed_line`].
    pub(crate) fn moved_line(
        &self,
        p: &Principal,
        thing: &Thing,
        spec: Option<&LineSpec>,
        tree: &Tree,
    ) -> Result<Option<PlannedLine>, ProfileError> {
        match spec {
            Some(spec) => {
                let mut planned = self.plan_line(p, thing, spec)?;
                planned.fields.confirmed = None;
                Ok(Some(planned))
            }
            None => handed_line(thing, false, tree),
        }
    }

    /// The Reached from of a duplicate: the source's when the copy has its owner and its
    /// secrets (a command's secret values come along, its confirmation does not), else reached
    /// from nothing (never Direct on its own). `None` when the source has no line.
    pub(crate) fn duplicate_line(
        &self,
        source: &Thing,
        copy_all: bool,
    ) -> Result<Option<LineSpec>, ProfileError> {
        let Some(line) = self.line_of(source)? else {
            return Ok(None);
        };
        if !copy_all {
            return Ok(Some(LineSpec::nothing()));
        }
        let secrets = self.open_owner(&SecretOwner::line(source.key()))?;
        Ok(Some(LineSpec {
            from: line.from,
            method: line.method,
            program: line.program,
            args: line.args,
            env: line
                .env
                .iter()
                .map(|v| EnvInput {
                    name: v.name.clone(),
                    secret: v.secret,
                    value: if v.secret {
                        secrets
                            .get(&format!("env.{}", v.name))
                            .and_then(Secret::as_str)
                            .map(str::to_owned)
                    } else {
                        v.value.clone()
                    },
                })
                .collect(),
            cwd: line.cwd,
            command: line.command,
        }))
    }
}

/// The line a thing keeps when it changes owner without a new one: the one it has, without its
/// confirmation, when it starts at this server; when it starts at a thing of the old owner,
/// refused, or for an administrator's `transfer` reached from nothing ((ag)). Its secret
/// variables stay under the line's key. `None` when it has no line.
pub(crate) fn handed_line(
    thing: &Thing,
    transfer: bool,
    tree: &Tree,
) -> Result<Option<PlannedLine>, ProfileError> {
    let Some(mut line) = tree.line(thing) else {
        return Ok(None);
    };
    line.confirmed = None;
    if let Some(parent) = line.from.as_ref().and_then(Parent::thing) {
        if !transfer {
            return Err(invalid(
                "line",
                format!(
                    "{} is reached from {}, which its new owner does not own: give it a Reached \
                     from of theirs",
                    tree.name(thing),
                    tree.name(&parent)
                ),
            ));
        }
        line = LineFields::of_spec(thing, &LineSpec::nothing())?.0;
    }
    Ok(Some(PlannedLine {
        fields: line,
        set: Vec::new(),
        remove: Vec::new(),
    }))
}

/// The line a connection saved before the tree takes, when it can be told: Direct as this
/// server over TCP, Docker over SSH as an SSH channel from its host. `None` with a route.
pub(crate) fn legacy_line(tool: &str, id: &str, fields: &Value) -> Option<LineFields> {
    if route_id_of(fields).is_some() {
        return None;
    }
    let thing = Thing::Connection { id: id.to_owned() };
    let spec = match super::ssh_hosts::host_id_of(fields) {
        Some(host) if tool == "docker" && super::docker::is_ssh(fields) => LineSpec {
            from: Some(Parent::SshHost {
                id: host.to_owned(),
            }),
            method: LineMethod::SshChannel,
            ..LineSpec::direct()
        },
        _ => LineSpec::direct(),
    };
    LineFields::of_spec(&thing, &spec).ok().map(|(l, _)| l)
}

/// Whether a connection's own line takes another way than it took (its stored line, or what it
/// took before the tree): its secrets then go unless the same save sets them.
pub(crate) fn own_line_changed(
    before: Option<&LineFields>,
    legacy: Option<&LineFields>,
    after: &LineFields,
) -> bool {
    !same_way(before.or(legacy), Some(after))
}

/// What a connection's line must be for its tool: no route beside it; Docker over SSH reached
/// from the SSH host it logs into over an SSH channel; a Docker unix socket from this server over
/// TCP (the server's own socket) or from an SSH host over an SSH channel (that host's, DOC-29
/// "Docker"), never through a proxy or a command; NATS and the echo tool only from this server
/// over TCP (or from nothing) until they can follow a path.
pub(crate) fn check_connection_line(
    tool: &str,
    fields: &Value,
    line: &LineFields,
) -> Result<(), ProfileError> {
    if route_id_of(fields).is_some() {
        return Err(invalid(
            "fields.routeId",
            "a connection with a Reached from names no route: take the route out",
        ));
    }
    let Some(from) = &line.from else {
        return Ok(());
    };
    if tool == "docker" && super::docker::is_ssh(fields) {
        let host = super::ssh_hosts::host_id_of(fields);
        let fits = line.method == LineMethod::SshChannel
            && matches!(from, Parent::SshHost { id } if Some(id.as_str()) == host);
        if !fits {
            return Err(invalid(
                "line.from",
                "Docker over SSH is reached from the SSH host it logs into, over an SSH channel",
            ));
        }
        return Ok(());
    }
    if tool == "docker" && super::docker::transport(fields) == Some("socket") {
        return match (from, line.method) {
            (Parent::Server, LineMethod::Tcp)
            | (Parent::SshHost { .. }, LineMethod::SshChannel) => Ok(()),
            (Parent::Proxy { .. }, _) => Err(invalid(
                "line.from",
                "a proxy cannot open a unix socket: choose an SSH host, or this server for a \
                 socket on its own machine. For an Engine behind a proxy, use TCP",
            )),
            (Parent::SshHost { .. }, _) => Err(invalid(
                "line.method",
                "an SSH host opens a unix socket over an SSH channel, not a command",
            )),
            (Parent::Server, _) => Err(invalid(
                "line.method",
                "a unix socket is on this server's own machine or on an SSH host: a command or \
                 the system proxy cannot open one",
            )),
        };
    }
    let direct = *from == Parent::Server && line.method == LineMethod::Tcp;
    if !direct && takes_routes(tool, fields).is_err() {
        return Err(invalid(
            "line.from",
            "this tool cannot follow a path yet: it is reached from this server over TCP",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn line(id: &str, spec: &LineSpec) -> LineFields {
        LineFields::of_spec(&Thing::Connection { id: id.into() }, spec)
            .unwrap()
            .0
    }

    fn from_host(id: &str, method: LineMethod) -> LineSpec {
        LineSpec {
            from: Some(Parent::SshHost { id: id.into() }),
            method,
            ..LineSpec::direct()
        }
    }

    #[test]
    fn a_connection_s_line_fits_its_tool() {
        let docker = json!({ "transport": "ssh", "sshHostId": "c" });
        let on_c = line("D", &from_host("c", LineMethod::SshChannel));
        assert!(check_connection_line("docker", &docker, &on_c).is_ok());
        let on_b = line("D", &from_host("b", LineMethod::SshChannel));
        assert!(check_connection_line("docker", &docker, &on_b).is_err());
        let mut ssh_command = from_host("c", LineMethod::SshCommand);
        ssh_command.command = Some("nc {host} {port}".into());
        assert!(check_connection_line("docker", &docker, &line("D", &ssh_command)).is_err());
        // A unix socket: this server's own, or an SSH host's over an SSH channel (TSK-212).
        let socket = json!({ "transport": "socket", "socketPath": "/var/run/docker.sock" });
        assert!(check_connection_line("docker", &socket, &line("D", &LineSpec::direct())).is_ok());
        assert!(check_connection_line("docker", &socket, &on_b).is_ok());
        let field = |l: &LineFields| match check_connection_line("docker", &socket, l) {
            Err(ProfileError::Invalid { field, .. }) => field,
            other => panic!("{other:?}"),
        };
        assert_eq!(field(&line("D", &ssh_command)), "line.method");
        let via_proxy = LineSpec {
            from: Some(Parent::Proxy { id: "p".into() }),
            method: LineMethod::Connect,
            ..LineSpec::direct()
        };
        assert_eq!(field(&line("D", &via_proxy)), "line.from");
        let system = LineSpec {
            method: LineMethod::SystemProxy,
            ..LineSpec::direct()
        };
        assert_eq!(field(&line("D", &system)), "line.method");
        let direct = line("N", &LineSpec::direct());
        let nats = json!({ "servers": ["nats://a:4222"] });
        assert!(check_connection_line("nats", &nats, &direct).is_ok());
        assert!(
            check_connection_line(
                "nats",
                &nats,
                &line("N", &from_host("c", LineMethod::SshChannel))
            )
            .is_err()
        );
        assert!(check_connection_line("nats", &nats, &line("N", &LineSpec::nothing())).is_ok());
        let routed = json!({ "address": "t:7233", "routeId": "R1" });
        assert!(check_connection_line("temporal", &routed, &direct).is_err());
    }

    #[test]
    fn the_way_before_the_tree_is_read_from_the_record() {
        let docker = json!({ "transport": "ssh", "sshHostId": "c" });
        let before = legacy_line("docker", "D", &docker).unwrap();
        assert_eq!(before.from, Some(Parent::SshHost { id: "c".into() }));
        assert!(!own_line_changed(
            None,
            Some(&before),
            &line("D", &from_host("c", LineMethod::SshChannel))
        ));
        assert!(own_line_changed(
            None,
            Some(&before),
            &line("D", &LineSpec::nothing())
        ));
        // A route's way cannot be told: any line is another way.
        assert!(legacy_line("temporal", "T", &json!({ "routeId": "R1" })).is_none());
        assert!(own_line_changed(
            None,
            None,
            &line("T", &LineSpec::direct())
        ));
        let direct = legacy_line("temporal", "T", &json!({ "address": "t:7233" })).unwrap();
        assert!(!own_line_changed(
            None,
            Some(&direct),
            &line("T", &LineSpec::direct())
        ));
    }
}

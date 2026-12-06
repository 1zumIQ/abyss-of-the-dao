use std::cell::Cell;
use std::cmp::Reverse;
use std::collections::BTreeSet;
use std::error::Error;
use std::fmt::{self, Display};
use std::ops::Bound;

use pubgrub::{
    Dependencies, DependencyProvider, DerivationTree, External, PackageResolutionStatistics,
    PubGrubError, Ranges, resolve,
};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::wasm_bindgen;

const SCHEMA_VERSION: u32 = 1;
const ROOT_NODE_ID: &str = "@daoyuan/root";
const INTERNAL_NODE_PREFIX: &str = "@daoyuan/";
const MAX_NODE_ID_BYTES: usize = 512;
const MAX_NODES: usize = 10_128;
const MAX_VERSIONS: usize = 10_128;
const MAX_RELATIONS: usize = 100_000;
const MAX_REASONS: usize = 4_096;
const MAX_SOLVER_ITERATIONS: u64 = 10_000_000;
const MAX_DURATION_MS: u64 = 60_000;
const DEADLINE_CHECK_INTERVAL: u64 = 256;

/// The wire decoder and the shipped WASM use this kernel-owned resource profile.
#[wasm_bindgen]
pub fn solver_profile_json() -> String {
    serde_json::json!({
        "maxNodes": MAX_NODES,
        "maxVersions": MAX_VERSIONS,
        "maxRelations": MAX_RELATIONS,
        "maxReasons": MAX_REASONS,
        "maxSolverIterations": MAX_SOLVER_ITERATIONS,
        "maxDurationMs": MAX_DURATION_MS,
    })
    .to_string()
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SolveInput {
    schema_version: u32,
    root_requirements: Vec<ConstraintInput>,
    nodes: Vec<NodeInput>,
    limits: SolveLimits,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SolveLimits {
    max_solver_iterations: u64,
    max_duration_ms: u64,
    cancel_requested: bool,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct NodeInput {
    node_id: String,
    versions: Vec<VersionInput>,
    preferred_version_ids: Vec<u32>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct VersionInput {
    version_id: u32,
    dependencies: Vec<ConstraintInput>,
    conflicts: Vec<ConstraintInput>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ConstraintInput {
    node_id: String,
    allowed_version_ids: Vec<u32>,
}

/// Dense solver package handle. Handles are assigned in lexicographic node ID
/// order, so ordering handles is ordering node IDs.
#[derive(Copy, Clone, Debug, Eq, Hash, Ord, PartialEq, PartialOrd)]
struct NodeIdx(u32);

impl Display for NodeIdx {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "#{}", self.0)
    }
}

impl NodeIdx {
    fn index(self) -> usize {
        self.0 as usize
    }
}

#[derive(Clone, Debug)]
struct VersionRecord {
    version_id: u32,
    /// Precomputed once; PubGrub receives a copy per lookup.
    dependencies: Vec<(NodeIdx, Ranges<u32>)>,
}

#[derive(Clone, Debug, Default)]
struct NodeRecord {
    /// Sorted by `version_id`.
    versions: Vec<VersionRecord>,
    preferences: Vec<u32>,
}

impl NodeRecord {
    fn version(&self, version_id: u32) -> Option<&VersionRecord> {
        self.versions
            .binary_search_by_key(&version_id, |version| version.version_id)
            .ok()
            .map(|index| &self.versions[index])
    }

    fn version_mut(&mut self, version_id: u32) -> Option<&mut VersionRecord> {
        self.versions
            .binary_search_by_key(&version_id, |version| version.version_id)
            .ok()
            .map(|index| &mut self.versions[index])
    }

    fn version_ids(&self) -> impl Iterator<Item = u32> + '_ {
        self.versions.iter().map(|version| version.version_id)
    }
}

#[derive(Clone, Debug)]
struct ConflictFact {
    source_node_id: String,
    source_version_id: u32,
    target_node_id: String,
    target_version_ids: Vec<u32>,
}

#[derive(Debug)]
struct SolverModel {
    /// Indexed by `NodeIdx`; sorted lexicographically.
    node_ids: Vec<String>,
    /// Indexed by `NodeIdx`.
    nodes: Vec<NodeRecord>,
    /// Indexed by `NodeIdx`; set only for synthetic conflict tokens.
    conflicts: Vec<Option<ConflictFact>>,
    root: NodeIdx,
    limits: SolveLimits,
    counters: SolverCounters,
    started_at_ms: f64,
}

#[derive(Debug, Default)]
struct SolverCounters {
    solver_iterations: Cell<u64>,
    decisions: Cell<u64>,
    dependency_lookups: Cell<u64>,
    prioritizations: Cell<u64>,
    max_conflict_count: Cell<u32>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum SolverAbort {
    Cancelled,
    DeadlineExceeded,
    ResourceExhausted,
}

impl Display for SolverAbort {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Cancelled => formatter.write_str("solver cancelled"),
            Self::DeadlineExceeded => formatter.write_str("solver deadline exceeded"),
            Self::ResourceExhausted => formatter.write_str("solver resource limit exceeded"),
        }
    }
}

impl Error for SolverAbort {}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SelectionOutput {
    node_id: String,
    version_id: u32,
}

#[derive(Clone, Debug, Eq, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
enum ReasonOutput {
    Presence {
        node_id: String,
        allowed_version_ids: Vec<u32>,
    },
    Dependency {
        source_node_id: String,
        source_version_ids: Vec<u32>,
        target_node_id: String,
        allowed_version_ids: Vec<u32>,
    },
    Conflict {
        source_node_id: String,
        source_version_id: u32,
        target_node_id: String,
        target_version_ids: Vec<u32>,
    },
    NoVersions {
        node_id: String,
        allowed_version_ids: Vec<u32>,
    },
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MetricsOutput {
    solver_iterations: u64,
    decisions: u64,
    dependency_lookups: u64,
    prioritizations: u64,
    max_conflict_count: u32,
    elapsed_ms: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(
    tag = "status",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase"
)]
enum SolveOutput {
    Resolved {
        schema_version: u32,
        selections: Vec<SelectionOutput>,
        metrics: MetricsOutput,
    },
    Unsatisfiable {
        schema_version: u32,
        reasons: Vec<ReasonOutput>,
        metrics: MetricsOutput,
    },
    Incomplete {
        schema_version: u32,
        reason: IncompleteReason,
        metrics: MetricsOutput,
    },
    Rejected {
        schema_version: u32,
        reason: RejectedReason,
    },
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
enum IncompleteReason {
    Cancelled,
    DeadlineExceeded,
    ResourceExhausted,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
enum RejectedReason {
    InvalidInput,
    UnsupportedSchema,
}

impl From<SolverAbort> for IncompleteReason {
    fn from(value: SolverAbort) -> Self {
        match value {
            SolverAbort::Cancelled => Self::Cancelled,
            SolverAbort::DeadlineExceeded => Self::DeadlineExceeded,
            SolverAbort::ResourceExhausted => Self::ResourceExhausted,
        }
    }
}

impl SolverModel {
    fn from_input(mut input: SolveInput) -> Result<Self, RejectedReason> {
        if input.schema_version != SCHEMA_VERSION {
            return Err(RejectedReason::UnsupportedSchema);
        }
        validate_limits(&input.limits)?;
        if input.nodes.len() > MAX_NODES || input.root_requirements.len() > MAX_NODES {
            return Err(RejectedReason::InvalidInput);
        }
        normalize_input(&mut input);
        validate_input_shape(&input)?;
        validate_relation_versions(&input)?;

        let conflict_count = input
            .nodes
            .iter()
            .flat_map(|node| &node.versions)
            .flat_map(|version| &version.conflicts)
            .filter(|conflict| !conflict.allowed_version_ids.is_empty())
            .count();
        let mut node_ids = Vec::with_capacity(input.nodes.len() + conflict_count + 1);
        node_ids.extend(input.nodes.iter().map(|node| node.node_id.clone()));
        node_ids.extend((0..conflict_count).map(conflict_token_id));
        node_ids.push(ROOT_NODE_ID.to_owned());
        node_ids.sort_unstable();
        let node_idx = |node_id: &str| -> Result<NodeIdx, RejectedReason> {
            node_ids
                .binary_search_by(|candidate| candidate.as_str().cmp(node_id))
                .map(|index| NodeIdx(index as u32))
                .map_err(|_| RejectedReason::InvalidInput)
        };
        let dependency_constraints = |constraints: &[ConstraintInput]| {
            constraints
                .iter()
                .map(|constraint| {
                    Ok((
                        node_idx(&constraint.node_id)?,
                        ranges_from_ids(&constraint.allowed_version_ids),
                    ))
                })
                .collect::<Result<Vec<_>, RejectedReason>>()
        };

        let mut nodes = vec![NodeRecord::default(); node_ids.len()];
        let mut conflicts = vec![None; node_ids.len()];
        let root = node_idx(ROOT_NODE_ID)?;
        nodes[root.index()] = NodeRecord {
            versions: vec![VersionRecord {
                version_id: 1,
                dependencies: dependency_constraints(&input.root_requirements)?,
            }],
            preferences: vec![1],
        };
        for node in &mut input.nodes {
            let versions = node
                .versions
                .iter()
                .map(|version| {
                    Ok(VersionRecord {
                        version_id: version.version_id,
                        dependencies: dependency_constraints(&version.dependencies)?,
                    })
                })
                .collect::<Result<Vec<_>, RejectedReason>>()?;
            nodes[node_idx(&node.node_id)?.index()] = NodeRecord {
                versions,
                preferences: std::mem::take(&mut node.preferred_version_ids),
            };
        }

        // Each versioned conflict becomes a two-version synthetic token: the source
        // requires version 1 and every conflicting target version requires version 2.
        let mut conflict_index = 0usize;
        for node in &input.nodes {
            let source = node_idx(&node.node_id)?;
            for version in &node.versions {
                for conflict in &version.conflicts {
                    if conflict.allowed_version_ids.is_empty() {
                        continue;
                    }
                    let token = node_idx(&conflict_token_id(conflict_index))?;
                    conflict_index += 1;
                    let target = node_idx(&conflict.node_id)?;

                    nodes[source.index()]
                        .version_mut(version.version_id)
                        .ok_or(RejectedReason::InvalidInput)?
                        .dependencies
                        .push((token, ranges_from_ids(&[1])));
                    for target_version_id in &conflict.allowed_version_ids {
                        nodes[target.index()]
                            .version_mut(*target_version_id)
                            .ok_or(RejectedReason::InvalidInput)?
                            .dependencies
                            .push((token, ranges_from_ids(&[2])));
                    }
                    nodes[token.index()] = NodeRecord {
                        versions: vec![
                            VersionRecord {
                                version_id: 1,
                                dependencies: vec![],
                            },
                            VersionRecord {
                                version_id: 2,
                                dependencies: vec![],
                            },
                        ],
                        preferences: vec![1, 2],
                    };
                    conflicts[token.index()] = Some(ConflictFact {
                        source_node_id: node.node_id.clone(),
                        source_version_id: version.version_id,
                        target_node_id: conflict.node_id.clone(),
                        target_version_ids: conflict.allowed_version_ids.clone(),
                    });
                }
            }
        }

        Ok(Self {
            node_ids,
            nodes,
            conflicts,
            root,
            limits: input.limits,
            counters: SolverCounters::default(),
            started_at_ms: now_ms(),
        })
    }

    fn metrics(&self) -> MetricsOutput {
        MetricsOutput {
            solver_iterations: self.counters.solver_iterations.get(),
            decisions: self.counters.decisions.get(),
            dependency_lookups: self.counters.dependency_lookups.get(),
            prioritizations: self.counters.prioritizations.get(),
            max_conflict_count: self.counters.max_conflict_count.get(),
            elapsed_ms: (now_ms() - self.started_at_ms).max(0.0).round() as u64,
        }
    }

    fn node_id(&self, node: NodeIdx) -> &str {
        &self.node_ids[node.index()]
    }

    fn is_internal(&self, node: NodeIdx) -> bool {
        is_internal_node(self.node_id(node))
    }

    fn conflict(&self, node: NodeIdx) -> Option<&ConflictFact> {
        self.conflicts.get(node.index()).and_then(Option::as_ref)
    }

    fn versions_in_range(&self, node: NodeIdx, range: &Ranges<u32>) -> Vec<u32> {
        self.nodes
            .get(node.index())
            .map(|record| {
                record
                    .version_ids()
                    .filter(|version_id| range.contains(version_id))
                    .collect()
            })
            .unwrap_or_default()
    }

    fn collect_reasons(
        &self,
        tree: &DerivationTree<NodeIdx, Ranges<u32>, String>,
        reasons: &mut BTreeSet<ReasonOutput>,
    ) {
        match tree {
            DerivationTree::Derived(derived) => {
                self.collect_reasons(&derived.cause1, reasons);
                self.collect_reasons(&derived.cause2, reasons);
            }
            DerivationTree::External(external) => match external {
                External::NotRoot(_, _) => {}
                External::NoVersions(node, range) => {
                    if let Some(conflict) = self.conflict(*node) {
                        reasons.insert(conflict_reason(conflict));
                    } else if !self.is_internal(*node) {
                        reasons.insert(ReasonOutput::NoVersions {
                            node_id: self.node_id(*node).to_owned(),
                            allowed_version_ids: self.versions_in_range(*node, range),
                        });
                    }
                }
                External::FromDependencyOf(source, source_range, target, target_range) => {
                    if let Some(conflict) =
                        self.conflict(*source).or_else(|| self.conflict(*target))
                    {
                        reasons.insert(conflict_reason(conflict));
                    } else if *source == self.root && !self.is_internal(*target) {
                        reasons.insert(ReasonOutput::Presence {
                            node_id: self.node_id(*target).to_owned(),
                            allowed_version_ids: self.versions_in_range(*target, target_range),
                        });
                    } else if !self.is_internal(*source) && !self.is_internal(*target) {
                        reasons.insert(ReasonOutput::Dependency {
                            source_node_id: self.node_id(*source).to_owned(),
                            source_version_ids: self.versions_in_range(*source, source_range),
                            target_node_id: self.node_id(*target).to_owned(),
                            allowed_version_ids: self.versions_in_range(*target, target_range),
                        });
                    }
                }
                External::Custom(node, range, _) => {
                    if !self.is_internal(*node) {
                        reasons.insert(ReasonOutput::NoVersions {
                            node_id: self.node_id(*node).to_owned(),
                            allowed_version_ids: self.versions_in_range(*node, range),
                        });
                    }
                }
            },
        }
    }
}

impl DependencyProvider for SolverModel {
    type P = NodeIdx;
    type V = u32;
    type VS = Ranges<u32>;
    type M = String;
    type Err = SolverAbort;
    /// `NodeIdx` order is node ID order, so ties break exactly as `Reverse<String>` would.
    type Priority = (Reverse<usize>, Reverse<NodeIdx>);

    fn prioritize(
        &self,
        package: &Self::P,
        range: &Self::VS,
        statistics: &PackageResolutionStatistics,
    ) -> Self::Priority {
        self.counters
            .prioritizations
            .set(self.counters.prioritizations.get().saturating_add(1));
        self.counters.max_conflict_count.set(
            self.counters
                .max_conflict_count
                .get()
                .max(statistics.conflict_count()),
        );
        let candidate_count = self
            .nodes
            .get(package.index())
            .map(|node| {
                node.version_ids()
                    .filter(|version_id| range.contains(version_id))
                    .count()
            })
            .unwrap_or(0);
        (Reverse(candidate_count), Reverse(*package))
    }

    fn choose_version(
        &self,
        package: &Self::P,
        range: &Self::VS,
    ) -> Result<Option<Self::V>, Self::Err> {
        self.counters
            .decisions
            .set(self.counters.decisions.get().saturating_add(1));
        Ok(self.nodes.get(package.index()).and_then(|node| {
            node.preferences
                .iter()
                .find(|version_id| range.contains(version_id))
                .copied()
        }))
    }

    fn get_dependencies(
        &self,
        package: &Self::P,
        version: &Self::V,
    ) -> Result<Dependencies<Self::P, Self::VS, Self::M>, Self::Err> {
        self.counters
            .dependency_lookups
            .set(self.counters.dependency_lookups.get().saturating_add(1));
        let Some(record) = self
            .nodes
            .get(package.index())
            .and_then(|node| node.version(*version))
        else {
            return Ok(Dependencies::Unavailable(
                "candidate dependencies unavailable".to_owned(),
            ));
        };
        Ok(Dependencies::Available(
            record.dependencies.iter().cloned().collect(),
        ))
    }

    fn should_cancel(&self) -> Result<(), Self::Err> {
        if self.limits.cancel_requested {
            return Err(SolverAbort::Cancelled);
        }
        let next_iteration = self.counters.solver_iterations.get().saturating_add(1);
        self.counters.solver_iterations.set(next_iteration);
        if next_iteration > self.limits.max_solver_iterations {
            return Err(SolverAbort::ResourceExhausted);
        }
        // Reading the clock crosses the WASM/JS boundary; sample it every
        // `DEADLINE_CHECK_INTERVAL` iterations instead of on every step.
        if next_iteration.is_multiple_of(DEADLINE_CHECK_INTERVAL)
            && now_ms() - self.started_at_ms > self.limits.max_duration_ms as f64
        {
            return Err(SolverAbort::DeadlineExceeded);
        }
        Ok(())
    }
}

fn validate_limits(limits: &SolveLimits) -> Result<(), RejectedReason> {
    if limits.max_solver_iterations == 0
        || limits.max_solver_iterations > MAX_SOLVER_ITERATIONS
        || limits.max_duration_ms == 0
        || limits.max_duration_ms > MAX_DURATION_MS
    {
        return Err(RejectedReason::InvalidInput);
    }
    Ok(())
}

fn normalize_input(input: &mut SolveInput) {
    normalize_constraints(&mut input.root_requirements);
    input
        .nodes
        .sort_by(|left, right| left.node_id.cmp(&right.node_id));
    for node in &mut input.nodes {
        node.versions.sort_by_key(|version| version.version_id);
        for version in &mut node.versions {
            normalize_constraints(&mut version.dependencies);
            normalize_constraints(&mut version.conflicts);
        }
    }
}

fn normalize_constraints(constraints: &mut [ConstraintInput]) {
    for constraint in constraints.iter_mut() {
        constraint.allowed_version_ids.sort_unstable();
    }
    constraints.sort_by(|left, right| left.node_id.cmp(&right.node_id));
}

/// Validates normalized input: every list it checks for duplicates is sorted.
fn validate_input_shape(input: &SolveInput) -> Result<(), RejectedReason> {
    let mut version_count = 0usize;
    let mut relation_count = input.root_requirements.len();
    validate_constraints(&input.root_requirements, None)?;
    if input
        .nodes
        .windows(2)
        .any(|pair| pair[0].node_id == pair[1].node_id)
    {
        return Err(RejectedReason::InvalidInput);
    }

    for node in &input.nodes {
        validate_public_node_id(&node.node_id)?;
        if node
            .versions
            .first()
            .is_some_and(|version| version.version_id == 0)
            || node
                .versions
                .windows(2)
                .any(|pair| pair[0].version_id == pair[1].version_id)
        {
            return Err(RejectedReason::InvalidInput);
        }
        for version in &node.versions {
            validate_constraints(&version.dependencies, Some(&node.node_id))?;
            validate_constraints(&version.conflicts, Some(&node.node_id))?;
            relation_count = relation_count
                .saturating_add(version.dependencies.len())
                .saturating_add(version.conflicts.len());
        }
        version_count = version_count.saturating_add(node.versions.len());
        // Version IDs are sorted and distinct, so an equal sorted preference list
        // is a permutation of them without duplicates.
        if node.preferred_version_ids.len() != node.versions.len() {
            return Err(RejectedReason::InvalidInput);
        }
        let mut preferred = node.preferred_version_ids.clone();
        preferred.sort_unstable();
        if !preferred
            .iter()
            .copied()
            .eq(node.versions.iter().map(|version| version.version_id))
        {
            return Err(RejectedReason::InvalidInput);
        }
    }
    if version_count > MAX_VERSIONS || relation_count > MAX_RELATIONS {
        return Err(RejectedReason::InvalidInput);
    }
    Ok(())
}

/// Validates normalized constraints: sorted by target, with sorted version IDs.
fn validate_constraints(
    constraints: &[ConstraintInput],
    owner: Option<&str>,
) -> Result<(), RejectedReason> {
    for (index, constraint) in constraints.iter().enumerate() {
        validate_public_node_id(&constraint.node_id)?;
        if owner == Some(constraint.node_id.as_str())
            || index
                .checked_sub(1)
                .is_some_and(|previous| constraints[previous].node_id == constraint.node_id)
        {
            return Err(RejectedReason::InvalidInput);
        }
        let version_ids = &constraint.allowed_version_ids;
        if version_ids.first() == Some(&0) || version_ids.windows(2).any(|pair| pair[0] == pair[1])
        {
            return Err(RejectedReason::InvalidInput);
        }
    }
    Ok(())
}

/// Every relation must name a known node and only that node's versions.
fn validate_relation_versions(input: &SolveInput) -> Result<(), RejectedReason> {
    for constraint in input.root_requirements.iter().chain(
        input
            .nodes
            .iter()
            .flat_map(|node| node.versions.iter())
            .flat_map(|version| version.dependencies.iter().chain(&version.conflicts)),
    ) {
        let Ok(target) = input
            .nodes
            .binary_search_by(|node| node.node_id.as_str().cmp(&constraint.node_id))
        else {
            return Err(RejectedReason::InvalidInput);
        };
        let versions = &input.nodes[target].versions;
        if constraint.allowed_version_ids.iter().any(|version_id| {
            versions
                .binary_search_by_key(version_id, |version| version.version_id)
                .is_err()
        }) {
            return Err(RejectedReason::InvalidInput);
        }
    }
    Ok(())
}

fn validate_public_node_id(node_id: &str) -> Result<(), RejectedReason> {
    if node_id.is_empty()
        || node_id.len() > MAX_NODE_ID_BYTES
        || node_id.starts_with(INTERNAL_NODE_PREFIX)
        || node_id.trim() != node_id
    {
        return Err(RejectedReason::InvalidInput);
    }
    Ok(())
}

fn conflict_token_id(conflict_index: usize) -> String {
    format!("{INTERNAL_NODE_PREFIX}conflict/{conflict_index:08}")
}

/// Builds the union of singletons from sorted, distinct version IDs in O(K).
///
/// Singletons are never merged into `[start, end]` runs: `Ranges<u32>` has no notion
/// of integer adjacency, so a run would leave integer-free gaps such as `(1, 2)` after
/// set algebra and change PubGrub's emptiness checks.
fn ranges_from_ids(version_ids: &[u32]) -> Ranges<u32> {
    version_ids
        .iter()
        .map(|version_id| (Bound::Included(*version_id), Bound::Included(*version_id)))
        .collect()
}

fn conflict_reason(conflict: &ConflictFact) -> ReasonOutput {
    ReasonOutput::Conflict {
        source_node_id: conflict.source_node_id.clone(),
        source_version_id: conflict.source_version_id,
        target_node_id: conflict.target_node_id.clone(),
        target_version_ids: conflict.target_version_ids.clone(),
    }
}

fn is_internal_node(node_id: &str) -> bool {
    node_id.starts_with(INTERNAL_NODE_PREFIX)
}

#[cfg(target_arch = "wasm32")]
fn now_ms() -> f64 {
    js_sys::Date::now()
}

#[cfg(not(target_arch = "wasm32"))]
fn now_ms() -> f64 {
    use std::sync::OnceLock;
    use std::time::Instant;

    static STARTED_AT: OnceLock<Instant> = OnceLock::new();
    STARTED_AT.get_or_init(Instant::now).elapsed().as_secs_f64() * 1_000.0
}

fn rejected(reason: RejectedReason) -> String {
    serde_json::to_string(&SolveOutput::Rejected {
        schema_version: SCHEMA_VERSION,
        reason,
    })
    .expect("serialize rejected resolver output")
}

fn solve(input_json: &str) -> SolveOutput {
    let input = match serde_json::from_str::<SolveInput>(input_json) {
        Ok(input) => input,
        Err(_) => {
            return SolveOutput::Rejected {
                schema_version: SCHEMA_VERSION,
                reason: RejectedReason::InvalidInput,
            };
        }
    };
    let model = match SolverModel::from_input(input) {
        Ok(model) => model,
        Err(reason) => {
            return SolveOutput::Rejected {
                schema_version: SCHEMA_VERSION,
                reason,
            };
        }
    };

    match resolve(&model, model.root, 1_u32) {
        Ok(solution) => {
            let mut selections = solution
                .into_iter()
                .filter(|(node, _)| !model.is_internal(*node))
                .collect::<Vec<_>>();
            // `NodeIdx` order is node ID order.
            selections.sort_unstable_by_key(|(node, _)| *node);
            let selections = selections
                .into_iter()
                .map(|(node, version_id)| SelectionOutput {
                    node_id: model.node_id(node).to_owned(),
                    version_id,
                })
                .collect();
            SolveOutput::Resolved {
                schema_version: SCHEMA_VERSION,
                selections,
                metrics: model.metrics(),
            }
        }
        Err(PubGrubError::NoSolution(tree)) => {
            let mut reasons = BTreeSet::new();
            model.collect_reasons(&tree, &mut reasons);
            if reasons.len() > MAX_REASONS {
                return SolveOutput::Incomplete {
                    schema_version: SCHEMA_VERSION,
                    reason: IncompleteReason::ResourceExhausted,
                    metrics: model.metrics(),
                };
            }
            SolveOutput::Unsatisfiable {
                schema_version: SCHEMA_VERSION,
                reasons: reasons.into_iter().collect(),
                metrics: model.metrics(),
            }
        }
        Err(PubGrubError::ErrorInShouldCancel(reason)) => SolveOutput::Incomplete {
            schema_version: SCHEMA_VERSION,
            reason: reason.into(),
            metrics: model.metrics(),
        },
        Err(_) => SolveOutput::Incomplete {
            schema_version: SCHEMA_VERSION,
            reason: IncompleteReason::ResourceExhausted,
            metrics: model.metrics(),
        },
    }
}

#[wasm_bindgen]
pub fn solve_json(input_json: &str) -> String {
    serde_json::to_string(&solve(input_json))
        .unwrap_or_else(|_| rejected(RejectedReason::InvalidInput))
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;

    use super::*;

    fn constraint(node_id: &str, allowed_version_ids: &[u32]) -> ConstraintInput {
        ConstraintInput {
            node_id: node_id.to_owned(),
            allowed_version_ids: allowed_version_ids.to_vec(),
        }
    }

    fn version(
        version_id: u32,
        dependencies: Vec<ConstraintInput>,
        conflicts: Vec<ConstraintInput>,
    ) -> VersionInput {
        VersionInput {
            version_id,
            dependencies,
            conflicts,
        }
    }

    fn node(node_id: &str, versions: Vec<VersionInput>, preferences: &[u32]) -> NodeInput {
        NodeInput {
            node_id: node_id.to_owned(),
            versions,
            preferred_version_ids: preferences.to_vec(),
        }
    }

    fn input(root_requirements: Vec<ConstraintInput>, nodes: Vec<NodeInput>) -> SolveInput {
        SolveInput {
            schema_version: SCHEMA_VERSION,
            root_requirements,
            nodes,
            limits: SolveLimits {
                max_solver_iterations: 100_000,
                max_duration_ms: 5_000,
                cancel_requested: false,
            },
        }
    }

    fn selected(output: SolveOutput) -> BTreeMap<String, u32> {
        match output {
            SolveOutput::Resolved { selections, .. } => selections
                .into_iter()
                .map(|selection| (selection.node_id, selection.version_id))
                .collect(),
            other => panic!("expected resolution, got {other:?}"),
        }
    }

    #[test]
    fn resolves_the_fixed_false_unsat_regression_by_backtracking() {
        let output = solve(
            &serde_json::to_string(&input(
                vec![constraint("a", &[1, 2]), constraint("b", &[1])],
                vec![
                    node(
                        "a",
                        vec![
                            version(1, vec![constraint("c", &[1])], vec![]),
                            version(2, vec![constraint("c", &[2])], vec![]),
                        ],
                        &[2, 1],
                    ),
                    node(
                        "b",
                        vec![version(1, vec![constraint("c", &[1])], vec![])],
                        &[1],
                    ),
                    node(
                        "c",
                        vec![version(1, vec![], vec![]), version(2, vec![], vec![])],
                        &[2, 1],
                    ),
                ],
            ))
            .unwrap(),
        );

        assert_eq!(
            selected(output),
            BTreeMap::from([
                ("a".to_owned(), 1),
                ("b".to_owned(), 1),
                ("c".to_owned(), 1),
            ]),
        );
    }

    #[test]
    fn encodes_versioned_conflicts_without_leaking_synthetic_nodes() {
        let output = solve(
            &serde_json::to_string(&input(
                vec![constraint("a", &[1, 2]), constraint("b", &[1])],
                vec![
                    node(
                        "a",
                        vec![
                            version(1, vec![], vec![]),
                            version(2, vec![], vec![constraint("b", &[1])]),
                        ],
                        &[2, 1],
                    ),
                    node("b", vec![version(1, vec![], vec![])], &[1]),
                ],
            ))
            .unwrap(),
        );

        assert_eq!(
            selected(output),
            BTreeMap::from([("a".to_owned(), 1), ("b".to_owned(), 1)]),
        );
    }

    #[test]
    fn maps_unsatisfiable_conflicts_back_to_public_facts() {
        let output = solve(
            &serde_json::to_string(&input(
                vec![constraint("a", &[1]), constraint("b", &[1])],
                vec![
                    node(
                        "a",
                        vec![version(1, vec![], vec![constraint("b", &[1])])],
                        &[1],
                    ),
                    node("b", vec![version(1, vec![], vec![])], &[1]),
                ],
            ))
            .unwrap(),
        );

        match output {
            SolveOutput::Unsatisfiable { reasons, .. } => {
                assert!(reasons.contains(&ReasonOutput::Conflict {
                    source_node_id: "a".to_owned(),
                    source_version_id: 1,
                    target_node_id: "b".to_owned(),
                    target_version_ids: vec![1],
                }));
                assert!(
                    !serde_json::to_string(&reasons)
                        .unwrap()
                        .contains("@daoyuan/")
                );
            }
            other => panic!("expected unsatisfiable result, got {other:?}"),
        }
    }

    #[test]
    fn normalizes_input_order_before_solving() {
        let first = input(
            vec![constraint("b", &[1]), constraint("a", &[1, 2])],
            vec![
                node("b", vec![version(1, vec![], vec![])], &[1]),
                node(
                    "a",
                    vec![version(2, vec![], vec![]), version(1, vec![], vec![])],
                    &[2, 1],
                ),
            ],
        );
        let second = input(
            vec![constraint("a", &[2, 1]), constraint("b", &[1])],
            vec![
                node(
                    "a",
                    vec![version(1, vec![], vec![]), version(2, vec![], vec![])],
                    &[2, 1],
                ),
                node("b", vec![version(1, vec![], vec![])], &[1]),
            ],
        );

        let expected = BTreeMap::from([("a".to_owned(), 2), ("b".to_owned(), 1)]);
        for request in [first, second] {
            assert_eq!(
                selected(solve(&serde_json::to_string(&request).unwrap())),
                expected,
            );
        }
    }

    #[test]
    fn normalizes_conflict_order_and_unsat_reasons() {
        let first = input(
            vec![
                constraint("a", &[1]),
                constraint("b", &[1]),
                constraint("c", &[1]),
            ],
            vec![
                node(
                    "a",
                    vec![version(
                        1,
                        vec![],
                        vec![constraint("c", &[1]), constraint("b", &[1])],
                    )],
                    &[1],
                ),
                node("b", vec![version(1, vec![], vec![])], &[1]),
                node("c", vec![version(1, vec![], vec![])], &[1]),
            ],
        );
        let second = input(
            vec![
                constraint("c", &[1]),
                constraint("b", &[1]),
                constraint("a", &[1]),
            ],
            vec![
                node("c", vec![version(1, vec![], vec![])], &[1]),
                node("b", vec![version(1, vec![], vec![])], &[1]),
                node(
                    "a",
                    vec![version(
                        1,
                        vec![],
                        vec![constraint("b", &[1]), constraint("c", &[1])],
                    )],
                    &[1],
                ),
            ],
        );

        let reasons = |request: SolveInput| match solve(&serde_json::to_string(&request).unwrap()) {
            SolveOutput::Unsatisfiable { reasons, .. } => reasons,
            other => panic!("expected unsatisfiable result, got {other:?}"),
        };
        let first_reasons = reasons(first);
        assert!(!first_reasons.is_empty());
        assert_eq!(first_reasons, reasons(second));
    }

    #[test]
    fn returns_incomplete_when_the_watchdog_fires() {
        let mut request = input(
            vec![constraint("a", &[1])],
            vec![node("a", vec![version(1, vec![], vec![])], &[1])],
        );
        request.limits.max_solver_iterations = 1;

        assert!(matches!(
            solve(&serde_json::to_string(&request).unwrap()),
            SolveOutput::Incomplete {
                reason: IncompleteReason::ResourceExhausted,
                ..
            }
        ));
    }

    #[test]
    fn rejects_unknown_fields_and_future_schemas() {
        assert!(matches!(
            solve(
                r#"{"schemaVersion":1,"rootRequirements":[],"nodes":[],"limits":{"maxSolverIterations":1,"maxDurationMs":1,"cancelRequested":false},"extra":true}"#
            ),
            SolveOutput::Rejected {
                reason: RejectedReason::InvalidInput,
                ..
            }
        ));
        let request = SolveInput {
            schema_version: 2,
            ..input(vec![], vec![])
        };
        assert!(matches!(
            solve(&serde_json::to_string(&request).unwrap()),
            SolveOutput::Rejected {
                reason: RejectedReason::UnsupportedSchema,
                ..
            }
        ));
    }

    #[test]
    fn builds_the_same_ranges_as_unioning_singletons() {
        for version_ids in [
            &[][..],
            &[1],
            &[1, 2],
            &[1, 2, 3, 7, 8, 10],
            &[4, 9, 10, 11, 4_000_000],
        ] {
            let unioned = version_ids
                .iter()
                .fold(Ranges::empty(), |range, version_id| {
                    range.union(&Ranges::singleton(*version_id))
                });
            assert_eq!(ranges_from_ids(version_ids), unioned);
        }
    }

    #[test]
    fn assigns_node_handles_in_node_id_order() {
        let model = SolverModel::from_input(input(
            vec![constraint("a", &[1]), constraint("@a", &[1])],
            vec![
                node(
                    "a",
                    vec![version(1, vec![], vec![constraint("Z", &[1])])],
                    &[1],
                ),
                node("Z", vec![version(1, vec![], vec![])], &[1]),
                node("@a", vec![version(1, vec![], vec![])], &[1]),
                node("@z", vec![version(1, vec![], vec![])], &[1]),
            ],
        ))
        .unwrap();

        let mut sorted = model.node_ids.clone();
        sorted.sort();
        assert_eq!(model.node_ids, sorted);
        assert_eq!(model.node_id(model.root), ROOT_NODE_ID);
        assert!(model.node_ids.contains(&conflict_token_id(0)));
    }

    /// Independent brute-force assignment oracle for bounded formal verification.
    /// Enumerates all subsets of nodes (each version 1 or absent) and checks whether
    /// at least one subset satisfies every root requirement, transitive dependency,
    /// and conflict exclusion.
    fn oracle_satisfiable_3_node(root_mask: u8, edge_bits: u16) -> bool {
        // 6 ordered pairs (i, j) with i != j:
        // (0,1), (0,2), (1,0), (1,2), (2,0), (2,1).
        // Each pair has 2 bits: bit 0 = dependency i->j, bit 1 = conflict i->j.
        const PAIRS: [(usize, usize); 6] = [(0, 1), (0, 2), (1, 0), (1, 2), (2, 0), (2, 1)];
        'candidate: for subset in 0u8..8u8 {
            if (subset & root_mask) != root_mask {
                continue;
            }
            for (pair_idx, &(src, dst)) in PAIRS.iter().enumerate() {
                let code = (edge_bits >> (pair_idx * 2)) & 0b11;
                let has_dep = (code & 0b01) != 0;
                let has_conflict = (code & 0b10) != 0;
                let src_on = ((subset >> src) & 1) != 0;
                let dst_on = ((subset >> dst) & 1) != 0;
                if src_on && has_dep && !dst_on {
                    continue 'candidate;
                }
                if src_on && dst_on && has_conflict {
                    continue 'candidate;
                }
            }
            return true;
        }
        false
    }

    #[test]
    fn exhaustively_proves_soundness_and_completeness_on_all_32768_three_node_graphs() {
        const NAMES: [&str; 3] = ["a", "b", "c"];
        const PAIRS: [(usize, usize); 6] = [(0, 1), (0, 2), (1, 0), (1, 2), (2, 0), (2, 1)];
        let mut resolved_count = 0usize;
        let mut unsat_count = 0usize;

        for root_mask in 0u8..8u8 {
            for edge_bits in 0u16..4096u16 {
                let mut roots = Vec::new();
                for (idx, name) in NAMES.iter().enumerate() {
                    if ((root_mask >> idx) & 1) != 0 {
                        roots.push(constraint(name, &[1]));
                    }
                }
                let mut deps: [Vec<ConstraintInput>; 3] = [Vec::new(), Vec::new(), Vec::new()];
                let mut conflicts: [Vec<ConstraintInput>; 3] = [Vec::new(), Vec::new(), Vec::new()];
                for (pair_idx, &(src, dst)) in PAIRS.iter().enumerate() {
                    let code = (edge_bits >> (pair_idx * 2)) & 0b11;
                    if (code & 0b01) != 0 {
                        deps[src].push(constraint(NAMES[dst], &[1]));
                    }
                    if (code & 0b10) != 0 {
                        conflicts[src].push(constraint(NAMES[dst], &[1]));
                    }
                }
                let req = input(
                    roots,
                    (0..3)
                        .map(|i| {
                            node(
                                NAMES[i],
                                vec![version(1, deps[i].clone(), conflicts[i].clone())],
                                &[1],
                            )
                        })
                        .collect(),
                );
                let oracle_sat = oracle_satisfiable_3_node(root_mask, edge_bits);
                let output = solve(&serde_json::to_string(&req).unwrap());
                match output {
                    SolveOutput::Resolved { selections, .. } => {
                        assert!(oracle_sat, "soundness violation at root={root_mask} edges={edge_bits}");
                        let mut sel_mask = 0u8;
                        for sel in selections {
                            let idx = NAMES.iter().position(|&n| n == sel.node_id).unwrap();
                            assert_eq!(sel.version_id, 1);
                            assert_eq!(
                                (sel_mask >> idx) & 1,
                                0,
                                "duplicate selection for {} at root={root_mask} edges={edge_bits}",
                                sel.node_id
                            );
                            sel_mask |= 1 << idx;
                        }
                        assert_eq!(sel_mask & root_mask, root_mask);
                        for (pair_idx, &(src, dst)) in PAIRS.iter().enumerate() {
                            let code = (edge_bits >> (pair_idx * 2)) & 0b11;
                            if ((sel_mask >> src) & 1) != 0 {
                                if (code & 0b01) != 0 {
                                    assert_ne!((sel_mask >> dst) & 1, 0);
                                }
                                if (code & 0b10) != 0 {
                                    assert_eq!((sel_mask >> dst) & 1, 0);
                                }
                            }
                        }
                        resolved_count += 1;
                    }
                    SolveOutput::Unsatisfiable { .. } => {
                        assert!(!oracle_sat, "completeness violation at root={root_mask} edges={edge_bits}");
                        unsat_count += 1;
                    }
                    other => panic!("unexpected solver status {other:?}"),
                }
            }
        }
        assert_eq!(resolved_count + unsat_count, 32_768);
        assert!(resolved_count > 0 && unsat_count > 0);
    }
}

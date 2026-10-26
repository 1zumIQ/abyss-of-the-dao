use std::cell::Cell;
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};
use std::error::Error;
use std::fmt::{self, Display};

use pubgrub::{
    Dependencies, DependencyConstraints, DependencyProvider, DerivationTree, External,
    PackageResolutionStatistics, PubGrubError, Ranges, resolve,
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

#[derive(Clone, Debug)]
struct VersionRecord {
    dependencies: Vec<ConstraintInput>,
}

#[derive(Clone, Debug, Default)]
struct NodeRecord {
    versions: BTreeMap<u32, VersionRecord>,
    preferences: Vec<u32>,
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
    nodes: BTreeMap<String, NodeRecord>,
    conflicts: BTreeMap<String, ConflictFact>,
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
        validate_input_shape(&input)?;
        normalize_input(&mut input);

        let mut nodes = BTreeMap::new();
        for node in &input.nodes {
            let mut versions = BTreeMap::new();
            for version in &node.versions {
                versions.insert(
                    version.version_id,
                    VersionRecord {
                        dependencies: version.dependencies.clone(),
                    },
                );
            }
            nodes.insert(
                node.node_id.clone(),
                NodeRecord {
                    versions,
                    preferences: node.preferred_version_ids.clone(),
                },
            );
        }

        validate_relation_versions(&input, &nodes)?;

        let mut conflicts = BTreeMap::new();
        let mut conflict_index = 0usize;
        for node in &input.nodes {
            for version in &node.versions {
                for conflict in &version.conflicts {
                    if conflict.allowed_version_ids.is_empty() {
                        continue;
                    }
                    let token_id = format!("{INTERNAL_NODE_PREFIX}conflict/{conflict_index:08}");
                    conflict_index += 1;
                    let fact = ConflictFact {
                        source_node_id: node.node_id.clone(),
                        source_version_id: version.version_id,
                        target_node_id: conflict.node_id.clone(),
                        target_version_ids: conflict.allowed_version_ids.clone(),
                    };

                    nodes
                        .get_mut(&node.node_id)
                        .and_then(|record| record.versions.get_mut(&version.version_id))
                        .ok_or(RejectedReason::InvalidInput)?
                        .dependencies
                        .push(ConstraintInput {
                            node_id: token_id.clone(),
                            allowed_version_ids: vec![1],
                        });
                    for target_version_id in &conflict.allowed_version_ids {
                        nodes
                            .get_mut(&conflict.node_id)
                            .and_then(|record| record.versions.get_mut(target_version_id))
                            .ok_or(RejectedReason::InvalidInput)?
                            .dependencies
                            .push(ConstraintInput {
                                node_id: token_id.clone(),
                                allowed_version_ids: vec![2],
                            });
                    }
                    nodes.insert(
                        token_id.clone(),
                        NodeRecord {
                            versions: BTreeMap::from([
                                (
                                    1,
                                    VersionRecord {
                                        dependencies: vec![],
                                    },
                                ),
                                (
                                    2,
                                    VersionRecord {
                                        dependencies: vec![],
                                    },
                                ),
                            ]),
                            preferences: vec![1, 2],
                        },
                    );
                    conflicts.insert(token_id, fact);
                }
            }
        }

        nodes.insert(
            ROOT_NODE_ID.to_owned(),
            NodeRecord {
                versions: BTreeMap::from([(
                    1,
                    VersionRecord {
                        dependencies: input.root_requirements,
                    },
                )]),
                preferences: vec![1],
            },
        );

        Ok(Self {
            nodes,
            conflicts,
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

    fn versions_in_range(&self, node_id: &str, range: &Ranges<u32>) -> Vec<u32> {
        self.nodes
            .get(node_id)
            .map(|node| {
                node.versions
                    .keys()
                    .filter(|version_id| range.contains(version_id))
                    .copied()
                    .collect()
            })
            .unwrap_or_default()
    }

    fn collect_reasons(
        &self,
        tree: &DerivationTree<String, Ranges<u32>, String>,
        reasons: &mut BTreeSet<ReasonOutput>,
    ) {
        match tree {
            DerivationTree::Derived(derived) => {
                self.collect_reasons(&derived.cause1, reasons);
                self.collect_reasons(&derived.cause2, reasons);
            }
            DerivationTree::External(external) => match external {
                External::NotRoot(_, _) => {}
                External::NoVersions(node_id, range) => {
                    if let Some(conflict) = self.conflicts.get(node_id) {
                        reasons.insert(conflict_reason(conflict));
                    } else if !is_internal_node(node_id) {
                        reasons.insert(ReasonOutput::NoVersions {
                            node_id: node_id.clone(),
                            allowed_version_ids: self.versions_in_range(node_id, range),
                        });
                    }
                }
                External::FromDependencyOf(source, source_range, target, target_range) => {
                    if let Some(conflict) = self
                        .conflicts
                        .get(source)
                        .or_else(|| self.conflicts.get(target))
                    {
                        reasons.insert(conflict_reason(conflict));
                    } else if source == ROOT_NODE_ID && !is_internal_node(target) {
                        reasons.insert(ReasonOutput::Presence {
                            node_id: target.clone(),
                            allowed_version_ids: self.versions_in_range(target, target_range),
                        });
                    } else if !is_internal_node(source) && !is_internal_node(target) {
                        reasons.insert(ReasonOutput::Dependency {
                            source_node_id: source.clone(),
                            source_version_ids: self.versions_in_range(source, source_range),
                            target_node_id: target.clone(),
                            allowed_version_ids: self.versions_in_range(target, target_range),
                        });
                    }
                }
                External::Custom(node_id, range, _) => {
                    if !is_internal_node(node_id) {
                        reasons.insert(ReasonOutput::NoVersions {
                            node_id: node_id.clone(),
                            allowed_version_ids: self.versions_in_range(node_id, range),
                        });
                    }
                }
            },
        }
    }
}

impl DependencyProvider for SolverModel {
    type P = String;
    type V = u32;
    type VS = Ranges<u32>;
    type M = String;
    type Err = SolverAbort;
    type Priority = (Reverse<usize>, Reverse<String>);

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
            .get(package)
            .map(|node| {
                node.versions
                    .keys()
                    .filter(|version_id| range.contains(version_id))
                    .count()
            })
            .unwrap_or(0);
        (Reverse(candidate_count), Reverse(package.clone()))
    }

    fn choose_version(
        &self,
        package: &Self::P,
        range: &Self::VS,
    ) -> Result<Option<Self::V>, Self::Err> {
        self.counters
            .decisions
            .set(self.counters.decisions.get().saturating_add(1));
        Ok(self.nodes.get(package).and_then(|node| {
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
            .get(package)
            .and_then(|node| node.versions.get(version))
        else {
            return Ok(Dependencies::Unavailable(
                "candidate dependencies unavailable".to_owned(),
            ));
        };
        Ok(Dependencies::Available(
            record
                .dependencies
                .iter()
                .map(|constraint| {
                    (
                        constraint.node_id.clone(),
                        ranges_from_ids(&constraint.allowed_version_ids),
                    )
                })
                .collect::<DependencyConstraints<_, _>>(),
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
        if now_ms() - self.started_at_ms > self.limits.max_duration_ms as f64 {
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

fn validate_input_shape(input: &SolveInput) -> Result<(), RejectedReason> {
    if input.nodes.len() > MAX_NODES || input.root_requirements.len() > MAX_NODES {
        return Err(RejectedReason::InvalidInput);
    }
    let mut node_ids = BTreeSet::new();
    let mut version_count = 0usize;
    let mut relation_count = input.root_requirements.len();
    validate_constraints(&input.root_requirements, None)?;

    for node in &input.nodes {
        validate_public_node_id(&node.node_id)?;
        if !node_ids.insert(node.node_id.as_str()) {
            return Err(RejectedReason::InvalidInput);
        }
        let mut version_ids = BTreeSet::new();
        for version in &node.versions {
            if version.version_id == 0 || !version_ids.insert(version.version_id) {
                return Err(RejectedReason::InvalidInput);
            }
            validate_constraints(&version.dependencies, Some(&node.node_id))?;
            validate_constraints(&version.conflicts, Some(&node.node_id))?;
            relation_count = relation_count
                .saturating_add(version.dependencies.len())
                .saturating_add(version.conflicts.len());
        }
        version_count = version_count.saturating_add(node.versions.len());
        let preferred = node
            .preferred_version_ids
            .iter()
            .copied()
            .collect::<BTreeSet<_>>();
        if preferred.len() != node.preferred_version_ids.len() || preferred != version_ids {
            return Err(RejectedReason::InvalidInput);
        }
    }
    if version_count > MAX_VERSIONS || relation_count > MAX_RELATIONS {
        return Err(RejectedReason::InvalidInput);
    }
    Ok(())
}

fn validate_constraints(
    constraints: &[ConstraintInput],
    owner: Option<&str>,
) -> Result<(), RejectedReason> {
    let mut targets = BTreeSet::new();
    for constraint in constraints {
        validate_public_node_id(&constraint.node_id)?;
        if owner == Some(constraint.node_id.as_str()) || !targets.insert(&constraint.node_id) {
            return Err(RejectedReason::InvalidInput);
        }
        let version_ids = constraint
            .allowed_version_ids
            .iter()
            .copied()
            .collect::<BTreeSet<_>>();
        if version_ids.len() != constraint.allowed_version_ids.len() || version_ids.contains(&0) {
            return Err(RejectedReason::InvalidInput);
        }
    }
    Ok(())
}

fn validate_relation_versions(
    input: &SolveInput,
    nodes: &BTreeMap<String, NodeRecord>,
) -> Result<(), RejectedReason> {
    for constraint in input.root_requirements.iter().chain(
        input
            .nodes
            .iter()
            .flat_map(|node| node.versions.iter())
            .flat_map(|version| version.dependencies.iter().chain(&version.conflicts)),
    ) {
        let Some(target) = nodes.get(&constraint.node_id) else {
            return Err(RejectedReason::InvalidInput);
        };
        if constraint
            .allowed_version_ids
            .iter()
            .any(|version_id| !target.versions.contains_key(version_id))
        {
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

fn ranges_from_ids(version_ids: &[u32]) -> Ranges<u32> {
    version_ids
        .iter()
        .fold(Ranges::empty(), |range, version_id| {
            range.union(&Ranges::singleton(*version_id))
        })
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

    match resolve(&model, ROOT_NODE_ID.to_owned(), 1_u32) {
        Ok(solution) => {
            let mut selections = solution
                .into_iter()
                .filter(|(node_id, _)| !is_internal_node(node_id))
                .map(|(node_id, version_id)| SelectionOutput {
                    node_id,
                    version_id,
                })
                .collect::<Vec<_>>();
            selections.sort_by(|left, right| left.node_id.cmp(&right.node_id));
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
}

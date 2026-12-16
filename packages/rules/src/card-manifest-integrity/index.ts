import { z } from 'zod';

import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';

import {
  DAOYUAN_CORE_COMPONENT_ID,
  DAOYUAN_CORE_ID,
  WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE,
  cardManifestDataSchemaV1,
  cardManifestDataSchemaV2,
  decodePersistedCardManifest,
  normalizeCardManifest,
  resolverRelationMapSchemaV1,
  type CardManifestData,
  type CardManifestDataV1,
} from '@daoyuan/domain/card-manifest';
import {
  createKnownDependencyGraph,
  findDependencyCycle,
  hasDependencyPath,
  type DependencyGraphNode,
} from '@daoyuan/domain/card-manifest/dependency-graph';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { normalizeReleaseRelations } from '@daoyuan/domain/resolution/historical-relations';

const externalResolverNodeBaseSchemaV1 = z.strictObject({
  id: packageIdSchemaV1,
  dependencies: resolverRelationMapSchemaV1,
  conflicts: resolverRelationMapSchemaV1,
});

export const cardManifestExternalNodeSchemaV1 = externalResolverNodeBaseSchemaV1
  .superRefine((node, context) => {
    for (const dependencyId of Object.keys(node.dependencies)) {
      if (dependencyId === node.id) {
        context.addIssue({
          code: 'custom',
          path: ['dependencies', dependencyId],
          message: 'An external resolver node cannot depend on itself',
        });
      }
      if (Object.hasOwn(node.conflicts, dependencyId)) {
        context.addIssue({
          code: 'custom',
          path: ['conflicts', dependencyId],
          message: 'A node cannot be both a dependency and a conflict',
        });
      }
    }

    if (Object.hasOwn(node.conflicts, node.id)) {
      context.addIssue({
        code: 'custom',
        path: ['conflicts', node.id],
        message: 'An external resolver node cannot conflict with itself',
      });
    }
  });

export const cardManifestExternalNodeInventorySchemaV1 = z.array(
  cardManifestExternalNodeSchemaV1,
).superRefine((nodes, context) => {
  const seen = new Set<string>();
  nodes.forEach((node, index) => {
    if (seen.has(node.id)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'id'],
        message: `Duplicate external resolver node: ${node.id}`,
      });
      return;
    }
    seen.add(node.id);
  });
});

export class CardManifestCatalogIntegrityError extends Error {
  readonly code = 'INVALID_CARD_MANIFEST_CATALOG' as const;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CardManifestCatalogIntegrityError';
  }
}

export class CardManifestNameConflictError extends Error {
  readonly code = 'CARD_MANIFEST_NAME_CONFLICT' as const;

  constructor(
    readonly recognizedName: string,
    readonly firstCoreVersion: string,
    readonly secondCoreVersion: string,
    options?: ErrorOptions,
  ) {
    super(
      `CardManifest name ${JSON.stringify(recognizedName)} is registered by both `
      + `${firstCoreVersion} and ${secondCoreVersion}`,
      options,
    );
    this.name = 'CardManifestNameConflictError';
  }
}

export type CardManifestExactNameMatch = Readonly<{
  coreVersion: string;
  kind: 'formal' | 'alias';
  name: string;
}>;

export type CardManifestExactNameIndex = Readonly<{
  entries: readonly CardManifestExactNameMatch[];
  find(name: unknown): CardManifestExactNameMatch | undefined;
}>;

export type CardManifestExternalNodeV1 = z.infer<
  typeof cardManifestExternalNodeSchemaV1
>;

type CatalogNode = DependencyGraphNode & Readonly<{
  conflicts: Readonly<Record<string, string>>;
}>;

type CardManifestCatalogTargets = Readonly<{
  manifest: CardManifestDataV1;
  externalNodes: readonly CardManifestExternalNodeV1[];
  nodes: readonly CatalogNode[];
}>;

function parseManifest(manifestInput: unknown): CardManifestDataV1 {
  const parsed = cardManifestDataSchemaV1.safeParse(manifestInput);
  if (parsed.success) return parsed.data;
  throw new CardManifestCatalogIntegrityError(
    'CardManifest is structurally invalid',
    { cause: parsed.error },
  );
}

/** Manifest data of either published version, as the exact-name index reads it. */
function parseAnyManifest(manifestInput: unknown): CardManifestData | CardManifestDataV1 {
  const current = cardManifestDataSchemaV2.safeParse(manifestInput);
  return current.success ? current.data : parseManifest(manifestInput);
}

function parseExternalNodes(
  externalNodeInventoryInput: unknown,
): readonly CardManifestExternalNodeV1[] {
  const parsed = cardManifestExternalNodeInventorySchemaV1.safeParse(
    externalNodeInventoryInput,
  );
  if (parsed.success) return parsed.data;
  throw new CardManifestCatalogIntegrityError(
    'External resolver node inventory is invalid',
    { cause: parsed.error },
  );
}

function hasExactRelations(
  actual: Readonly<Record<string, string>>,
  expected: Readonly<Record<string, string>>,
): boolean {
  const actualEntries = Object.entries(actual);
  const expectedEntries = Object.entries(expected);
  return actualEntries.length === expectedEntries.length
    && expectedEntries.every(([id, range]) => actual[id] === range);
}

/**
 * The historical reader's check of a shipped v1 manifest's two reviewed
 * character-pool components and their build-generated Regex. Single-core
 * manifests have neither: see `validateCharacterPoolTargets`.
 */
function validateWorkshopCharacterRegexContract(
  manifest: CardManifestDataV1,
): void {
  const {
    componentIds,
    coreVersions,
    members,
  } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  const componentsById = new Map(
    manifest.components.map((component) => [component.id, component] as const),
  );
  const entriesById = new Map(
    manifest.entries.map((entry) => [entry.entryId, entry] as const),
  );
  const reviewedEntryIds = new Set<string>(
    members.flatMap(({ generatedEntryId, sourceEntryId }) => [
      sourceEntryId,
      generatedEntryId,
    ]),
  );
  const generatedEntries = manifest.entries.filter(
    (entry) => entry.provenance === 'build-generated',
  );
  const hasReviewedSurface = componentsById.has(componentIds.legacy)
    || componentsById.has(componentIds.workshop)
    || generatedEntries.length > 0
    || manifest.entries.some(({ entryId }) => reviewedEntryIds.has(entryId));
  if (!hasReviewedSurface) return;

  if (
    !(coreVersions as readonly string[]).includes(manifest.coreVersion)
  ) {
    throw new CardManifestCatalogIntegrityError(
      'Workshop character Regex implementations use an unsupported core or catalog version',
    );
  }

  const legacyComponent = componentsById.get(componentIds.legacy);
  const workshopComponent = componentsById.get(componentIds.workshop);
  if (!legacyComponent || !workshopComponent) {
    throw new CardManifestCatalogIntegrityError(
      'Workshop character Regex implementations require both reviewed components',
    );
  }

  const dependency = { 'daoyuan.core': WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE };
  const expectedComponents = [
    {
      component: legacyComponent,
      memberEntryIds: members.map(({ sourceEntryId }) => sourceEntryId),
      conflicts: {
        [componentIds.workshop]: WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE,
      },
    },
    {
      component: workshopComponent,
      memberEntryIds: members.map(({ generatedEntryId }) => generatedEntryId),
      conflicts: {
        [componentIds.legacy]: WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE,
      },
    },
  ] as const;
  for (const expected of expectedComponents) {
    if (
      expected.component.required
      || JSON.stringify(expected.component.memberEntryIds)
        !== JSON.stringify(expected.memberEntryIds)
      || !hasExactRelations(expected.component.dependencies, dependency)
      || !hasExactRelations(expected.component.conflicts, expected.conflicts)
    ) {
      throw new CardManifestCatalogIntegrityError(
        `CardComponent ${expected.component.id} does not match its reviewed ownership and relations`,
      );
    }
  }

  const expectedGeneratedIds = new Set<string>(
    members.map(({ generatedEntryId }) => generatedEntryId),
  );
  if (
    generatedEntries.length !== members.length
    || generatedEntries.some(({ entryId }) => !expectedGeneratedIds.has(entryId))
  ) {
    throw new CardManifestCatalogIntegrityError(
      'CardManifest may build-generate only the eight reviewed character Regex entries',
    );
  }

  for (const { generatedEntryId, sourceEntryId } of members) {
    const sourceEntry = entriesById.get(sourceEntryId);
    const generatedEntry = entriesById.get(generatedEntryId);
    if (
      !sourceEntry
      || sourceEntry.kind !== 'regex'
      || sourceEntry.provenance !== 'source-backed'
      || !sourceEntry.tavernRegex
      || !generatedEntry
      || generatedEntry.kind !== 'regex'
      || generatedEntry.provenance !== 'build-generated'
      || generatedEntry.derivedFromEntryId !== sourceEntryId
    ) {
      throw new CardManifestCatalogIntegrityError(
        `CardManifest character Regex relation is not reviewed: ${sourceEntryId}`,
      );
    }
  }
}

/**
 * Validates the structural and referential part of a shipped v1 CardManifest
 * catalog: the historical reader's integrity, which every shipped manifest
 * keeps passing. Use `validateCardManifestCoreTargetIntegrity` for the
 * single-core model.
 *
 * This deliberately does not claim that an external package graph is acyclic
 * or core-reachable. Callers that only know package identities (rather than an
 * exact version selection) may use this boundary before deferring the graph
 * proof to the resolver. Passing version-union package relations here would
 * turn that incomplete inventory into a false graph.
 */
export function validateCardManifestCatalogTargetIntegrity(
  manifestInput: unknown,
  externalNodeInventoryInput: unknown = [],
): CardManifestCatalogTargets {
  return validateDecodedTargets(parseManifest(manifestInput), externalNodeInventoryInput);
}

/**
 * An external package node as resolution reads it: its verified relations
 * interpreted by `normalizeReleaseRelations`. A dependency on a historical card
 * component names `daoyuan.core` or the official character-pool DLC; a
 * conflict with a card component makes that release ineligible for
 * installation, which is a resolution outcome rather than a catalog defect,
 * so it names no target here.
 */
function normalizedExternalNode(node: CardManifestExternalNodeV1): CatalogNode {
  const relations = normalizeReleaseRelations(node);
  return {
    id: node.id,
    dependencies: Object.fromEntries(relations.dependencies.map(({ targetId, range }) => [targetId, range])),
    conflicts: Object.fromEntries(relations.conflicts.map(({ targetId, range }) => [targetId, range])),
  };
}

function assertKnownTargets(nodes: readonly CatalogNode[]): void {
  const knownNodeIds = new Set(nodes.map((node) => node.id));
  for (const node of nodes) {
    for (const dependencyId of Object.keys(node.dependencies)) {
      if (!knownNodeIds.has(dependencyId)) {
        throw new CardManifestCatalogIntegrityError(
          `Unknown dependency target ${dependencyId} declared by ${node.id}`,
        );
      }
    }
    for (const conflictId of Object.keys(node.conflicts)) {
      if (!knownNodeIds.has(conflictId)) {
        throw new CardManifestCatalogIntegrityError(
          `Unknown conflict target ${conflictId} declared by ${node.id}`,
        );
      }
    }
  }
}

function assertAcyclic(nodes: readonly CatalogNode[]): ReturnType<typeof createKnownDependencyGraph> {
  const dependencyGraph = createKnownDependencyGraph(nodes);
  const cycle = findDependencyCycle(dependencyGraph);
  if (cycle) {
    throw new CardManifestCatalogIntegrityError(
      `Resolver dependency cycle: ${cycle.join(' -> ')}`,
    );
  }
  return dependencyGraph;
}

function validateDecodedTargets(
  manifest: CardManifestDataV1,
  externalNodeInventoryInput: unknown,
): CardManifestCatalogTargets {
  validateWorkshopCharacterRegexContract(manifest);
  const externalNodes = parseExternalNodes(externalNodeInventoryInput);
  // A shipped v1 manifest keeps its own component graph; external packages
  // are read as resolution reads them.
  const nodes: readonly CatalogNode[] = [
    ...manifest.components,
    ...externalNodes.map(normalizedExternalNode),
  ];
  assertKnownTargets(nodes);
  return Object.freeze({ manifest, externalNodes, nodes });
}

/**
 * Validates a complete, frozen resolver-node catalog for one shipped v1
 * CardManifest, the historical reader's integrity.
 *
 * The manifest schema deliberately cannot prove package edges because package
 * releases live outside the manifest. Callers must provide the exact external
 * DLC/MOD release nodes used by the frozen catalog; an omitted inventory is an
 * empty inventory and therefore fails closed when the manifest has package
 * relations.
 */
export function validateCardManifestCatalogIntegrity(
  manifestInput: unknown,
  externalNodeInventoryInput: unknown = [],
): CardManifestDataV1 {
  return validateDecodedCardManifestCatalogIntegrity(parseManifest(manifestInput), externalNodeInventoryInput);
}

/** The same graph proof for a manifest already admitted by its versioned codec. */
export function validateDecodedCardManifestCatalogIntegrity(
  manifest: CardManifestDataV1,
  externalNodeInventoryInput: unknown = [],
): CardManifestDataV1 {
  const { nodes } = validateDecodedTargets(manifest, externalNodeInventoryInput);
  const dependencyGraph = assertAcyclic(nodes);

  for (const component of manifest.components) {
    if (component.id === DAOYUAN_CORE_COMPONENT_ID) continue;
    if (!hasDependencyPath(
      dependencyGraph,
      component.id,
      DAOYUAN_CORE_COMPONENT_ID,
    )) {
      throw new CardManifestCatalogIntegrityError(
        `CardComponent ${component.id} does not reach ${DAOYUAN_CORE_COMPONENT_ID}`,
      );
    }
  }

  return manifest;
}

/**
 * Builds the exact, case-sensitive name admission index for a full manifest
 * catalog of shipped v1 and single-core v2 manifest data. Names are never
 * normalized, parsed for versions, or inferred from source contents at this
 * boundary.
 */
export function createCardManifestExactNameIndex(
  manifestInputs: readonly unknown[],
): CardManifestExactNameIndex {
  const matchesByName = new Map<string, CardManifestExactNameMatch>();
  const coreVersions = new Set<string>();

  for (const manifestInput of manifestInputs) {
    const manifest = parseAnyManifest(manifestInput);
    if (coreVersions.has(manifest.coreVersion)) {
      throw new CardManifestCatalogIntegrityError(
        `Duplicate CardManifest core version: ${manifest.coreVersion}`,
      );
    }
    coreVersions.add(manifest.coreVersion);

    const recognizedNames = [
      { kind: 'formal' as const, name: manifest.source.formalName },
      ...manifest.source.aliases.map((name) => ({ kind: 'alias' as const, name })),
    ];
    for (const { kind, name } of recognizedNames) {
      const existing = matchesByName.get(name);
      if (existing) {
        throw new CardManifestNameConflictError(
          name,
          existing.coreVersion,
          manifest.coreVersion,
        );
      }
      matchesByName.set(name, Object.freeze({
        coreVersion: manifest.coreVersion,
        kind,
        name,
      }));
    }
  }

  const entries = Object.freeze([...matchesByName.values()].sort((left, right) => (
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0
  )));
  return Object.freeze({
    entries,
    find(name: unknown): CardManifestExactNameMatch | undefined {
      return typeof name === 'string' ? matchesByName.get(name) : undefined;
    },
  });
}

type CardManifestCoreTargets = Readonly<{
  manifest: CardManifestData;
  externalNodes: readonly CardManifestExternalNodeV1[];
  nodes: readonly CatalogNode[];
}>;

/**
 * The character-pool DLC patches the eight `sourceEntryId` Regex of each core
 * version it supports in place, so each must be a built-in Regex with the
 * normalized Tavern target its patch is evaluated against.
 */
function validateCharacterPoolTargets(manifest: CardManifestData): void {
  const { coreVersions, members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  if (!(coreVersions as readonly string[]).includes(manifest.coreVersion)) return;
  const entriesById = new Map(manifest.entries.map((entry) => [entry.entryId, entry] as const));
  for (const { sourceEntryId } of members) {
    const entry = entriesById.get(sourceEntryId);
    if (entry === undefined || !('tavernRegex' in entry) || entry.tavernRegex === undefined) {
      throw new CardManifestCatalogIntegrityError(
        `Character-pool target ${sourceEntryId} is not a built-in Regex of core ${manifest.coreVersion}`,
      );
    }
  }
}

function validateCoreStructure(manifest: CardManifestData): void {
  const entryIds = new Set<string>();
  for (const { entryId } of manifest.entries) {
    if (entryIds.has(entryId)) {
      throw new CardManifestCatalogIntegrityError(`Duplicate managed entry ID: ${entryId}`);
    }
    entryIds.add(entryId);
  }
  const groupIds = new Set<string>();
  for (const group of manifest.entryGroups) {
    if (group.id === DAOYUAN_CORE_ID) {
      throw new CardManifestCatalogIntegrityError('An Entry Group cannot take the core ID');
    }
    if (groupIds.has(group.id)) {
      throw new CardManifestCatalogIntegrityError(`Duplicate Entry Group ID: ${group.id}`);
    }
    groupIds.add(group.id);
    if (group.memberEntryIds.length === 0) {
      throw new CardManifestCatalogIntegrityError(`Entry Group ${group.id} has no members`);
    }
    const members = new Set<string>();
    for (const entryId of group.memberEntryIds) {
      if (!entryIds.has(entryId)) {
        throw new CardManifestCatalogIntegrityError(`Entry Group ${group.id} names unknown entry ${entryId}`);
      }
      if (members.has(entryId)) {
        throw new CardManifestCatalogIntegrityError(`Entry Group ${group.id} repeats entry ${entryId}`);
      }
      members.add(entryId);
    }
  }
}

function validateDecodedCoreTargets(
  manifest: CardManifestData,
  externalNodeInventoryInput: unknown,
): CardManifestCoreTargets {
  validateCoreStructure(manifest);
  validateCharacterPoolTargets(manifest);
  const externalNodes = parseExternalNodes(externalNodeInventoryInput);
  const nodes: readonly CatalogNode[] = [
    { id: DAOYUAN_CORE_ID, dependencies: {}, conflicts: {} },
    ...externalNodes.map(normalizedExternalNode),
  ];
  assertKnownTargets(nodes);
  return Object.freeze({ manifest, externalNodes, nodes });
}

function parseCoreManifest(manifestInput: unknown): CardManifestData {
  const parsed = cardManifestDataSchemaV2.safeParse(manifestInput);
  if (parsed.success) return parsed.data;
  throw new CardManifestCatalogIntegrityError(
    'CardManifest is structurally invalid',
    { cause: parsed.error },
  );
}

/**
 * The structural and referential integrity of one card as the single core:
 * unique entries, Entry Groups that name existing entries and never the core,
 * the eight character-pool targets as built-in Regex for every core version
 * the character-pool contract supports, and external package relations, read
 * through `normalizeReleaseRelations`, that name only the core or a listed
 * package. Like the v1 target check it proves nothing about the external graph.
 */
export function validateCardManifestCoreTargetIntegrity(
  manifestInput: unknown,
  externalNodeInventoryInput: unknown = [],
): CardManifestCoreTargets {
  return validateDecodedCoreTargets(parseCoreManifest(manifestInput), externalNodeInventoryInput);
}

/** The single-core integrity of manifest data already decoded or normalized. */
export function validateDecodedCardManifestCoreIntegrity(
  manifest: CardManifestData,
  externalNodeInventoryInput: unknown = [],
): CardManifestData {
  assertAcyclic(validateDecodedCoreTargets(manifest, externalNodeInventoryInput).nodes);
  return manifest;
}

/**
 * The complete single-core integrity of CardManifest v2 data, with a frozen
 * external package inventory whose dependency graph must be acyclic.
 */
export function validateCardManifestCoreIntegrity(
  manifestInput: unknown,
  externalNodeInventoryInput: unknown = [],
): CardManifestData {
  return validateDecodedCardManifestCoreIntegrity(parseCoreManifest(manifestInput), externalNodeInventoryInput);
}

/**
 * The integrity of a published CardManifest envelope of any version, read as
 * the single core. A shipped v1 manifest first passes the historical reader's
 * integrity against its own components, exactly as published; its normalized
 * single core then passes the single-core integrity. The envelope is never
 * rewritten, so its bytes and hash stay its identity.
 */
export function validatePersistedCardManifestIntegrity(
  envelopeInput: unknown,
  externalNodeInventoryInput: unknown = [],
): CardManifestData {
  let envelope;
  try {
    envelope = decodePersistedCardManifest(envelopeInput);
  } catch (error) {
    throw new CardManifestCatalogIntegrityError('CardManifest is structurally invalid', { cause: error });
  }
  if (envelope.schemaVersion === 1) {
    validateDecodedCardManifestCatalogIntegrity(envelope.data, externalNodeInventoryInput);
  }
  return validateDecodedCardManifestCoreIntegrity(normalizeCardManifest(envelope), externalNodeInventoryInput);
}

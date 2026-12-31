import { isWorkshopCharacterPoolCoreVersion } from '@daoyuan/content/versioning/cards';
import { injectionForCard } from '@daoyuan/content/workshop-identity';
import * as z from 'zod';

import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';

import {
  DAOYUAN_CORE_ID,
  WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE,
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
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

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

  if (!isWorkshopCharacterPoolCoreVersion(manifest.coreVersion)) {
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

  const dependency = { [DAOYUAN_CORE_ID]: WORKSHOP_CHARACTER_POOL_COMPONENT_RANGE };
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
 * An external package node as resolution reads it: its verified relations
 * interpreted by `normalizeReleaseRelations`. A dependency on a historical card
 * component names `daoyuan.core` or the official character-pool DLC; a
 * conflict with a card component makes that release ineligible for
 * installation, which is a resolution outcome rather than a catalog defect,
 * so it names no target here.
 */
function normalizedExternalNode(node: CardManifestExternalNodeV1, card: { coreVersion: string }): CatalogNode {
  const relations = normalizeReleaseRelations(node, card);
  return {
    id: node.id,
    dependencies: Object.fromEntries(relations.dependencies.map(({ targetId, range }) => [targetId, range])),
    conflicts: Object.fromEntries(relations.conflicts.map(({ targetId, range }) => [targetId, range])),
  };
}

function assertKnownTargets(nodes: readonly CatalogNode[]): void {
  const knownNodeIds = new Set(nodes.map((node) => node.id));
  if (knownNodeIds.size !== nodes.length) {
    throw new CardManifestCatalogIntegrityError('A card node and an external package share an ID');
  }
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

/** A shipped v1 manifest keeps its own component graph; external packages are read as resolution reads them. */
function historicalNodes(
  manifest: CardManifestDataV1,
  externalNodeInventoryInput: unknown,
): readonly CatalogNode[] {
  validateWorkshopCharacterRegexContract(manifest);
  return [
    ...manifest.components,
    ...parseExternalNodes(externalNodeInventoryInput).map(node => normalizedExternalNode(node, manifest)),
  ];
}

/**
 * Builds the exact, case-sensitive name index for a decoded manifest
 * catalog. Names are never normalized, parsed for versions, or inferred from
 * source contents at this boundary.
 */
export function createCardManifestExactNameIndex(
  manifests: readonly (CardManifestData | CardManifestDataV1)[],
): CardManifestExactNameIndex {
  const matchesByName = new Map<string, CardManifestExactNameMatch>();
  const coreVersions = new Set<string>();

  for (const manifest of manifests) {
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

  const entries = Object.freeze([...matchesByName.values()].sort((left, right) => compareUtf16CodeUnits(left.name, right.name)));
  return Object.freeze({
    entries,
    find(name: unknown): CardManifestExactNameMatch | undefined {
      return typeof name === 'string' ? matchesByName.get(name) : undefined;
    },
  });
}

/**
 * The character-pool DLC patches the eight `sourceEntryId` Regex of each core
 * version it supports in place, so each must be a built-in Regex with the
 * normalized Tavern target its patch is evaluated against.
 */
function validateCharacterPoolTargets(manifest: CardManifestData): void {
  const { members } = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  if (!isWorkshopCharacterPoolCoreVersion(manifest.coreVersion)) return;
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

/** The single-core model: the core, the card's own DLCs and the external packages. */
function singleCoreNodes(
  manifest: CardManifestData,
  externalNodeInventoryInput: unknown,
): readonly CatalogNode[] {
  validateCharacterPoolTargets(manifest);
  const pool = injectionForCard(manifest.coreVersion);
  return [
    { id: DAOYUAN_CORE_ID, dependencies: {}, conflicts: {} },
    ...[...manifest.preinstalledDlcs ?? [], ...pool ? [pool] : []].map(({ packageId }) => ({
      id: packageId, dependencies: { [DAOYUAN_CORE_ID]: manifest.coreVersion }, conflicts: {},
    })),
    ...parseExternalNodes(externalNodeInventoryInput).map(node => normalizedExternalNode(node, manifest)),
  ];
}

/**
 * The referential integrity of a decoded card: its character-pool targets, and
 * external package relations that name only the card's nodes or a listed
 * package. Shipped v1 data is judged by its own components, exactly as
 * published; v2 data as one core with Entry Groups.
 *
 * This proves nothing about the external graph. A caller that only knows
 * package identities, not an exact version selection, stops here and leaves
 * the graph to the resolver: version-union relations would make a false graph.
 */
export function validateCardManifestTargets(
  manifest: CardManifestData | CardManifestDataV1,
  externalNodeInventoryInput: unknown = [],
): readonly CatalogNode[] {
  const nodes = 'components' in manifest
    ? historicalNodes(manifest, externalNodeInventoryInput)
    : singleCoreNodes(manifest, externalNodeInventoryInput);
  assertKnownTargets(nodes);
  return nodes;
}

/**
 * The complete integrity of a decoded card in a frozen resolver catalog: its
 * targets, an acyclic graph and, for v1, components that all reach the core.
 *
 * The manifest cannot prove package edges, because releases live outside it.
 * Callers give the exact external release nodes of the catalog; an omitted
 * inventory is empty, so a manifest with package relations fails closed.
 */
export function validateCardManifestIntegrity(
  manifest: CardManifestData | CardManifestDataV1,
  externalNodeInventoryInput: unknown = [],
): void {
  const dependencyGraph = assertAcyclic(validateCardManifestTargets(manifest, externalNodeInventoryInput));
  if (!('components' in manifest)) return;
  for (const component of manifest.components) {
    if (component.id === DAOYUAN_CORE_ID) continue;
    if (!hasDependencyPath(
      dependencyGraph,
      component.id,
      DAOYUAN_CORE_ID,
    )) {
      throw new CardManifestCatalogIntegrityError(
        `CardComponent ${component.id} does not reach ${DAOYUAN_CORE_ID}`,
      );
    }
  }
}

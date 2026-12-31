import type { PublishedCardManifest } from '@daoyuan/domain/card-manifest';
import { DAOYUAN_CORE_ID, cardDlcs } from '@daoyuan/content/workshop-identity';
import satisfies from 'semver/functions/satisfies';
import { builtinDlcNode, normalizeReleaseRelations, reservedPackageRecord, type NormalizedReleaseRelations, type ResolutionRelation } from '@daoyuan/domain/resolution/historical-relations';
import { replacementLoadOrder } from '@daoyuan/domain/resolution/replacement-targets';
import { compareWorkshopEntryPatchDeclarations, workshopReplacementDocument } from '@daoyuan/domain/entry-patch';
import { matchesCanonicalJsonText, matchesParsedCanonicalJsonBytes } from '@daoyuan/schema/canonical-json';
import * as z from 'zod';

import {
  workshopTavernReleaseCoordinateKeyV1,
  type WorkshopTavernArtifactTransferV1,
  type WorkshopTavernReleaseIdentityV1,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernPlanSourcePackageV3,
  type WorkshopTavernPlanTargetPackageV3,
  type WorkshopTavernRegistryIdentityV1,
  type WorkshopTavernFrameMessage,
} from '@daoyuan/domain/tavern';
import {
  registrySnapshotDescriptorWireSchemaV1,
} from '@daoyuan/domain/registry/authority';
import { dymodEntriesByPath, type DymodEntryDocumentV1, type DymodReplacementDocument } from '@daoyuan/domain/dymod/manifest-wire';
import {
  type WorkshopDymodManifestWire,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import {
  WorkshopDymodVerificationError,
  type WorkshopDymodCryptoError,
  type WorkshopDymodRejectionReason,
  type WorkshopDymodVerificationStage,
} from './errors';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  isWorkshopInstallableEntry,
  isWorkshopReplacementEntry,
  workshopReleaseInventoryEntryIds,
  workshopReplacementEntries,
  type WorkshopAddedEntry,
  type WorkshopInstallableEntry,
} from '@daoyuan/domain/entry-content/facts';
import type { DymodArchiveContentFile } from '../dymod-archive/zip/read';
import {
  REGISTRY_INDEX_MAX_CARD_MANIFESTS,
  REGISTRY_INDEX_MAX_PACKAGES,
  REGISTRY_INDEX_MAX_RELEASES,
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/snapshot-limits';
import type * as Effect from 'effect/Effect';

const decoder = new TextDecoder('utf-8', { fatal: true });

// Verified material feeds installation, so it holds only the entries the host
// installs: the physical entries a release adds, and its replacements apart.
type WorkshopDymodReleaseEntry = WorkshopInstallableEntry<WorkshopAddedEntry<WorkshopReleaseDocument['entries'][string]>>;

type ProviderInventory = Readonly<{
  declarations: readonly Readonly<{ entryId: string; kind: string; target: WorkshopTavernApplyPlan['target']['replacements'][number]['target'] }>[];
}>;

export type WorkshopTavernVerifiedPlanSelection = Readonly<{
  source: (WorkshopTavernPlanSourcePackageV3 & ProviderInventory) | null;
  target: (WorkshopTavernPlanTargetPackageV3 & ProviderInventory) | null;
}>;

type VerifiedReleaseEntry<Entry extends WorkshopDymodReleaseEntry> = Entry extends unknown
  ? Readonly<{
      entryId: string;
      kind: Entry['type'];
      defaultEnabled: boolean;
      content: Entry['content'];
    }>
  : never;

export type WorkshopDymodVerifiedReleaseEntry = VerifiedReleaseEntry<WorkshopDymodReleaseEntry>;

/**
 * One replacement a verified release declares: its own entry ID, the kind
 * and stable identity of the existing entry it patches, and the published
 * patch exactly as signed. It owns no physical entry, switch or ordering slot.
 */
export type WorkshopDymodVerifiedReleaseReplacement = DymodReplacementDocument & Readonly<{
  entryId: string;
  kind: WorkshopDymodReleaseEntry['type'];
}>;

export type WorkshopDymodVerifiedRegistryRelease = WorkshopTavernReleaseIdentityV1;

export type WorkshopDymodVerifiedRegistryAuthority = Readonly<{
  identity: WorkshopTavernRegistryIdentityV1;
  validFromEpochMilliseconds: number;
  expiresAtEpochMilliseconds: number;
  releases: readonly WorkshopDymodVerifiedRegistryRelease[];
}>;

export type WorkshopDymodVerifiedReleaseMaterial = Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  package: WorkshopReleaseDocument['package'];
  /** The physical entries the release adds, in signed inventory order. */
  entries: readonly WorkshopDymodVerifiedReleaseEntry[];
  /** The release's replacement declarations, by binary entry ID. */
  replacements: readonly WorkshopDymodVerifiedReleaseReplacement[];
}>;

export type WorkshopDymodVerifiedTransport = Readonly<{
  /** Only built-in replacements need the matching card from the signed Index. */
  cardManifest?: PublishedCardManifest;
  historicalCard?: (version: string) => PublishedCardManifest | undefined;
  /** A yanked document can identify a captured removal, never supply target content. */
  removalSources?: ReadonlyMap<string, WorkshopDymodVerifiedReleaseMaterial>;
  historicalEntries?: ReadonlyMap<string, WorkshopDymodVerifiedReleaseMaterial['entries']>;
  registry: WorkshopDymodVerifiedRegistryAuthority;
  materials: readonly WorkshopDymodVerifiedReleaseMaterial[];
}>;

type TransportInput = Readonly<Pick<Extract<WorkshopTavernFrameMessage, { type: 'prepare-apply' }>,
  'plan' | 'registrySnapshot' | 'historicalDocuments'> & {
  artifacts: readonly WorkshopTavernArtifactTransferV1[];
}>;

export type WorkshopDymodTransportVerifier = Readonly<{
  verify(input: TransportInput): Promise<WorkshopDymodVerifiedTransport>;
  /** Only after frame admission. A single-use MessagePort receiver can surrender its buffers. */
  verifyDecoded(input: TransportInput, ownership?: 'transfer'): Effect.Effect<WorkshopDymodVerifiedTransport, WorkshopDymodVerificationError | WorkshopDymodCryptoError>;
}>;

export type WorkshopDymodTransportVerifierOptions = Readonly<{
  now?: () => number;
}>;

const registryIndexArtifactIdentitySchema = z.looseObject({
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
  byteLength: z.number().int().positive().safe(),
  mediaType: z.literal(DYMOD_ARTIFACT_MEDIA_TYPE),
});

const registryIndexReleaseDocumentIdentitySchema = z.looseObject({
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
  byteLength: z.number().int().positive()
    .max(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES).safe(),
  mediaType: z.literal('application/json'),
});

const registryIndexAvailableReleaseSchema = z.looseObject({
  version: z.string().min(1).max(256),
  availability: z.enum(['available', 'yanked']),
  artifact: registryIndexArtifactIdentitySchema,
  releaseDocument: registryIndexReleaseDocumentIdentitySchema,
});

const registryIndexCompactReleaseSchema = registryIndexAvailableReleaseSchema.extend({
  availability: z.enum(['available', 'yanked']).optional(),
  artifact: registryIndexArtifactIdentitySchema.omit({ mediaType: true }),
  releaseDocument: registryIndexReleaseDocumentIdentitySchema.omit({ mediaType: true }),
});

// Compact indexes omit empty maps. Retained packages still contribute
// relations even when the plan transfers no artifacts.
const registryRelations = z.object({
  dependencies: z.record(z.string(), z.string()).default({}),
  conflicts: z.record(z.string(), z.string()).default({}),
});

type SelectionTarget = Pick<WorkshopTavernApplyPlan['target'],
  'packages' | 'replacements' | 'installedBuiltinDlcs' | 'coreVersion'>;

const registryIndexHistoricalReleaseSchema = z.object({
  version: registryIndexAvailableReleaseSchema.shape.version,
});

const registryIndexPackageSchema = z.looseObject({
  packageId: z.string().min(1).max(256),
  availability: z.enum(['available', 'withdrawn']),
  releases: z.array(z.unknown())
    .min(1)
    .max(REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE),
});

/**
 * Lossless projection of the independently signed Index fields needed to bind
 * selected apply Releases. This is deliberately not a second full Registry
 * Index semantic decoder; canonical equality below retains the complete tree.
 */
const registryIndexSelectedMembershipProjectionSchema = z.strictObject({
  schemaVersion: z.literal(1),
  cardManifests: z.array(z.unknown()).max(REGISTRY_INDEX_MAX_CARD_MANIFESTS),
  packages: z.array(registryIndexPackageSchema)
    .max(REGISTRY_INDEX_MAX_PACKAGES),
});

// Installation authenticates the complete Index bytes. The opening locator
// is retained losslessly but is not interpreted by the runtime entry projector.
const registryIndexSelectedMembershipWireSchema = z.union([
  registryIndexSelectedMembershipProjectionSchema,
  registryIndexSelectedMembershipProjectionSchema.extend({ schemaVersion: z.union([z.literal(2), z.literal(3)]), openingDirectory: z.unknown() }),
  // Index v5 keeps the v4 compact release layout and adds a script count;
  // v6 adds a marker to a package-shared thumbnail. Neither changes membership.
  registryIndexSelectedMembershipProjectionSchema.extend({
    schemaVersion: z.union([z.literal(4), z.literal(5), z.literal(6), z.literal(7)]),
    openingDirectory: z.unknown(),
    packages: z.array(registryIndexPackageSchema.extend({
      availability: z.enum(['available', 'withdrawn']).optional(),
    })).max(REGISTRY_INDEX_MAX_PACKAGES),
  }),
]);

// Dispatch valid versions directly. Invalid input retains the shipped union's precise diagnostics.
const registryMembershipByVersion = z.discriminatedUnion('schemaVersion', registryIndexSelectedMembershipWireSchema.options);
const registryMembershipReader = {
  safeParse(input: unknown) {
    const result = registryMembershipByVersion.safeParse(input);
    return result.success ? result : registryIndexSelectedMembershipWireSchema.safeParse(input);
  },
};

export type RegistryReleaseMembership = Readonly<{
  release: WorkshopDymodVerifiedRegistryRelease;
  releaseDocumentByteLength: number;
  yanked?: boolean;
}>;

function fail(reason: WorkshopDymodRejectionReason, cause?: unknown): never {
  throw new WorkshopDymodVerificationError(reason, { cause });
}

function failRegistry(reason: WorkshopDymodRejectionReason, cause?: unknown): never {
  throw new WorkshopDymodVerificationError(reason, { stage: 'registry-snapshot', cause });
}

function decodeUtf8(
  bytes: Uint8Array,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    throw new WorkshopDymodVerificationError('encoding-invalid', { stage });
  }
  try {
    return decoder.decode(bytes);
  } catch (cause) {
    throw new WorkshopDymodVerificationError('encoding-invalid', { stage, cause });
  }
}

export function decodeCanonicalJson<Output>(
  bytes: Uint8Array,
  schema: Pick<z.ZodType<Output>, 'safeParse'>,
  stage: WorkshopDymodVerificationStage = 'artifacts',
): Output {
  const text = decodeUtf8(bytes, stage);
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (cause) {
    throw new WorkshopDymodVerificationError('json-invalid', { stage, cause });
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new WorkshopDymodVerificationError('schema-mismatch', { stage, cause: parsed.error });
  if (!matchesCanonicalJsonText(parsed.data, text)) throw new WorkshopDymodVerificationError('not-canonical', { stage });
  return parsed.data;
}

export type RegistryDescriptor = z.infer<
  typeof registrySnapshotDescriptorWireSchemaV1
>;

export function decodeRegistryIndex(bytes: Uint8Array) {
  return decodeCanonicalJson(
    bytes,
    registryMembershipReader,
    'registry-snapshot',
  );
}

export function releaseKey(release: Pick<WorkshopTavernReleaseIdentityV1, 'packageId' | 'version'>): string {
  return workshopTavernReleaseCoordinateKeyV1(release.packageId, release.version);
}

function decodeRegistryRelease<Release extends { version: string }>(
  schema: z.ZodType<Release>,
  input: unknown,
  versions: Set<string>,
): Release {
  const parsed = schema.safeParse(input);
  if (!parsed.success) failRegistry('schema-mismatch', parsed.error);
  if (versions.has(parsed.data.version)) failRegistry('release-duplicated');
  versions.add(parsed.data.version);
  return parsed.data;
}

/** Historical evidence may be yanked. It never counts toward installable membership. */
export function selectRegistryMemberships(
  index: ReturnType<typeof decodeRegistryIndex>,
  selected: Pick<ReadonlySet<string>, 'has'>,
  target: SelectionTarget = { packages: [], replacements: [] },
  historicalKeys?: ReadonlySet<string>,
) {
  const history = new Map<string, RegistryReleaseMembership>();
  const memberships = new Map<string, RegistryReleaseMembership>();
  const relations = new Map<string, NormalizedReleaseRelations>();
  const planned = new Set(target.packages.map(pkg => releaseKey(pkg.release)));
  const versionsById = new Map(target.packages.map(({ release }) => [release.packageId, release.version]));
  if (target.coreVersion) {
    versionsById.set(DAOYUAN_CORE_ID, target.coreVersion);
    for (const id of target.installedBuiltinDlcs ?? []) versionsById.set(id, target.coreVersion);
  }
  function recordRelations(key: string, input: unknown) {
    if (!planned.has(key)) return;
    const parsed = registryRelations.safeParse(input);
    if (!parsed.success) failRegistry('schema-mismatch', parsed.error);
    const normalized = normalizeReleaseRelations(parsed.data, target.coreVersion ? { coreVersion: target.coreVersion } : undefined);
    const matches = ({ targetId, range }: ResolutionRelation) => {
      const version = versionsById.get(targetId);
      return version !== undefined && satisfies(version, range);
    };
    // Without a core version the plan names no card, so neither the core nor
    // its built-in DLCs can be checked: a renamed card only removes packages.
    if (target.coreVersion && (normalized.ineligibleComponentIds.length
      || normalized.dependencies.some(dep => !matches(dep))
      || normalized.conflicts.some(matches))) failRegistry('relations-unsatisfied');
    relations.set(key, normalized);
  }
  const packageIds = new Set<string>();
  const available = index.schemaVersion >= 4 ? registryIndexCompactReleaseSchema : registryIndexAvailableReleaseSchema;
  let releaseCount = 0;
  for (const pkg of index.packages) {
    releaseCount += pkg.releases.length;
    if (reservedPackageRecord(pkg.packageId, pkg.availability === 'withdrawn') === 'colliding') failRegistry('package-identity-reserved');
    if (packageIds.has(pkg.packageId)) failRegistry('package-duplicated');
    if (releaseCount > REGISTRY_INDEX_MAX_RELEASES) failRegistry('over-limit');
    packageIds.add(pkg.packageId);
    const versions = new Set<string>();
    for (const input of pkg.releases) {
      if (pkg.availability === 'withdrawn') {
        const release = decodeRegistryRelease(registryIndexHistoricalReleaseSchema, input, versions);
        recordRelations(workshopTavernReleaseCoordinateKeyV1(pkg.packageId, release.version), input);
        continue;
      }
      const release = decodeRegistryRelease(available, input, versions);
      const key = workshopTavernReleaseCoordinateKeyV1(pkg.packageId, release.version);
      recordRelations(key, input);
      const historical = historicalKeys?.has(key);
      if (!historical && (release.availability === 'yanked' || !selected.has(key))) continue;
      const destination = historical ? history : memberships;
      destination.set(key, {
        release: Object.freeze({
          packageId: pkg.packageId,
          version: release.version,
          artifact: Object.freeze({
            sha256: release.artifact.sha256,
            byteLength: release.artifact.byteLength,
            mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
          }),
          releaseDocumentSha256: release.releaseDocument.sha256,
        }),
        releaseDocumentByteLength: release.releaseDocument.byteLength,
        ...(release.availability === 'yanked' && { yanked: true }),
      });
    }
  }
  if (target.installedBuiltinDlcs !== undefined) {
    if (!target.coreVersion) failRegistry('input-invalid');
    if (relations.size !== planned.size) failRegistry('release-not-in-index');
    const offered = cardDlcs(target.coreVersion);
    if (target.installedBuiltinDlcs.some(id => !offered.some(dlc => dlc.packageId === id))) failRegistry('builtin-dlc-not-offered');
  }
  if (target.replacements.some(item => item.declarations.length > 1)) verifyReplacementOrder(target, relations);
  return { memberships, history };
}

// The signed Index covers dependencies even for retained packages without artifact transfers.
function verifyReplacementOrder(
  target: SelectionTarget,
  relations: ReadonlyMap<string, NormalizedReleaseRelations>,
): void {
  const selected = target.packages.map(({ release: { packageId, version } }) => {
    const relation = relations.get(releaseKey({ packageId, version }));
    if (!relation) return failRegistry('release-not-in-index');
    return { packageId, version, dependencies: relation.dependencies };
  });
  // Core is always first. Its version does not participate in topological sorting.
  const coreVersion = target.coreVersion ?? '';
  for (const id of target.installedBuiltinDlcs ?? []) selected.push(builtinDlcNode(id, coreVersion));
  const order = replacementLoadOrder(coreVersion, selected);
  if (!order) return failRegistry('relations-unsatisfied');
  const positions = new Map(order.map((id, index) => [id, index]));
  for (const { declarations } of target.replacements) {
    const ordered = declarations.map(declaration => ({ ...declaration, loadOrder: positions.get(declaration.packageId)! }));
    for (let i = 1; i < ordered.length; i++) {
      if (compareWorkshopEntryPatchDeclarations(ordered[i - 1]!, ordered[i]!) >= 0) return failRegistry('replacement-order-mismatch');
    }
  }
}

export function createVerifiedRegistryAuthority(
  descriptor: RegistryDescriptor,
  evidence: WorkshopTavernApplyPlan['evidence'],
  memberships: ReadonlyMap<string, RegistryReleaseMembership>,
): WorkshopDymodVerifiedRegistryAuthority {
  return Object.freeze({
    identity: Object.freeze({
      trustDomain: descriptor.trustDomain,
      generation: descriptor.generation,
      indexSha256: descriptor.indexSha256,
    }),
    validFromEpochMilliseconds: Date.parse(descriptor.createdAt),
    expiresAtEpochMilliseconds: Date.parse(descriptor.expiresAt),
    releases: Object.freeze(evidence.map((release) => memberships.get(releaseKey(release))!.release)),
  });
}

export function createPlanSelections(
  plan: WorkshopTavernApplyPlan,
  history?: ReadonlySet<string>,
): ReadonlyMap<string, WorkshopTavernVerifiedPlanSelection> {
  // Only transferred evidence needs an inventory comparison. The wire groups
  // patches by target, but each release signs its own declarations.
  const selections = new Map<string, {
    source: WorkshopTavernVerifiedPlanSelection['source'];
    target: WorkshopTavernVerifiedPlanSelection['target'];
  }>();
  for (const key of history ?? []) selections.set(key, { source: null, target: null });
  for (const release of plan.evidence) selections.set(releaseKey(release), { source: null, target: null });
  function providersFor(side: WorkshopTavernApplyPlan['source' | 'target']) {
    const providers = new Map<string, ProviderInventory['declarations'][number][]>();
    for (const { kind, target, declarations } of side.replacements) {
      for (const declaration of declarations) {
        const key = releaseKey(declaration);
        if (!selections.has(key)) continue;
        const entries = providers.get(key) ?? [];
        entries.push({ entryId: declaration.entryId, kind, target });
        providers.set(key, entries);
      }
    }
    return providers;
  }
  const source = providersFor(plan.source);
  const target = providersFor(plan.target);
  for (const pkg of plan.source.packages) {
    const key = releaseKey(pkg.release);
    const selection = selections.get(key);
    if (selection) selection.source = { ...pkg, declarations: source.get(key) ?? [] };
  }
  for (const pkg of plan.target.packages) {
    const key = releaseKey(pkg.release);
    const selection = selections.get(key);
    if (selection) selection.target = { ...pkg, declarations: target.get(key) ?? [] };
  }
  return selections;
}

export function decodeArchiveContents(
  manifest: WorkshopDymodManifestWire,
  files: readonly DymodArchiveContentFile[],
  document: WorkshopReleaseDocument,
): Readonly<{
  entryDocuments: ReadonlyMap<string, DymodEntryDocumentV1 | DymodReplacementDocument>;
  textDocuments: ReadonlyMap<string, string>;
}> {
  const entryByPath = dymodEntriesByPath(manifest.payload);
  const entryDocuments = new Map<string, DymodEntryDocumentV1 | DymodReplacementDocument>();
  const textDocuments = new Map<string, string>();
  for (const { path, bytes } of files) {
    const indexed = entryByPath.get(path);
    if (indexed) {
      // The signed ReleaseDocument already supplied a decoded candidate.
      // Apply the archive version's strict schema and prove exact canonical
      // bytes, including member order and escaping, without a second JSON tree.
      const entry = document.entries[indexed.entryId];
      if (!entry) return fail('entry-inventory-mismatch');
      const candidate = isWorkshopReplacementEntry(entry) ? workshopReplacementDocument(entry) : entry.content;
      const parsed = indexed.schema.safeParse(candidate);
      if (!parsed.success) return fail('schema-mismatch', parsed.error);
      if (!matchesParsedCanonicalJsonBytes(parsed.data, bytes)) return fail('entry-content-mismatch');
      entryDocuments.set(indexed.entryId, parsed.data);
    } else {
      textDocuments.set(path, decodeUtf8(bytes));
    }
  }
  return Object.freeze({ entryDocuments, textDocuments });
}

// Additions consume signed slots. Replacements follow in binary ID order.
export function verifiedReleaseEntries(document: WorkshopReleaseDocument) {
  const signed = workshopReleaseInventoryEntryIds(document.ordering);
  // The decoded ReleaseDocument already proves the exact permutation of additions.
  const entries: WorkshopDymodVerifiedReleaseEntry[] = [];
  for (const entryId of signed) {
    const entry = document.entries[entryId];
    if (!entry || isWorkshopReplacementEntry(entry)) fail('entry-inventory-mismatch');
    if (isWorkshopInstallableEntry(entry)) {
      entries.push(Object.freeze({
        entryId,
        kind: entry.type,
        defaultEnabled: entry.defaultEnabled,
        content: entry.content,
      }) as WorkshopDymodVerifiedReleaseEntry);
    }
  }
  return Object.freeze(entries);
}

export function createVerifiedReleaseInventory(
  document: WorkshopReleaseDocument,
): Pick<WorkshopDymodVerifiedReleaseMaterial, 'entries' | 'replacements'> {
  const replacements = workshopReplacementEntries(document.entries).flatMap(([entryId, entry]) => (
    isWorkshopInstallableEntry(entry)
      ? [Object.freeze({ entryId, kind: entry.type, ...workshopReplacementDocument(entry) })]
      : []
  ));
  return { entries: verifiedReleaseEntries(document), replacements: Object.freeze(replacements) };
}

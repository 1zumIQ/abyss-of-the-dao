import { workshopEntryPatchTargetKey, type WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import {
  legacyAuthoringDraftCodecV3,
  materializedAuthoringDraftDataSchema,
  type MaterializedAuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import {
  isWorkshopEntryResourceKind,
  patchResourceSchema,
  seedWorkshopEntryResourceMetadata,
  type EntryContentResolver,
  type EntryContentResourceV1,
  type WorkshopEntryResourceContent,
  type WorkshopEntryResourceKind,
} from '@daoyuan/domain/entry-content/resource';
import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  isPublishedOriginalContent,
  workshopEntryBodyVersion,
  type WorkshopEntryKind,
  type WorkshopEntryContentVersion,
} from '@daoyuan/domain/entry-content';

import {
  storedValidationSnapshotDataSchema,
  validationSnapshotDataSchemaV3,
  type StoredValidationSnapshotData,
  type ValidationAssetSourceV1,
  type ValidationSnapshotDataV3,
} from '../validation-snapshot';
import {
  projectValidationSnapshotToSubmissionContent,
  storedSubmissionContentDataSchema,
  submissionContentCodec,
  type SubmissionOriginalReader,
  type SubmissionOriginalRequest,
  type StoredSubmissionContentData,
  type SubmissionContentData,
} from '../content';
import { packageReleaseAuthoringSnapshotCodec } from '../published-authoring-snapshot';

/** The identity hash persisted envelopes use: SHA-256 of canonical JSON. */
function canonicalJsonSha256(value: unknown): string {
  return bytesToHex(sha256(utf8ToBytes(requireCanonicalJson(value))));
}

export const validationTestIds = Object.freeze({
  packageRecordId: '01890d57-02d8-7cc1-98a1-123456789ab1',
  workItemId: '01890d57-02d8-7cc1-98a1-123456789ab2',
  draftId: '01890d57-02d8-7cc1-98a1-123456789ab3',
  snapshotId: '01890d57-02d8-7cc1-98a1-123456789ab4',
  validationRunId: '01890d57-02d8-7cc1-98a1-123456789ab5',
  entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789ab6',
  scriptEntryId: 'entry_01890d57-02d8-7cc1-98a1-123456789ab9',
  assetId:'asset_01890d57-02d8-7cc1-98a1-123456789ab7',
  privateObjectId: '01890d57-02d8-7cc1-98a1-123456789ab8',
  packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
});

export function validWorldbook() {
  return {
    id: 0,
    keys: [],
    secondary_keys: [],
    comment: 'Snow',
    content: 'A quiet field of snow.',
    constant: false,
    selective: false,
    insertion_order: 100,
    enabled: true,
    position: 'before_char' as const,
    use_regex: true as const,
    extensions: {
      position: 0,
      exclude_recursion: false,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: false,
      delay_until_recursion: false,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

export function createValidValidationDraft(): MaterializedAuthoringDraftData {
  return materializedAuthoringDraftDataSchema.parse({
    contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
    version: '1.0.0',
    displayName: 'Snow',
    summary: 'A small Workshop test package.',
    tags: ['story', 'visual'],
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [validationTestIds.entryId]: {
        type: 'worldbook',
        operation: 'add',
        content: {
          displayName: 'Snow',
          worldbook: validWorldbook(),
          images: [],
        },
      },
    },
    openingPresets: {},
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [validationTestIds.entryId],
      regexOrder: [],
      scriptOrder: [],
      styleOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
}

/** The valid Draft plus one enabled script entry in its own order. */
export function createValidScriptValidationDraft(): MaterializedAuthoringDraftData {
  const draft = createValidValidationDraft();
  return materializedAuthoringDraftDataSchema.parse({
    ...draft,
    entries: {
      ...draft.entries,
      [validationTestIds.scriptEntryId]: {
        type: 'script',
        operation: 'add',
        content: {
          name: 'Round counter',
          enabled: true,
          content: 'let rounds = 0;\neventOn("message_sent", () => { rounds += 1; });',
          info: '',
          button: { enabled: true, buttons: [] },
          data: {},
          export_with: { data: true, button: true },
        },
      },
    },
    ordering: { ...draft.ordering, scriptOrder: [validationTestIds.scriptEntryId] },
  });
}

/**
 * The fixture card as a single core that owns the eight character-pool
 * Regex, and the official DLC release that patches them in place.
 */
export function createValidTrustedCatalog(): TrustedCatalogSnapshotDataV2 {
  const coreVersion = '5.2.0';
  const poolRegexIds = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(({ sourceEntryId }) => sourceEntryId);
  return trustedCatalogSnapshotDataSchemaV2.parse({
    cardManifests: [{
      coreVersion,
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: poolRegexIds.map((entryId) => ({ entryId, kind: 'regex', defaultEnabled: true })),
      }],
    }],
    packages: [{
      availability: 'available',
      id: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId,
      type: 'dlc',
      releases: [{
        availability: 'available',
        version: coreVersion,
        artifactSha256: 'e'.repeat(64),
        blobIds: [],
        dependencies: { 'daoyuan.core': coreVersion },
        conflicts: {},
        contentVersion: 4,
        entries: poolRegexIds.map((entryId, index) => ({
          entryId: `entry_01890d57-02d8-7cc1-98a1-12345678a0d${index}`,
          kind: 'regex',
          operation: 'replace',
          target: { packageId: 'daoyuan.core', entryId },
        })),
      }],
    }],
  });
}

export function privateAssetSource(
  options: Readonly<{
    assetId?: string;
    privateObjectId?: string;
    sha256?: string;
    byteLength?: number;
    blurDataURL?: string;
  }> = {},
): ValidationAssetSourceV1 {
  const sha256 = options.sha256 ?? 'd'.repeat(64);
  return {
    kind: 'draft_private',
    environment: 'preview',
    privateObjectId: options.privateObjectId ?? validationTestIds.privateObjectId,
    blobId: `sha256:${sha256}`,
    sha256,
    mimeType: 'image/webp',
    normalizerVersion: 'static-lossless-webp-v3',
    width: 64,
    height: 64,
    byteLength: options.byteLength ?? 4_096,
    blurDataURL: options.blurDataURL ?? 'data:image/webp;base64,AAAA',
  };
}

export function createValidValidationSnapshot(options: Readonly<{
  draft?: MaterializedAuthoringDraftData;
  catalog?: TrustedCatalogSnapshotDataV2;
  assetSources?: Readonly<Record<string, ValidationAssetSourceV1>>;
  baseRelease?: ValidationSnapshotDataV3['baseRelease'];
}> = {}): ValidationSnapshotDataV3 {
  const draft = materializedAuthoringDraftDataSchema.parse(options.draft ?? createValidValidationDraft());
  const draftEnvelope = legacyAuthoringDraftCodecV3.encode(draft);
  const trustedCatalog = trustedCatalogSnapshotCodec.encode(
    options.catalog ?? createValidTrustedCatalog(),
  );
  return validationSnapshotDataSchemaV3.parse({
    packageRecordId: validationTestIds.packageRecordId,
    packageId: validationTestIds.packageId,
    packageType: 'mod',
    workItemId: validationTestIds.workItemId,
    draftId: validationTestIds.draftId,
    revision: 7,
    sourceDraftHash: canonicalJsonSha256(draftEnvelope),
    baseRelease: options.baseRelease ?? null,
    draft: draftEnvelope,
    assetSources: options.assetSources ?? {},
    catalogHash: canonicalJsonSha256(trustedCatalog),
    trustedCatalog,
  });
}

function validationTestAssetId(index: number): string {
  return `asset_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
}

export function validationTestPrivateObjectId(index: number): string {
  return `01890d57-02d8-7cc1-98a1-${(index + 10_000).toString(16).padStart(12, '0')}`;
}

function validationTestSha256(index: number): string {
  return index.toString(16).padStart(64, '0');
}

/** A valid Draft whose only style references the given asset paths. */
export function createValidValidationDraftWithAssets(
  paths: readonly string[],
  references: string,
) {
  const draft = createValidValidationDraft();
  return materializedAuthoringDraftDataSchema.parse({
    ...draft,
    styles: { 'assets/theme.css': references },
    ordering: { ...draft.ordering, styleOrder: ['assets/theme.css'] },
    assets: Object.fromEntries(paths.map((path, index) => {
      const id = validationTestAssetId(index + 1);
      const hash = validationTestSha256(index + 1);
      return [id, {
        label: `Asset ${index + 1}`,
        path,
        blobId: `sha256:${hash}`,
        source: {
          kind: 'draft_private',
          privateObjectId: validationTestPrivateObjectId(index + 1),
          blobId: `sha256:${hash}`,
        },
      }];
    })),
  });
}

/** Frozen private asset evidence matching every asset of the Draft. */
export function createValidationAssetSourcesForDraft(
  draft: ReturnType<typeof createValidValidationDraft>,
  byteLength = 4_096,
) {
  return Object.fromEntries(Object.entries(draft.assets).map(([id, asset], index) => (
    [id, privateAssetSource({
      privateObjectId: asset.source.kind === 'draft_private'
        ? asset.source.privateObjectId
        : validationTestPrivateObjectId(index + 1),
      sha256: asset.blobId.slice('sha256:'.length),
      byteLength,
    })]
  )));
}

/** Freezes a validation input the way the Workshop runner does before executing rules. */
export { deepFreeze as deepFreezeValidationInput } from '@daoyuan/schema/deep-freeze';

/**
 * An in-memory resource store for tests: content-addressed by the SHA-256 of
 * the canonical resource, as private entry-content objects are.
 */
export function createTestEntryContentStore() {
  const resources = new Map<string, EntryContentResourceV1>();
  const stored = new Map<string, Readonly<{
    source: Readonly<{ privateObjectId: string; blobId: string; byteLength: number }>;
    sha256: string;
    canonicalJson: string;
    resource: EntryContentResourceV1;
  }>>();
  let reads = 0;
  const resolver: EntryContentResolver = {
    async read({ blobId }) {
      reads += 1;
      const resource = resources.get(blobId);
      if (!resource) throw new Error(`Test entry content ${blobId} is missing`);
      return resource;
    },
  };
  return {
    resolver,
    reads: () => reads,
    /** Every stored object, for fixtures that seed object rows and private bytes. */
    objects: () => [...stored.values()],
    store(resource: EntryContentResourceV1) {
      const canonical = requireCanonicalJson(resource);
      const hash = bytesToHex(sha256(utf8ToBytes(canonical)));
      const blobId = `sha256:${hash}`;
      resources.set(blobId, resource);
      const source = {
        kind: 'draft_private' as const,
        privateObjectId: `01890d57-02d8-7cc1-98a1-${hash.slice(0, 12)}`,
        blobId,
        byteLength: utf8ToBytes(canonical).byteLength,
      };
      stored.set(blobId, { source, sha256: hash, canonicalJson: canonical, resource });
      return source;
    },
  };
}

type TestEntryContentStore = ReturnType<typeof createTestEntryContentStore>;

/**
 * Moves every inline Regex/script entry into the store, keeping its
 * metadata and operation on a reference. The resource is tagged with the
 * carrier's body vocabulary, as stored resources are; patches use the operation version.
 */
export function referenceTestEntries<Entry extends Readonly<{ type: string; operation?: string }>>(
  entries: Readonly<Record<string, Entry>>,
  contentVersion: WorkshopEntryContentVersion,
  store: TestEntryContentStore,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(entries).map(([entryId, entry]): [string, unknown] => {
    if (!isWorkshopEntryResourceKind(entry.type) || 'source' in entry) return [entryId, entry];
    if (entry.operation === 'replace' && 'patch' in entry && 'target' in entry) {
      const source = store.store(patchResourceSchema.parse({ contentVersion, type: entry.type, patch: entry.patch }));
      return [entryId, { type: entry.type, operation: entry.operation, target: entry.target, source }];
    }
    if (!('content' in entry)) return [entryId, entry];
    const resource = {
      contentVersion: workshopEntryBodyVersion(contentVersion),
      type: entry.type,
      content: entry.content,
    } as unknown as WorkshopEntryResourceContent<WorkshopEntryResourceKind>;
    const metadata = seedWorkshopEntryResourceMetadata(resource);
    const source = store.store(resource as unknown as EntryContentResourceV1);
    const operation = entry.operation === undefined ? {} : { operation: entry.operation };
    return [entryId, entry.type === 'regex'
      ? { type: entry.type, ...operation, name: metadata.name, enabled: metadata.enabled, localId: metadata.localId, source }
      : { type: entry.type, ...operation, name: metadata.name, enabled: metadata.enabled, source }];
  }));
}

/** The stored form of a materialized snapshot, with its resources in a test store. */
export function createStoredValidationSnapshot(
  materialized: ValidationSnapshotDataV3 = createValidValidationSnapshot(),
  store: TestEntryContentStore = createTestEntryContentStore(),
): Readonly<{ snapshot: StoredValidationSnapshotData; store: TestEntryContentStore }> {
  const draft = materialized.draft.data;
  const storedDraft = { ...draft, entries: referenceTestEntries(draft.entries, draft.contentVersion, store) };
  const draftEnvelope = { schemaVersion: 4, data: storedDraft };
  return {
    snapshot: storedValidationSnapshotDataSchema.parse({
      ...materialized,
      // The stored Draft is the v4 envelope, so its source hash follows it.
      sourceDraftHash: canonicalJsonSha256(draftEnvelope),
      draft: draftEnvelope,
    }),
    store,
  };
}

/** The stored form of materialized SubmissionContent, with its resources in a test store. */
export function createStoredSubmissionContent(
  materialized: SubmissionContentData | StoredSubmissionContentData,
  store: TestEntryContentStore = createTestEntryContentStore(),
): Readonly<{ content: StoredSubmissionContentData; store: TestEntryContentStore }> {
  return {
    content: storedSubmissionContentDataSchema.parse({
      ...materialized,
      entries: referenceTestEntries(materialized.entries as Readonly<Record<string, Readonly<{ type: string }>>>, materialized.contentVersion, store),
    }),
    store,
  };
}

/** A valid stored snapshot; its Regex/script resources, if any, live in a fresh test store. */
export function createValidStoredValidationSnapshot(
  options: Parameters<typeof createValidValidationSnapshot>[0] = {},
): StoredValidationSnapshotData {
  return createStoredValidationSnapshot(createValidValidationSnapshot(options)).snapshot;
}

/**
 * The valid content released as a persisted authoring snapshot, joined with
 * the release lineage that published it, as a baseline read fetches it. `row`
 * stores another envelope with that envelope's own canonical hash.
 */
export function createReleaseBaselineTestFixture() {
  const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac37901';
  const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac37902';
  const sourceContentHash = 'a'.repeat(64);
  const projected = projectValidationSnapshotToSubmissionContent(createValidValidationSnapshot());
  if (!projected.success) throw new TypeError('Expected a valid baseline fixture');
  const content = storedSubmissionContentDataSchema.parse(projected.data);
  const snapshotEnvelope = packageReleaseAuthoringSnapshotCodec.encode({
    releaseId,
    packageRecordId: validationTestIds.packageRecordId,
    packageId: content.package.id,
    version: content.package.version,
    sourceSubmissionId: submissionId,
    sourceContentHash,
    environment: 'preview',
    content: submissionContentCodec.encode(createStoredSubmissionContent(content).content),
  });
  return {
    content,
    snapshotEnvelope,
    address: { packageRecordId: validationTestIds.packageRecordId, baseReleaseId: releaseId },
    row: (envelope: unknown = snapshotEnvelope) => ({
      releaseId,
      packageRecordId: validationTestIds.packageRecordId,
      sourceSubmissionId: submissionId,
      sourceContentHash,
      snapshotEnvelope: envelope,
      snapshotHash: canonicalJsonSha256(envelope),
      releaseSubmissionId: submissionId,
      releaseContentHash: sourceContentHash,
      releasePackageId: content.package.id,
      releaseVersion: content.package.version,
      releaseEnvironment: 'preview',
    }),
  };
}

/** Frozen submission originals shared by Review and Script Review tests. */
export function createSubmissionOriginals(originals: readonly Readonly<{
  target: WorkshopEntryPatchTarget;
  kind: WorkshopEntryKind;
  ownerVersion: string;
  content: unknown;
}>[]) {
  const byTarget = new Map(originals.map((original) => [workshopEntryPatchTargetKey(original.target), original]));
  const requests: SubmissionOriginalRequest[] = [];
  const read: SubmissionOriginalReader = async (request) => {
    requests.push(request);
    const original = byTarget.get(workshopEntryPatchTargetKey(request.target));
    return original === undefined || !isPublishedOriginalContent(original.kind, original.content)
      ? { status: 'unavailable' }
      : { status: 'available', kind: original.kind, ownerVersion: original.ownerVersion, content: structuredClone(original.content) };
  };
  return Object.assign(read, { requests });
}

import 'server-only';

import {
  legacyAuthoringDraftCodecV3 as authoringDraftCodec,
  materializedAuthoringDraftDataSchema as authoringDraftDataSchema,
  type MaterializedAuthoringDraftData as AuthoringDraftData,
} from '@daoyuan/domain/mod-content/draft';
import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import {
  storedValidationSnapshotDataSchema,
  validationSnapshotDataSchemaV3,
  type StoredValidationSnapshotData,
  type ValidationAssetSourceV1,
  type ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';
import { sha256CanonicalJson } from '@daoyuan/validation/server/canonical';

export const reviewTestIds = Object.freeze({
  packageRecordId: '01890d57-02d8-7cc1-98a1-123456789ab1',
  workItemId: '01890d57-02d8-7cc1-98a1-123456789ab2',
  draftId: '01890d57-02d8-7cc1-98a1-123456789ab3',
  snapshotId: '01890d57-02d8-7cc1-98a1-123456789ab4',
  validationRunId: '01890d57-02d8-7cc1-98a1-123456789ab5',
  entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789ab6',
  assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789ab7',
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

export function createReviewTestDraft(): AuthoringDraftData {
  return authoringDraftDataSchema.parse({
    contentVersion: authoringDraftDataSchema.shape.contentVersion.value,
    version: '1.0.0',
    displayName: 'Snow',
    summary: 'A small Workshop test package.',
    tags: ['story', 'visual'],
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [reviewTestIds.entryId]: {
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
      worldbookOrder: [reviewTestIds.entryId],
      regexOrder: [],
      styleOrder: [],
      scriptOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
}

export function createReviewTestCatalog(): TrustedCatalogSnapshotDataV2 {
  return trustedCatalogSnapshotDataSchemaV2.parse({
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [],
  });
}

export function reviewPrivateAssetSource(options: Readonly<{
  privateObjectId?: string;
  sha256?: string;
  byteLength?: number;
}> = {}): ValidationAssetSourceV1 {
  const sha256 = options.sha256 ?? 'd'.repeat(64);
  return {
    kind: 'draft_private',
    environment: 'preview',
    privateObjectId: options.privateObjectId ?? reviewTestIds.privateObjectId,
    blobId: `sha256:${sha256}`,
    sha256,
    mimeType: 'image/webp',
    normalizerVersion: 'static-lossless-webp-v3',
    width: 64,
    height: 64,
    byteLength: options.byteLength ?? 4_096,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };
}

export function createReviewTestSnapshot(options: Readonly<{
  draft?: AuthoringDraftData;
  catalog?: TrustedCatalogSnapshotDataV2;
  assetSources?: Readonly<Record<string, ValidationAssetSourceV1>>;
  baseRelease?: ValidationSnapshotDataV3['baseRelease'];
}> = {}): Readonly<
  Omit<ValidationSnapshotDataV3, 'trustedCatalog'>
  & { trustedCatalog: ReturnType<typeof trustedCatalogSnapshotCodec.encode> }
> {
  const draft = authoringDraftDataSchema.parse(options.draft ?? createReviewTestDraft());
  const draftEnvelope = authoringDraftCodec.encode(draft);
  const trustedCatalog = trustedCatalogSnapshotCodec.encode(
    options.catalog ?? createReviewTestCatalog(),
  );
  const snapshot = validationSnapshotDataSchemaV3.parse({
    packageRecordId: reviewTestIds.packageRecordId,
    packageId: reviewTestIds.packageId,
    packageType: 'mod',
    workItemId: reviewTestIds.workItemId,
    draftId: reviewTestIds.draftId,
    revision: 7,
    sourceDraftHash: sha256CanonicalJson(draftEnvelope).sha256,
    baseRelease: options.baseRelease ?? null,
    draft: draftEnvelope,
    assetSources: options.assetSources ?? {},
    catalogHash: sha256CanonicalJson(trustedCatalog).sha256,
    trustedCatalog,
  });
  return Object.freeze({ ...snapshot, trustedCatalog });
}

/** The stored form of a Worldbook-only test snapshot. */
export function storedReviewSnapshot(
  snapshot: Readonly<Omit<ValidationSnapshotDataV3, 'trustedCatalog'> & { trustedCatalog: unknown }>,
): StoredValidationSnapshotData {
  return storedValidationSnapshotDataSchema.parse({
    ...snapshot,
    draft: { schemaVersion: 4, data: snapshot.draft.data },
  });
}

import 'server-only';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';

import {
  authoringDraftCodec,
  authoringDraftDataSchemaV2,
  type AuthoringDraftDataV2,
} from '@/modules/content/domain';
import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV1,
  type TrustedCatalogSnapshotDataV1,
} from '@/modules/resolution/domain';
import {
  validationSnapshotDataSchemaV2,
  type ValidationAssetSourceV1,
  type ValidationSnapshotDataV2,
} from '@/modules/validation/domain';

import { sha256CanonicalJson } from './canonical';

export const validationTestIds = Object.freeze({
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

function validWorldbook() {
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

export function createValidValidationDraft(): AuthoringDraftDataV2 {
  return authoringDraftDataSchemaV2.parse({
    version: '1.0.0',
    displayName: 'Snow',
    summary: 'A small Workshop test package.',
    tags: ['story', 'visual'],
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [validationTestIds.entryId]: {
        type: 'worldbook',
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
      styleOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
}

export function createValidTrustedCatalog(): TrustedCatalogSnapshotDataV1 {
  return trustedCatalogSnapshotDataSchemaV1.parse({
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }, {
        id: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
        required: false,
        dependencies: { 'daoyuan.core': '^5.2.0' },
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [],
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
  draft?: AuthoringDraftDataV2;
  catalog?: TrustedCatalogSnapshotDataV1;
  assetSources?: Readonly<Record<string, ValidationAssetSourceV1>>;
  baseRelease?: ValidationSnapshotDataV2['baseRelease'];
}> = {}): ValidationSnapshotDataV2 {
  const draft = authoringDraftDataSchemaV2.parse(options.draft ?? createValidValidationDraft());
  const draftEnvelope = authoringDraftCodec.encode(draft);
  const trustedCatalog = trustedCatalogSnapshotCodec.encode(
    options.catalog ?? createValidTrustedCatalog(),
  );
  return validationSnapshotDataSchemaV2.parse({
    packageRecordId: validationTestIds.packageRecordId,
    packageId: validationTestIds.packageId,
    packageType: 'mod',
    workItemId: validationTestIds.workItemId,
    draftId: validationTestIds.draftId,
    revision: 7,
    sourceDraftHash: sha256CanonicalJson(draftEnvelope).sha256,
    baseRelease: options.baseRelease ?? null,
    draft: draftEnvelope,
    assetSources: options.assetSources ?? {},
    catalogHash: sha256CanonicalJson(trustedCatalog).sha256,
    trustedCatalog,
  });
}

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import {
  authoringDraftCodec,
  authoringDraftDataSchema,
  type AuthoringDraftData,
} from '@daoyuan/domain/mod-content';
import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';

import {
  validationSnapshotDataSchemaV3,
  type ValidationAssetSourceV1,
  type ValidationSnapshotDataV3,
} from '../validation-snapshot';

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

export function createValidValidationDraft(): AuthoringDraftData {
  return authoringDraftDataSchema.parse({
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
export function createValidScriptValidationDraft(): AuthoringDraftData {
  const draft = createValidValidationDraft();
  return authoringDraftDataSchema.parse({
    ...draft,
    entries: {
      ...draft.entries,
      [validationTestIds.scriptEntryId]: {
        type: 'script',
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

export function createValidTrustedCatalog(): TrustedCatalogSnapshotDataV2 {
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
  draft?: AuthoringDraftData;
  catalog?: TrustedCatalogSnapshotDataV2;
  assetSources?: Readonly<Record<string, ValidationAssetSourceV1>>;
  baseRelease?: ValidationSnapshotDataV3['baseRelease'];
}> = {}): ValidationSnapshotDataV3 {
  const draft = authoringDraftDataSchema.parse(options.draft ?? createValidValidationDraft());
  const draftEnvelope = authoringDraftCodec.encode(draft);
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
  return authoringDraftDataSchema.parse({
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
export function deepFreezeValidationInput<Value>(value: Value): Value {
  const visited = new WeakSet<object>();
  const freeze = (current: unknown): void => {
    if (typeof current !== 'object' || current === null || visited.has(current)) return;
    visited.add(current);
    for (const child of Object.values(current as Readonly<Record<string, unknown>>)) freeze(child);
    Object.freeze(current);
  };
  freeze(value);
  return value;
}

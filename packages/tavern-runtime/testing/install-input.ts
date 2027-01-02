import * as z from 'zod';
import { workshopDymodPublicKeyRegistryEnvelopeSchemaV1 } from '@daoyuan/domain/dymod/contracts';
import { matchesBuiltinBinding, regexSourceBindingSchemaV1 } from '@daoyuan/domain/card-manifest';
import { workshopTavernObservedRegexSchemaV1, workshopTavernReplacementTargetSchemaV1, type WorkshopTavernFrameMessage, type WorkshopTavernSnapshot, type WorkshopTavernObservedRegexV1 } from '@daoyuan/domain/tavern';
import { verifyCardOriginal, type WorkshopCardOriginalsReader } from '@daoyuan/card-data/card-originals';
import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import { projectTavernOriginalToWorkshopEntryContent } from '@daoyuan/rules/tavern-projection';

const bytes = z.array(z.number().int().min(0).max(255));
const archive = z.object({
  packageId: z.string(), version: z.string(), pathname: z.string(),
  artifactBytes: bytes, releaseDocumentBytes: bytes,
});
const signed = z.object({
  publicKeyRegistry: workshopDymodPublicKeyRegistryEnvelopeSchemaV1,
  contentBaseUrl: z.url(), descriptorBytes: bytes, indexBytes: bytes,
});
const variant = signed.extend({
  bindings: z.record(z.string(), regexSourceBindingSchemaV1),
  target: workshopTavernReplacementTargetSchemaV1,
  packages: z.array(archive.extend({ kind: z.enum(['creator', 'regular']) })).length(2),
});
export const installFixtureSchema = z.object({
  kind: z.literal('daoyuan-creator-native-install'), variants: z.array(variant).min(1),
});
export const scriptInstallFixtureSchema = signed.extend({
  kind: z.literal('daoyuan-script-native-install'),
  entryIds: z.object({ panel: z.string(), tracker: z.string(), worldbook: z.string(), regex: z.string(), mixedScript: z.string() }),
  packages: z.array(archive.extend({
    key: z.string(), entries: z.array(z.object({ entryId: z.string(), content: z.unknown() })),
  })),
});
export type InstallVariant = z.infer<typeof variant>;
export type ScriptFixture = z.infer<typeof scriptInstallFixtureSchema>;
export const previewInputSchema = variant.pick({ target: true }).extend({ original: workshopTavernObservedRegexSchemaV1 }).nullable();
/** One reviewed target package: a fixture release and the user's per-entry choices. */
export type ScriptInstallTarget = readonly Readonly<{
  release: string;
  entries: readonly Readonly<{ entryId: string; enabled: boolean; restore?: boolean }>[];
}>[];

type Prepare = Extract<WorkshopTavernFrameMessage, { type: 'prepare-apply' }>;
export type PrepareInstall = (
  fixture: InstallVariant | ScriptFixture,
  captured: { snapshot: WorkshopTavernSnapshot; snapshotBytes: Uint8Array },
  request: { target: ScriptInstallTarget } | { installed: boolean; creator: NonNullable<z.infer<typeof previewInputSchema>> },
) => Promise<Pick<Prepare, 'plan' | 'registrySnapshot' | 'historicalDocuments' | 'artifacts'> & { proposed: string[] }>;

export function creatorMatches(fixture: InstallVariant, version: string, regex: { id?: unknown; scriptName?: unknown }) {
  return typeof regex.id === 'string' && typeof regex.scriptName === 'string'
    && matchesBuiltinBinding({ entryId: fixture.target.entryId, sourceBinding: fixture.bindings[version]! },
      { sourceId: regex.id, sourceName: regex.scriptName });
}

/**
 * Stands in for the Workshop-served card originals document: the built-in
 * creator's original is the unpatched Regex captured before installation, and
 * the production verifier accepts it only when it proves itself against the
 * published CardManifest entry. Restoring the patched creator needs it.
 */
export function capturedCreatorOriginals(
  target: z.infer<typeof workshopTavernReplacementTargetSchemaV1>,
  pristine: () => WorkshopTavernObservedRegexV1 | null,
): WorkshopCardOriginalsReader {
  return {
    async load(card) {
      const regex = pristine();
      const entry = card.entries.find(({ entryId }) => entryId === target.entryId);
      if (regex === null || entry === undefined) return { status: 'loaded', originals: new Map() };
      const content = projectTavernOriginalToWorkshopEntryContent({ kind: 'regex', tavernRegex: { ...regex, enabled: entry.defaultEnabled } });
      const verified = await verifyCardOriginal(entry, { status: 'available', kind: 'regex', content: content as unknown as Record<string, never> }, digestSha256Hex);
      return { status: 'loaded', originals: verified === null ? new Map() : new Map([[target.entryId, verified]]) };
    },
  };
}

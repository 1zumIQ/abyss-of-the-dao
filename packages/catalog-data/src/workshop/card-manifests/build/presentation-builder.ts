import { z } from 'zod';

import {
  cardManifestCodec,
  cardManifestPresentationCodec,
  createSafeEntryPreview,
  deriveBuiltinEntryManagementPath,
  type BuiltinEntryPresentationV1,
  type CardManifestPresentationEnvelopeV1,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import {
  CardManifestSourceMappingError,
  cardSourceJsonSchema,
  computeCardSourceRecordHash,
} from './source-builder';

const worldbookPresentationSourceSchema = z.looseObject({
  id: z.number().int().nonnegative(),
  comment: z.string(),
  content: z.string(),
});

const regexPresentationSourceSchema = z.looseObject({
  id: z.uuidv4().refine((value) => value === value.toLowerCase()),
  scriptName: z.string(),
  findRegex: z.string(),
  replaceString: z.string(),
});

function sourceMismatch(entryId: string, detail: string): never {
  throw new CardManifestSourceMappingError(
    `Cannot build presentation for ${entryId}: ${detail}`,
  );
}

/**
 * Projects immutable source facts into a small runtime-safe presentation.
 * The full card source remains build-only and is never read by Workshop.
 */
export function buildCardManifestPresentationFromSource(
  sourceInput: unknown,
  manifestInput: unknown,
): CardManifestPresentationEnvelopeV1 {
  const source = cardSourceJsonSchema.parse(sourceInput);
  const manifest = cardManifestCodec.decode(manifestInput).data;
  if (computeCardSourceRecordHash(source) !== manifest.source.contentHash) {
    throw new CardManifestSourceMappingError(
      'CardManifest presentation source does not match the manifest source hash',
    );
  }

  const worldbooksById = new Map<
    number,
    z.infer<typeof worldbookPresentationSourceSchema>
  >();
  for (const record of source.data.character_book.entries) {
    const entry = worldbookPresentationSourceSchema.parse(record);
    if (worldbooksById.has(entry.id)) {
      throw new CardManifestSourceMappingError(
        `Duplicate presentation source Worldbook ID: ${entry.id}`,
      );
    }
    worldbooksById.set(entry.id, entry);
  }
  const regexById = new Map<
    string,
    z.infer<typeof regexPresentationSourceSchema>
  >();
  for (const record of source.data.extensions.regex_scripts) {
    const entry = regexPresentationSourceSchema.parse(record);
    if (regexById.has(entry.id)) {
      throw new CardManifestSourceMappingError(
        `Duplicate presentation source Regex ID: ${entry.id}`,
      );
    }
    regexById.set(entry.id, entry);
  }

  const entries: BuiltinEntryPresentationV1[] = [];
  for (const entry of manifest.entries) {
    if (entry.provenance === 'build-generated') continue;
    const binding = entry.sourceBinding;
    if (binding.sourceType === 'worldbook') {
      const sourceEntry = worldbooksById.get(binding.sourceId);
      if (!sourceEntry) sourceMismatch(entry.entryId, 'source Worldbook is missing');
      if (sourceEntry.comment !== binding.sourceName) {
        sourceMismatch(entry.entryId, 'source Worldbook name changed');
      }
      if (computeCardSourceRecordHash(sourceEntry) !== binding.contentHash) {
        sourceMismatch(entry.entryId, 'source Worldbook content hash changed');
      }
      entries.push({
        entryId: entry.entryId,
        sourceBinding: binding,
        managementPath: deriveBuiltinEntryManagementPath(binding),
        safePreview: createSafeEntryPreview(sourceEntry.content),
      });
      continue;
    }

    const sourceEntry = regexById.get(binding.sourceId);
    if (!sourceEntry) sourceMismatch(entry.entryId, 'source Regex is missing');
    if (sourceEntry.scriptName !== binding.sourceName) {
      sourceMismatch(entry.entryId, 'source Regex name changed');
    }
    if (computeCardSourceRecordHash(sourceEntry) !== binding.contentHash) {
      sourceMismatch(entry.entryId, 'source Regex content hash changed');
    }
    entries.push({
      entryId: entry.entryId,
      sourceBinding: binding,
      managementPath: deriveBuiltinEntryManagementPath(binding),
      safePreview: createSafeEntryPreview(
        `${sourceEntry.findRegex} → ${sourceEntry.replaceString}`,
      ),
    });
  }

  return cardManifestPresentationCodec.encode({
    coreVersion: manifest.coreVersion,
    sourceContentHash: manifest.source.contentHash,
    entries,
  });
}

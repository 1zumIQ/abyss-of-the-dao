import 'server-only';

import type { ConcreteVersionKey } from '@daoyuan/catalog/versioning';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';
import {
  TERM_SUMMARY_GENERATED_BY_LLM,
  TERM_SUMMARY_GENERATED_BY_MANUAL,
  termSummaryFileCodec,
  type TermSummaryFile,
} from '@daoyuan/catalog-data/term-summary-contract';
import { termSummaryLoaders } from '../../generated/catalog/manifest';

const decodedFiles = new Map<ConcreteVersionKey, Promise<TermSummaryFile>>();

async function loadTermSummaryFile(version: ConcreteVersionKey): Promise<TermSummaryFile> {
  const cached = decodedFiles.get(version);
  if (cached) return cached;

  const pending = termSummaryLoaders[version]().then((value) => {
    const decoded = termSummaryFileCodec.safeDecode(value);
    if (!decoded.success) {
      throw new Error(`Invalid term summary file for ${version}`, {
        cause: decoded.error,
      });
    }

    const file = decoded.data.data;
    if (file.version !== version) {
      throw new Error(`Invalid term summary version for ${version}`);
    }
    return file;
  }).catch((error: unknown) => {
    decodedFiles.delete(version);
    throw error;
  });

  decodedFiles.set(version, pending);
  return pending;
}

export async function loadCharacterTermSummary(
  version: ConcreteVersionKey,
  character: CharacterRecord,
): Promise<string> {
  const name = character.name.trim();
  if (!name) throw new TypeError('Character name is required');

  const summary = await findValidatedTermSummary(
    version,
    `character:${name}`,
    'character',
    name,
  );
  if (!summary) {
    throw new Error(`Missing validated character summary for ${version} ${name}`);
  }
  return summary;
}

export async function findLoreTermSummary(
  version: ConcreteVersionKey,
  entry: LoreRecord,
): Promise<string | null> {
  const normalizedTitle = entry.title.trim();
  if (!normalizedTitle) throw new TypeError('Lore title is required');
  if (!Number.isSafeInteger(entry.id) || entry.id < 0) throw new TypeError('Lore id is invalid');

  return findValidatedTermSummary(
    version,
    `lore:${entry.category}:${entry.id}`,
    'lore',
    normalizedTitle,
  );
}

async function findValidatedTermSummary(
  version: ConcreteVersionKey,
  recordId: string,
  kind: 'character' | 'lore',
  title: string,
): Promise<string | null> {
  const file = await loadTermSummaryFile(version);
  const record = file.records[recordId];
  if (!record) return null;
  if (
    record.kind !== kind
    || record.title !== title
    || (
      record.generatedBy !== TERM_SUMMARY_GENERATED_BY_LLM
      && record.generatedBy !== TERM_SUMMARY_GENERATED_BY_MANUAL
    )
    || record.qualityIssues.length > 0
    || !record.summary
  ) {
    throw new Error(`Invalid ${kind} summary for ${version} ${title}`);
  }
  return record.summary;
}

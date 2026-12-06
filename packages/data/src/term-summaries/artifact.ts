import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ConcreteVersionKey as VersionKey } from '@daoyuan/content/versioning';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import type { TermRecord } from '@daoyuan/content/terms/index';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';

import {
  datasetCharacterCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
} from '@daoyuan/data/artifacts';
import {
  MAX_TERM_SUMMARY_CHARS,
  TERM_SUMMARY_PROMPT_VERSION,
} from './prompt';
import {
  TERM_SUMMARY_GENERATED_BY_BASELINE,
  TERM_SUMMARY_GENERATED_BY_LLM,
  TERM_SUMMARY_GENERATED_BY_MANUAL,
  termSummaryFileCodec,
  type TermSummaryEnvelope,
  type TermSummaryFile,
  type TermSummaryQualityIssue,
  type TermSummaryRecord,
} from './contracts';

export * from './contracts';
export { MAX_TERM_SUMMARY_CHARS, TERM_SUMMARY_PROMPT_VERSION };

export type SourceRecord =
  | { kind: 'character'; value: CharacterRecord }
  | { kind: 'lore'; value: LoreRecord };

/** Read the generated catalog records and their source timestamp from the same decoded indexes. */
export function readTermCatalog(version: VersionKey, datasetRoot: string) {
  const characterIndex = readVersionedArtifact(datasetPath(datasetRoot, version, 'index.json'), version, datasetIndexCodec);
  const loreIndex = readVersionedArtifact(datasetPath(datasetRoot, version, 'lore', 'index.json'), version, datasetLoreIndexCodec);
  return {
    generatedAt: new Date(Math.max(Date.parse(characterIndex.generatedAt), Date.parse(loreIndex.generatedAt))).toISOString(),
    characters: characterIndex.characters.map(({ id }) => readVersionedArtifact(
      datasetPath(datasetRoot, version, 'characters', `${id}.json`), version, datasetCharacterCodec,
    ).character),
    loreEntries: loreIndex.entries.map(({ id }) => readVersionedArtifact(
      datasetPath(datasetRoot, version, 'lore', `${id}.json`), version, datasetLoreFileCodec,
    ).entry),
  };
}

function datasetPath(datasetRoot: string, version: VersionKey, ...segments: string[]): string {
  return path.join(datasetRoot, 'generated', 'catalog', version, ...segments);
}

function readVersionedArtifact<Data extends { sourceVersion: VersionKey }>(
  pathname: string,
  expectedVersion: VersionKey,
  codec: VersionedEnvelopeDecoder<Data>,
): Data {
  let decoded: { data: Data };
  try {
    decoded = codec.decode(JSON.parse(fs.readFileSync(pathname, 'utf8')));
  } catch (error) {
    throw new Error(`Failed to decode catalog artifact: ${pathname}`, { cause: error });
  }
  if (decoded.data.sourceVersion !== expectedVersion) {
    throw new Error(
      `Catalog artifact version mismatch: expected ${expectedVersion}, received ${decoded.data.sourceVersion} (${pathname})`,
    );
  }
  return decoded.data;
}

export function termSummaryOutputPath(outputRoot: string, version: VersionKey): string {
  return path.join(outputRoot, 'data', 'catalog', 'versions', version, 'term-summaries.json');
}

export function termSummarySourceHash(source: SourceRecord): string {
  const hashInput = source.kind === 'character'
    ? characterHashInput(source.value)
    : loreHashInput(source.value);
  return `sha256:${crypto.createHash('sha256').update(stableJsonStringify(hashInput)).digest('hex')}`;
}

export function validateTermSummaryFile({
  version,
  file,
  records,
  characters,
  loreEntries,
}: {
  version: VersionKey;
  file: TermSummaryFile;
  records: readonly TermRecord[];
  characters: readonly CharacterRecord[];
  loreEntries: readonly LoreRecord[];
}): Record<string, string> {
  if (file.version !== version) {
    throw new Error(`invalid term summary version: expected ${version}, received ${file.version}`);
  }
  if (file.promptVersion !== TERM_SUMMARY_PROMPT_VERSION) {
    throw new Error(`stale term summary file prompt: ${version}`);
  }
  if (file.maxSummaryChars !== MAX_TERM_SUMMARY_CHARS) {
    throw new Error(`invalid term summary max chars: ${version}`);
  }

  const expectedIds = new Set(records.map((record) => record.id));
  for (const id of Object.keys(file.records)) {
    if (!expectedIds.has(id)) {
      throw new Error(`unknown term summary record: ${version} ${id}`);
    }
  }

  const sourcesById = sourceRecordsById(characters, loreEntries);
  const summaries: Record<string, string> = {};
  for (const record of records) {
    const summaryRecord = file.records[record.id];
    if (!summaryRecord) {
      throw new Error(`missing term summary: ${version} ${record.id} ${record.title}`);
    }
    if (summaryRecord.kind !== record.kind || summaryRecord.title !== record.title) {
      throw new Error(`mismatched term summary record: ${version} ${record.id} ${record.title}`);
    }

    const source = sourcesById.get(record.id);
    if (!source) {
      throw new Error(`missing term summary source: ${version} ${record.id} ${record.title}`);
    }
    if (summaryRecord.sourceHash !== termSummarySourceHash(source)) {
      throw new Error(`stale term summary: ${version} ${record.id} ${record.title}`);
    }
    if (summaryRecord.promptVersion !== TERM_SUMMARY_PROMPT_VERSION) {
      throw new Error(`stale term summary prompt: ${version} ${record.id} ${record.title}`);
    }
    if (summaryRecord.generatedBy === TERM_SUMMARY_GENERATED_BY_BASELINE) {
      throw new Error(`baseline term summary rejected: ${version} ${record.id} ${record.title}`);
    }
    if (
      summaryRecord.generatedBy !== TERM_SUMMARY_GENERATED_BY_LLM
      && summaryRecord.generatedBy !== TERM_SUMMARY_GENERATED_BY_MANUAL
    ) {
      throw new Error(`invalid term summary generator: ${version} ${record.id} ${record.title}`);
    }
    if (summaryRecord.qualityIssues.length > 0) {
      throw new Error(
        `invalid term summary quality issues: ${version} ${record.id} ${record.title} ${summaryRecord.qualityIssues.join(', ')}`,
      );
    }
    const diagnosticIssues = diagnoseTermSummary(summaryRecord.summary, record.title);
    if (diagnosticIssues.length > 0) {
      throw new Error(
        `invalid term summary: ${version} ${record.id} ${record.title} ${diagnosticIssues.join(', ')}`,
      );
    }
    summaries[record.id] = summaryRecord.summary.trim();
  }

  return summaries;
}

export function diagnoseTermSummary(summary: string, title: string, maxChars = MAX_TERM_SUMMARY_CHARS): TermSummaryQualityIssue[] {
  const value = summary.trim();
  const issues: TermSummaryQualityIssue[] = [];
  if (!value) issues.push('empty_summary');
  if (Array.from(value).length > maxChars) issues.push('over_max_chars');
  if (/[\r\n]/.test(value)) issues.push('contains_newline');
  if (containsMarkdownOrHtml(value)) issues.push('contains_markdown_or_html');
  if (/{{[\s\S]*?}}|<%[\s\S]*?%>/.test(value)) issues.push('contains_template_syntax');
  if (/系统强制指令|强制准则|system note|rule_type_describe|核心规则[:：]/i.test(value)) {
    issues.push('contains_system_prompt_text');
  }
  if (possiblySensitiveOrSpoiler(value)) issues.push('possibly_sensitive_or_spoiler');
  if (looksLikeTitleExpansion(value, title)) issues.push('looks_like_title_expansion');
  if (/入门说明|简要说明|相关内容|基本介绍|概述|用于描述|关于.+说明/.test(value)) {
    issues.push('vague_wiki_summary');
  }
  if (repeatsTitleWithoutValue(value, title)) issues.push('repeats_title_without_value');
  return uniqueIssues(issues);
}

export function decodeTermSummaryFile(value: unknown): TermSummaryEnvelope {
  try {
    return termSummaryFileCodec.decode(value);
  } catch (error) {
    throw new Error(
      `Failed to decode term summary file (schemaVersion: ${schemaVersionLabel(value)}).`,
      { cause: error },
    );
  }
}

export function decodeTermSummaryFileJson(source: string): TermSummaryEnvelope {
  let persisted: unknown;
  try {
    persisted = JSON.parse(source);
  } catch (error) {
    throw new Error(
      'Failed to decode term summary file (schemaVersion: unreadable).',
      { cause: error },
    );
  }
  return decodeTermSummaryFile(persisted);
}

export function encodeTermSummaryFile(file: TermSummaryFile): TermSummaryEnvelope {
  return termSummaryFileCodec.encode({
    ...file,
    records: sortRecordMap(file.records),
  });
}

function serializeTermSummaryFile(file: TermSummaryFile): string {
  return `${JSON.stringify(encodeTermSummaryFile(file), null, 2)}\n`;
}

export function readTermSummaryFile(pathname: string): TermSummaryFile {
  return decodeTermSummaryFileJson(fs.readFileSync(pathname, 'utf8')).data;
}

export function writeTermSummaryFile(outputPath: string, file: TermSummaryFile): void {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, serializeTermSummaryFile(file), 'utf8');
}

function sourceRecordsById(
  characters: readonly CharacterRecord[],
  loreEntries: readonly LoreRecord[],
): Map<string, SourceRecord> {
  const sources = new Map<string, SourceRecord>();
  for (const character of characters) {
    if (character.enabled) {
      sources.set(`character:${character.name}`, { kind: 'character', value: character });
    }
  }
  for (const entry of loreEntries) {
    if (entry.enabled) {
      sources.set(`lore:${entry.category}:${entry.id}`, { kind: 'lore', value: entry });
    }
  }
  return sources;
}

function characterHashInput(character: CharacterRecord): Record<string, unknown> {
  return pickFields(character, [
    'name',
    'aliases',
    'enabled',
    'description',
    'identity',
    'position',
    'appearance',
    'personality',
    'ability',
    'deeds',
    'affiliation',
    'gender',
    'world',
    'realm',
    'realmTier',
    'rawText',
  ]);
}

function loreHashInput(entry: LoreRecord): Record<string, unknown> {
  return pickFields(entry, [
    'id',
    'category',
    'title',
    'keys',
    'enabled',
    'sourceComment',
    'rawText',
  ]);
}

export function pickFields(value: object, fields: readonly string[]): Record<string, unknown> {
  const source = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    result[field] = source[field];
  }
  return result;
}

function stableJsonStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJsonStringify(item)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>).sort().map((key) => (
      `${JSON.stringify(key)}:${stableJsonStringify((value as Record<string, unknown>)[key])}`
    )).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sortRecordMap(records: Record<string, TermSummaryRecord>): Record<string, TermSummaryRecord> {
  const sorted: Record<string, TermSummaryRecord> = {};
  for (const key of Object.keys(records).sort(compareRecordIds)) {
    sorted[key] = records[key];
  }
  return sorted;
}

function schemaVersionLabel(value: unknown): string {
  if (!value || typeof value !== 'object' || !('schemaVersion' in value)) {
    return 'missing';
  }
  const schemaVersion = value.schemaVersion;
  return typeof schemaVersion === 'number' || typeof schemaVersion === 'string'
    ? String(schemaVersion)
    : 'invalid';
}

const recordIdCollator = new Intl.Collator('zh-Hans-CN');

function compareRecordIds(left: string, right: string): number {
  const leftKind = left.startsWith('character:') ? 0 : 1;
  const rightKind = right.startsWith('character:') ? 0 : 1;
  if (leftKind !== rightKind) return leftKind - rightKind;
  return recordIdCollator.compare(left, right);
}

function containsMarkdownOrHtml(value: string): boolean {
  return /<\/?[a-zA-Z][^>]*>/.test(value)
    || /[`*_#]/.test(value)
    || /\[[^\]]+]\([^)]+\)/.test(value);
}

function possiblySensitiveOrSpoiler(value: string): boolean {
  return /情趣|内衣|性交|性奴|双修|炉鼎|露骨|私下|隐藏身份|真实身份|实为|背后|真相|守节|活寡妇/.test(value);
}

function looksLikeTitleExpansion(value: string, title: string): boolean {
  const escapedTitle = escapeRegExp(title.trim());
  if (!escapedTitle) return false;
  return new RegExp(`^(关于)?${escapedTitle}(体系)?(的)?(说明|介绍|内容|相关内容|设定|概述)[。.!！]?$`).test(value)
    || /相关(的)?(内容|说明|介绍)/.test(value)
    || /体系介绍[。.!！]?$/.test(value);
}

function repeatsTitleWithoutValue(value: string, title: string): boolean {
  const normalizedValue = value.replace(/[：:，,。.!！\s]/g, '');
  const normalizedTitle = title.replace(/[：:，,。.!！\s]/g, '');
  return normalizedValue === normalizedTitle || normalizedValue === `${normalizedTitle}体系`;
}

function uniqueIssues(issues: TermSummaryQualityIssue[]): TermSummaryQualityIssue[] {
  return Array.from(new Set(issues));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

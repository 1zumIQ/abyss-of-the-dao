import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';
import {
  REGISTERED_VERSION_KEYS,
  type ConcreteVersionKey as VersionKey,
} from '@daoyuan/content/versioning';
import type { CharacterRecord } from '@daoyuan/content/character/domain';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { buildTermIndex, type TermRecord } from '@daoyuan/content/terms/index';
import {
  MAX_TERM_SUMMARY_CHARS,
  TERM_SUMMARY_PROMPT_VERSION,
  TERM_SUMMARY_SYSTEM_PROMPT,
} from './prompt';
import { catalogDataPackageRoot, monorepoRoot } from '@daoyuan/data/paths';
import {
  datasetCharacterCodec,
  datasetIndexCodec,
  datasetLoreFileCodec,
  datasetLoreIndexCodec,
} from '@daoyuan/data/artifacts';
import {
  TERM_SUMMARY_GENERATED_BY_BASELINE,
  TERM_SUMMARY_GENERATED_BY_LLM,
  TERM_SUMMARY_GENERATED_BY_MANUAL,
  type TermSummaryFile,
  type TermSummaryQualityIssue,
  type TermSummaryRecord,
} from './contracts';
import {
  diagnoseTermSummary,
  pickFields,
  readTermSummaryFile,
  sortRecordMap,
  termSummaryOutputPath,
  termSummarySourceHash,
  writeTermSummaryFile,
  type SourceRecord,
} from '@daoyuan/data/term-summaries';

const projectRoot = catalogDataPackageRoot;

const trimmedNonEmptyStringSchema = z.string()
  .transform((value) => value.trim())
  .pipe(z.string().min(1));

const openAiCompatibleResponseSchema = z.object({
  model: trimmedNonEmptyStringSchema.optional(),
  choices: z.array(z.object({
    message: z.object({ content: z.string().min(1) }),
  })).min(1),
});
const openAiCompatibleSummaryContentSchema = z.object({
  summary: z.string(),
});

export type TermSummaryLlmRequest = {
  version: VersionKey;
  record: TermRecord;
  existingSummary: string;
  publicContext: Record<string, unknown>;
  fullDetailSource: string;
  attempt: number;
  previousSummary?: string;
  validationIssues?: TermSummaryQualityIssue[];
};

export type TermSummaryLlmResult = {
  summary: string;
  model?: string;
};

export type TermSummaryLlmClient = (request: TermSummaryLlmRequest) => Promise<TermSummaryLlmResult>;

export type TermSummaryProgressAction =
  | 'baseline'
  | 'generated'
  | 'reused'
  | 'skipped'
  | 'locked'
  | 'dry-run'
  | 'unchanged'
  | 'manual'
  | 'pending';

export type TermSummaryProgressEvent =
  | {
    type: 'version-start';
    version: VersionKey;
    outputPath: string;
    total: number;
  }
  | {
    type: 'record';
    version: VersionKey;
    outputPath: string;
    recordId: string;
    kind: TermRecord['kind'];
    title: string;
    index: number;
    total: number;
    action: TermSummaryProgressAction;
    summary: string;
    changedCount: number;
    skippedCount: number;
    written: boolean;
  }
  | {
    type: 'version-complete';
    version: VersionKey;
    outputPath: string;
    recordCount: number;
    changedCount: number;
    skippedCount: number;
    written: boolean;
  };

export type GenerateTermSummariesOptions = {
  versions?: VersionKey[];
  recordIds?: string[];
  noLlm?: boolean;
  dryRun?: boolean;
  force?: boolean;
  forceLocked?: boolean;
  onlyMissing?: boolean;
  concurrency?: number;
  progressiveWrite?: boolean;
  ignoreExistingSummaries?: boolean;
  datasetRoot?: string;
  outputRoot?: string;
  canonicalOrigin?: string;
  assetOrigin?: string;
  appOrigin?: string;
  now?: () => Date;
  llmClient?: TermSummaryLlmClient;
  onProgress?: (event: TermSummaryProgressEvent) => void;
  /**
   * `defer` never calls a provider: records that need new text keep their
   * existing record (or stay absent) and are reported as `pending`.
   */
  generation?: 'llm' | 'defer';
  /** Reviewed summaries by record ID, written as `manual` records for the current source. */
  reviewed?: Readonly<Record<string, string>>;
};

export type GenerateTermSummariesResult = {
  versions: Array<{
    version: VersionKey;
    outputPath: string;
    recordCount: number;
    changedCount: number;
    skippedCount: number;
    written: boolean;
  }>;
};

type TermSummaryBuildContext = {
  version: VersionKey;
  generatedAt: string;
  records: TermRecord[];
  sourcesById: Map<string, SourceRecord>;
};

type ExistingSummaryFile = Partial<Omit<TermSummaryFile, 'records'>> & {
  records?: Record<string, TermSummaryRecord>;
};

type ProcessedTermSummaryRecord = {
  record: TermSummaryRecord | undefined;
  action: TermSummaryProgressAction;
  changed: boolean;
  skipped: boolean;
};

type OpenAiCompatibleEnv = {
  DAOYUAN_OPENAI_API_KEY?: string;
  DAOYUAN_OPENAI_BASE_URL?: string;
  DAOYUAN_OPENAI_MODEL?: string;
  DAOYUAN_OPENAI_REASONING_EFFORT?: string;
  DAOYUAN_OPENAI_DISABLE_RESPONSE_FORMAT?: string;
};

export async function generateTermSummaries(options: GenerateTermSummariesOptions = {}): Promise<GenerateTermSummariesResult> {
  const datasetRoot = options.datasetRoot ?? projectRoot;
  const outputRoot = options.outputRoot ?? projectRoot;
  const noLlm = options.noLlm ?? false;
  const dryRun = options.dryRun ?? false;
  const deferGeneration = options.generation === 'defer';
  const reviewed = new Map(Object.entries(options.reviewed ?? {}));
  const progressiveWrite = options.progressiveWrite ?? false;
  const ignoreExistingSummaries = options.ignoreExistingSummaries ?? false;
  const now = options.now ?? (() => new Date());
  const versions = options.versions ?? [...REGISTERED_VERSION_KEYS];
  const origins = resolveTermIndexOrigins(options, process.env);
  const requestedRecordIds = Array.from(new Set((options.recordIds ?? []).map((recordId) => recordId.trim()).filter(Boolean)));
  const contexts = versions.map((version) => buildTermSummaryContext(
    version,
    datasetRoot,
    origins,
  ));
  const existingFiles = new Map<VersionKey, ExistingSummaryFile>();
  if (!ignoreExistingSummaries) {
    for (const version of REGISTERED_VERSION_KEYS) {
      existingFiles.set(version, readExistingSummaryFile(termSummaryOutputPath(outputRoot, version)));
    }
  }
  const preservationFiles = new Map<VersionKey, ExistingSummaryFile>();
  if (requestedRecordIds.length > 0) {
    for (const version of versions) {
      preservationFiles.set(version, readExistingSummaryFile(termSummaryOutputPath(outputRoot, version)));
    }
  }

  const remainingRequestedRecordIds = new Set(requestedRecordIds);
  const recordsByVersion = new Map<VersionKey, TermRecord[]>();
  for (const context of contexts) {
    const selectedRecords = requestedRecordIds.length === 0
      ? context.records
      : context.records.filter((record) => requestedRecordIds.includes(record.id));
    for (const record of selectedRecords) {
      remainingRequestedRecordIds.delete(record.id);
    }
    recordsByVersion.set(context.version, selectedRecords);
  }
  if (remainingRequestedRecordIds.size > 0) {
    throw new Error(`Unknown record ids for selected versions: ${Array.from(remainingRequestedRecordIds).join(', ')}`);
  }

  const reuseCandidates = ignoreExistingSummaries ? new Map<string, { version: VersionKey; record: TermSummaryRecord }>() : collectReuseCandidates(existingFiles);
  const result: GenerateTermSummariesResult = { versions: [] };

  for (const context of contexts) {
    const selectedRecords = recordsByVersion.get(context.version) ?? [];
    if (selectedRecords.length === 0) {
      continue;
    }
    const existingFile = existingFiles.get(context.version) ?? {};
    const preservationFile = preservationFiles.get(context.version) ?? existingFile;
    const generatedAt = noLlm || deferGeneration ? context.generatedAt : now().toISOString();
    const outputPath = termSummaryOutputPath(outputRoot, context.version);
    const allRecordIds = new Set(context.records.map((record) => record.id));
    if (requestedRecordIds.length > 0 && !preservationFile.records) {
      throw new Error(`Scoped record reruns require an existing summary file: ${outputPath}`);
    }
    const file: TermSummaryFile = {
      version: context.version,
      promptVersion: TERM_SUMMARY_PROMPT_VERSION,
      maxSummaryChars: MAX_TERM_SUMMARY_CHARS,
      generatedAt,
      records: requestedRecordIds.length > 0
        ? seedExistingRecords(preservationFile.records, allRecordIds)
        : ignoreExistingSummaries
          ? {}
          : seedExistingRecords(existingFile.records, allRecordIds),
    };
    let changedCount = 0;
    let skippedCount = 0;
    let completedCount = 0;

    options.onProgress?.({
      type: 'version-start',
      version: context.version,
      outputPath,
      total: selectedRecords.length,
    });

    const processRecord = async (record: TermRecord): Promise<ProcessedTermSummaryRecord> => {
      const source = requireSource(context, record.id);
      const sourceHash = termSummarySourceHash(source);
      const existing = ignoreExistingSummaries ? undefined : existingFile.records?.[record.id];

      const reviewedSummary = reviewed.get(record.id);
      if (reviewedSummary !== undefined) {
        const summary = reviewedSummary.trim();
        const manual: TermSummaryRecord = {
          kind: record.kind,
          title: record.title,
          summary,
          sourceHash,
          promptVersion: TERM_SUMMARY_PROMPT_VERSION,
          model: null,
          generatedBy: TERM_SUMMARY_GENERATED_BY_MANUAL,
          ...(existing?.locked ? { locked: true } : {}),
          updatedAt: generatedAt,
          qualityIssues: diagnoseTermSummary(summary, record.title),
        };
        const unchanged = existing !== undefined && existing.summary === manual.summary && existing.sourceHash === sourceHash
          && existing.generatedBy === TERM_SUMMARY_GENERATED_BY_MANUAL;
        return { record: unchanged ? existing : manual, action: unchanged ? 'unchanged' : 'manual', changed: !unchanged, skipped: false };
      }

      if (noLlm) {
        const baseline = buildBaselineRecord(record, sourceHash, generatedAt);
        return {
          record: baseline,
          action: sameSummaryRecord(existing, baseline) ? 'unchanged' : 'baseline',
          changed: !sameSummaryRecord(existing, baseline),
          skipped: false,
        };
      }

      const existingSummary = ignoreExistingSummaries ? '' : existing?.summary?.trim() || record.summary.trim();
      const currentIssues = diagnoseTermSummary(existingSummary, record.title);
      const stale = !existing || existing.sourceHash !== sourceHash || existing.promptVersion !== TERM_SUMMARY_PROMPT_VERSION;
      const invalid = currentIssues.length > 0 || (existing?.qualityIssues?.length ?? 0) > 0;
      const missing = !existing;
      const shouldSkip = !options.force
        && !options.forceLocked
        && !missing
        && !stale
        && !invalid
        && existing.generatedBy !== TERM_SUMMARY_GENERATED_BY_BASELINE;

      if (existing?.locked && !options.forceLocked) {
        if ((stale || invalid) && deferGeneration) {
          return { record: existing, action: 'pending', changed: false, skipped: true };
        }
        if (stale || invalid) {
          throw new Error(`Locked summary is stale or invalid: ${context.version} ${record.id}`);
        }
        return {
          record: existing,
          action: 'locked',
          changed: false,
          skipped: true,
        };
      }

      if (shouldSkip || (options.onlyMissing && !missing)) {
        return {
          record: existing as TermSummaryRecord,
          action: 'skipped',
          changed: false,
          skipped: true,
        };
      }

      const reused = reuseCandidates.get(reuseKey({
        sourceHash,
        promptVersion: TERM_SUMMARY_PROMPT_VERSION,
        kind: record.kind,
        title: record.title,
      }));
      if (reused && reused.version !== context.version && !options.force) {
        return {
          record: {
            ...reused.record,
            kind: record.kind,
            title: record.title,
            sourceHash,
            promptVersion: TERM_SUMMARY_PROMPT_VERSION,
            copiedFrom: reused.version,
            qualityIssues: diagnoseTermSummary(reused.record.summary, record.title),
          },
          action: 'reused',
          changed: true,
          skipped: false,
        };
      }

      if (deferGeneration) {
        return { record: existing, action: 'pending', changed: false, skipped: true };
      }

      if (dryRun) {
        return {
          record: existing ?? buildBaselineRecord(record, sourceHash, generatedAt),
          action: 'dry-run',
          changed: false,
          skipped: true,
        };
      }

      const llmClient = options.llmClient ?? openAiCompatibleLlmClient();
      const generated = await generateRecordWithRetries({
        version: context.version,
        record,
        source,
        sourceHash,
        existingSummary,
        generatedAt,
        llmClient,
      });
      return {
        record: generated,
        action: 'generated',
        changed: true,
        skipped: false,
      };
    };

    const processedRecords = await mapWithConcurrency(
      selectedRecords,
      Math.max(1, options.concurrency ?? 4),
      async (record) => {
        const processed = await processRecord(record);
        if (processed.changed) changedCount += 1;
        if (processed.skipped) skippedCount += 1;
        assignRecord(file, record.id, processed.record);
        const written = !dryRun && progressiveWrite;
        if (written) {
          writeTermSummaryFile(outputPath, file);
        }
        completedCount += 1;
        options.onProgress?.({
          type: 'record',
          version: context.version,
          outputPath,
          recordId: record.id,
          kind: record.kind,
          title: record.title,
          index: completedCount,
          total: selectedRecords.length,
          action: processed.action,
          summary: processed.record?.summary ?? '',
          changedCount,
          skippedCount,
          written,
        });
        return processed.record;
      },
    );

    selectedRecords.forEach((record, index) => {
      assignRecord(file, record.id, processedRecords[index]);
    });
    if (changedCount === 0 && existingFile.generatedAt !== undefined && deferGeneration) {
      // A rerun that changes no record keeps the committed file bytes.
      file.generatedAt = existingFile.generatedAt;
    }

    if (!dryRun) {
      writeTermSummaryFile(outputPath, file);
    }
    const versionResult = {
      version: context.version,
      outputPath,
      recordCount: selectedRecords.length,
      changedCount,
      skippedCount,
      written: !dryRun,
    };
    result.versions.push(versionResult);
    options.onProgress?.({
      type: 'version-complete',
      ...versionResult,
    });
  }

  return result;
}

export function formatTermSummaryProgressLine(event: Extract<TermSummaryProgressEvent, { type: 'record' }>): string {
  const writeStatus = event.written ? 'written' : 'pending-write';
  return [
    `${event.version} ${event.index}/${event.total}`,
    event.action,
    event.kind,
    event.title,
    '->',
    event.summary,
    `[${writeStatus}, changed=${event.changedCount}, skipped=${event.skippedCount}]`,
  ].join(' ');
}

function loadDaoyuanEnvFile(root = projectRoot, filename = '.env'): void {
  const envPath = path.join(root, filename);
  if (!fs.existsSync(envPath)) return;
  const contents = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!match) continue;
    const key = match[1];
    if (process.env[key] !== undefined) continue;
    process.env[key] = parseEnvValue(match[2]);
  }
}

export function loadDaoyuanToolingEnv(root = monorepoRoot): void {
  loadDaoyuanEnvFile(root, '.env.local');
  loadDaoyuanEnvFile(root, '.env');
}

export function openAiCompatibleLlmClient(
  env: OpenAiCompatibleEnv = process.env as OpenAiCompatibleEnv,
  fetchImpl: typeof fetch = fetch,
): TermSummaryLlmClient {
  return async (request) => {
    const apiKey = requireEnv(env.DAOYUAN_OPENAI_API_KEY, 'DAOYUAN_OPENAI_API_KEY');
    const baseUrl = requireEnv(env.DAOYUAN_OPENAI_BASE_URL, 'DAOYUAN_OPENAI_BASE_URL').replace(/\/+$/, '');
    const model = requireEnv(env.DAOYUAN_OPENAI_MODEL, 'DAOYUAN_OPENAI_MODEL');
    const reasoningEffort = env.DAOYUAN_OPENAI_REASONING_EFFORT?.trim() || 'xhigh';
    const body: Record<string, unknown> = {
      model,
      temperature: 0.2,
      reasoning_effort: reasoningEffort,
      messages: [
        { role: 'system', content: TERM_SUMMARY_SYSTEM_PROMPT },
        { role: 'user', content: JSON.stringify(llmUserPayload(request)) },
      ],
    };
    if (env.DAOYUAN_OPENAI_DISABLE_RESPONSE_FORMAT !== '1') {
      body.response_format = { type: 'json_object' };
    }

    const response = await fetchImpl(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(`OpenAI-compatible summary request failed with ${response.status}: ${errorText.slice(0, 500)}`);
    }
    return decodeOpenAiCompatibleSummaryResponse(await response.json(), model);
  };
}

export function decodeOpenAiCompatibleSummaryResponse(
  value: unknown,
  fallbackModel: string,
): TermSummaryLlmResult {
  const response = openAiCompatibleResponseSchema.safeParse(value);
  if (!response.success) {
    throw new Error('OpenAI-compatible summary response did not match the expected schema', {
      cause: response.error,
    });
  }

  let content: unknown;
  try {
    content = JSON.parse(response.data.choices[0].message.content);
  } catch (error) {
    throw new Error('OpenAI-compatible summary response content was not valid JSON', { cause: error });
  }
  const summary = openAiCompatibleSummaryContentSchema.safeParse(content);
  if (!summary.success) {
    throw new Error('OpenAI-compatible summary response did not include a string summary', {
      cause: summary.error,
    });
  }

  return {
    summary: summary.data.summary,
    model: response.data.model ?? fallbackModel,
  };
}

type TermIndexOrigins = Readonly<{
  canonicalOrigin: string;
  assetOrigin: string;
  appOrigin: string;
}>;

function buildTermSummaryContext(
  version: VersionKey,
  datasetRoot: string,
  origins: TermIndexOrigins,
): TermSummaryBuildContext {
  const characters = readCharacters(version, datasetRoot);
  const loreEntries = readLoreEntries(version, datasetRoot);
  const generatedAt = readGeneratedAt(version, datasetRoot);
  const records = buildTermIndex({
    version,
    generatedAt,
    ...origins,
    characters,
    loreEntries,
  }).records;
  const sourcesById = new Map<string, SourceRecord>();
  for (const character of characters.filter((item) => item.enabled)) {
    sourcesById.set(`character:${character.name}`, { kind: 'character', value: character });
  }
  for (const entry of loreEntries.filter((item) => item.enabled)) {
    sourcesById.set(`lore:${entry.category}:${entry.id}`, { kind: 'lore', value: entry });
  }
  return { version, generatedAt, records, sourcesById };
}

function resolveTermIndexOrigins(
  options: Pick<
    GenerateTermSummariesOptions,
    'canonicalOrigin' | 'assetOrigin' | 'appOrigin'
  >,
  env: Readonly<Record<string, string | undefined>>,
): TermIndexOrigins {
  const testOrigin = env.NODE_ENV === 'test' ? 'https://daoyuan.invalid' : undefined;
  const canonicalOrigin = options.canonicalOrigin
    ?? env.NEXT_PUBLIC_CANONICAL_ORIGIN?.trim()
    ?? testOrigin;
  const assetOrigin = options.assetOrigin
    ?? env.DAOYUAN_ASSET_ORIGIN?.trim()
    ?? (env.NODE_ENV === 'test' ? 'https://assets.daoyuan.invalid' : undefined);
  const appOrigin = options.appOrigin
    ?? env.NEXT_PUBLIC_SITE_URL?.trim()
    ?? testOrigin;
  if (!canonicalOrigin || !assetOrigin || !appOrigin) {
    throw new Error(
      'NEXT_PUBLIC_CANONICAL_ORIGIN, DAOYUAN_ASSET_ORIGIN, and NEXT_PUBLIC_SITE_URL are required',
    );
  }
  return { canonicalOrigin, assetOrigin, appOrigin };
}

function readGeneratedAt(version: VersionKey, datasetRoot: string): string {
  const characterIndex = readVersionedArtifact(
    datasetPath(datasetRoot, version, 'index.json'),
    version,
    datasetIndexCodec,
  );
  const loreIndex = readVersionedArtifact(
    datasetPath(datasetRoot, version, 'lore', 'index.json'),
    version,
    datasetLoreIndexCodec,
  );
  return new Date(Math.max(Date.parse(characterIndex.generatedAt), Date.parse(loreIndex.generatedAt))).toISOString();
}

function readCharacters(version: VersionKey, datasetRoot: string): CharacterRecord[] {
  const index = readVersionedArtifact(
    datasetPath(datasetRoot, version, 'index.json'),
    version,
    datasetIndexCodec,
  );
  return index.characters.map((entry) => (
    readVersionedArtifact(
      datasetPath(datasetRoot, version, 'characters', `${entry.id}.json`),
      version,
      datasetCharacterCodec,
    ).character
  ));
}

function readLoreEntries(version: VersionKey, datasetRoot: string): LoreRecord[] {
  const index = readVersionedArtifact(
    datasetPath(datasetRoot, version, 'lore', 'index.json'),
    version,
    datasetLoreIndexCodec,
  );
  return index.entries.map((entry) => (
    readVersionedArtifact(
      datasetPath(datasetRoot, version, 'lore', `${entry.id}.json`),
      version,
      datasetLoreFileCodec,
    ).entry
  ));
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

function readExistingSummaryFile(pathname: string): ExistingSummaryFile {
  if (!fs.existsSync(pathname)) return {};
  return readTermSummaryFile(pathname);
}

/** Sets or, for a deferred record without a reviewed predecessor, omits one record. */
function assignRecord(file: TermSummaryFile, recordId: string, record: TermSummaryRecord | undefined): void {
  if (record) file.records[recordId] = record;
  else delete file.records[recordId];
  file.records = sortRecordMap(file.records);
}

function seedExistingRecords(
  records: Record<string, TermSummaryRecord> | undefined,
  allowedRecordIds: Set<string>,
): Record<string, TermSummaryRecord> {
  const seeded: Record<string, TermSummaryRecord> = {};
  for (const [id, record] of Object.entries(records ?? {})) {
    if (allowedRecordIds.has(id)) {
      seeded[id] = record;
    }
  }
  return sortRecordMap(seeded);
}

function buildBaselineRecord(record: TermRecord, sourceHash: string, updatedAt: string): TermSummaryRecord {
  const summary = record.summary.trim();
  return {
    kind: record.kind,
    title: record.title,
    summary,
    sourceHash,
    promptVersion: TERM_SUMMARY_PROMPT_VERSION,
    model: null,
    generatedBy: TERM_SUMMARY_GENERATED_BY_BASELINE,
    updatedAt,
    qualityIssues: diagnoseTermSummary(summary, record.title),
  };
}

async function generateRecordWithRetries({
  version,
  record,
  source,
  sourceHash,
  existingSummary,
  generatedAt,
  llmClient,
}: {
  version: VersionKey;
  record: TermRecord;
  source: SourceRecord;
  sourceHash: string;
  existingSummary: string;
  generatedAt: string;
  llmClient: TermSummaryLlmClient;
}): Promise<TermSummaryRecord> {
  let previousSummary: string | undefined;
  let validationIssues: TermSummaryQualityIssue[] | undefined;
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    const result = await llmClient({
      version,
      record,
      existingSummary,
      publicContext: publicContextForSource(source),
      fullDetailSource: fullDetailSourceForSource(source),
      attempt,
      previousSummary,
      validationIssues,
    });
    const summary = result.summary.trim();
    const issues = diagnoseTermSummary(summary, record.title);
    if (issues.length === 0) {
      return {
        kind: record.kind,
        title: record.title,
        summary,
        sourceHash,
        promptVersion: TERM_SUMMARY_PROMPT_VERSION,
        model: result.model ?? null,
        generatedBy: TERM_SUMMARY_GENERATED_BY_LLM,
        updatedAt: generatedAt,
        qualityIssues: [],
      };
    }
    previousSummary = summary;
    validationIssues = issues;
  }
  throw new Error(`LLM summary failed validation after retries: ${version} ${record.id} ${validationIssues?.join(', ') ?? ''}`);
}

function requireSource(context: TermSummaryBuildContext, id: string): SourceRecord {
  const source = context.sourcesById.get(id);
  if (!source) {
    throw new Error(`Missing source record for ${context.version} ${id}`);
  }
  return source;
}

function publicContextForSource(source: SourceRecord): Record<string, unknown> {
  if (source.kind === 'character') {
    return pickFields(source.value as unknown as Record<string, unknown>, [
      'aliases',
      'affiliation',
      'gender',
      'world',
      'realm',
      'realmTier',
      'identity',
      'position',
    ]);
  }
  return pickFields(source.value as unknown as Record<string, unknown>, [
    'category',
    'keys',
    'sourceComment',
  ]);
}

function fullDetailSourceForSource(source: SourceRecord): string {
  return source.kind === 'character' ? source.value.rawText : source.value.rawText;
}

function llmUserPayload(request: TermSummaryLlmRequest): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    version: request.version,
    kind: request.record.kind,
    title: request.record.title,
    terms: request.record.terms,
    publicContext: request.publicContext,
    existingSummary: request.existingSummary,
    fullDetailSource: request.fullDetailSource,
  };
  if (request.previousSummary !== undefined) {
    payload.previousSummary = request.previousSummary;
    payload.validationIssues = request.validationIssues ?? [];
  }
  return payload;
}

function collectReuseCandidates(existingFiles: Map<VersionKey, ExistingSummaryFile>): Map<string, { version: VersionKey; record: TermSummaryRecord }> {
  const result = new Map<string, { version: VersionKey; record: TermSummaryRecord }>();
  for (const [version, file] of existingFiles) {
    for (const record of Object.values(file.records ?? {})) {
      if (!record || record.promptVersion !== TERM_SUMMARY_PROMPT_VERSION) continue;
      if (record.qualityIssues.length > 0) continue;
      const key = reuseKey({
        sourceHash: record.sourceHash,
        promptVersion: record.promptVersion,
        kind: record.kind,
        title: record.title,
      });
      result.set(key, { version, record });
    }
  }
  return result;
}

function reuseKey({
  sourceHash,
  promptVersion,
  kind,
  title,
}: {
  sourceHash: string;
  promptVersion: number;
  kind: string;
  title: string;
}): string {
  return `${sourceHash}\0${promptVersion}\0${kind}\0${title}`;
}

function sameSummaryRecord(left: TermSummaryRecord | undefined, right: TermSummaryRecord): boolean {
  if (!left) return false;
  return JSON.stringify(left) === JSON.stringify(right);
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}



function parseEnvValue(rawValue: string): string {
  const value = rawValue.trim();
  if (
    (value.startsWith('"') && value.endsWith('"'))
    || (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}



function requireEnv(value: string | undefined, key: string): string {
  if (!value?.trim()) {
    throw new Error(`Missing ${key}`);
  }
  return value.trim();
}

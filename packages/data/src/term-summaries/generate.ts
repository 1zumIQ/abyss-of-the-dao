import fs from 'node:fs';
import path from 'node:path';
import * as z from 'zod';
import {
  REGISTERED_VERSION_KEYS,
  type ConcreteVersionKey as VersionKey,
} from '@daoyuan/content/versioning';
import { buildTermIndex, type TermRecord } from '@daoyuan/content/terms/index';
import {
  MAX_TERM_SUMMARY_CHARS,
  TERM_SUMMARY_PROMPT_VERSION,
  TERM_SUMMARY_SYSTEM_PROMPT,
} from './prompt';
import { catalogDataPackageRoot, catalogSeriesPath, monorepoRoot } from '@daoyuan/data/paths';
import {
  isPublishableTermSummary,
  TERM_SUMMARY_GENERATED_BY_LLM,
  TERM_SUMMARY_GENERATED_BY_MANUAL,
  type TermSummaryFile,
  type TermSummaryQualityIssue,
  type TermSummaryRecord,
} from './contracts';
import {
  diagnoseTermSummary,
  pickFields,
  readTermCatalog,
  readTermSummaryFile,
  sortRecordMap,
  sourceRecordsById,
  termSummarySourceHash,
  writeTermSummaryFile,
  type SourceRecord,
} from '@daoyuan/data/term-summaries';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

const projectRoot = catalogDataPackageRoot;

/** Records of one version generated at a time. */
const RECORD_CONCURRENCY = 4;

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

/** What a run did with one selected record. */
export type TermSummaryRecordAction =
  | 'generated'
  | 'reused'
  | 'skipped'
  | 'locked'
  | 'dry-run'
  | 'unchanged'
  | 'manual'
  | 'pending';

export type GenerateTermSummariesOptions = TermIndexOrigins & {
  versions?: VersionKey[];
  recordIds?: string[];
  dryRun?: boolean;
  datasetRoot?: string;
  outputRoot?: string;
  now?: () => Date;
  llmClient?: TermSummaryLlmClient;
  onRecord?: (record: Readonly<{ recordId: string; action: TermSummaryRecordAction }>) => void;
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
  action: TermSummaryRecordAction;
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

export function generateTermSummaries(options: GenerateTermSummariesOptions): Promise<GenerateTermSummariesResult> {
  return runPromise(Effect.gen(function* () {
    const datasetRoot = options.datasetRoot ?? projectRoot;
    const outputRoot = options.outputRoot ?? projectRoot;
    const dryRun = options.dryRun ?? false;
    const deferGeneration = options.generation === 'defer';
    const reviewed = new Map(Object.entries(options.reviewed ?? {}));
    const now = options.now ?? (() => new Date());
    const versions = options.versions ?? [...REGISTERED_VERSION_KEYS];
    const requestedRecordIds = Array.from(new Set((options.recordIds ?? []).map((recordId) => recordId.trim()).filter(Boolean)));
    const contexts = versions.map((version) => buildTermSummaryContext(
      version,
      datasetRoot,
      options,
    ));
    const existingFiles = new Map<VersionKey, ExistingSummaryFile>();
    for (const version of REGISTERED_VERSION_KEYS) {
      existingFiles.set(version, readExistingSummaryFile(catalogSeriesPath(version, 'term-summaries.json', outputRoot)));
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
      return yield* Effect.fail(new Error(`Unknown record ids for selected versions: ${Array.from(remainingRequestedRecordIds).join(', ')}`));
    }

    const reuseCandidates = collectReuseCandidates(existingFiles);
    const result: GenerateTermSummariesResult = { versions: [] };

    for (const context of contexts) {
      const selectedRecords = recordsByVersion.get(context.version) ?? [];
      if (selectedRecords.length === 0) {
        continue;
      }
      const existingFile = existingFiles.get(context.version) ?? {};
      const generatedAt = deferGeneration ? context.generatedAt : now().toISOString();
      const outputPath = catalogSeriesPath(context.version, 'term-summaries.json', outputRoot);
      const allRecordIds = new Set(context.records.map((record) => record.id));
      if (requestedRecordIds.length > 0 && !existingFile.records) {
        return yield* Effect.fail(new Error(`Scoped record reruns require an existing summary file: ${outputPath}`));
      }
      const file: TermSummaryFile = {
        version: context.version,
        promptVersion: TERM_SUMMARY_PROMPT_VERSION,
        maxSummaryChars: MAX_TERM_SUMMARY_CHARS,
        generatedAt,
        records: seedExistingRecords(existingFile.records, allRecordIds),
      };
      let changedCount = 0;
      let skippedCount = 0;

      const processRecord = Effect.fn('data.process-record')(function* (record: TermRecord): Effect.fn.Return<ProcessedTermSummaryRecord, unknown> {
        const source = requireSource(context, record.id);
        const sourceHash = termSummarySourceHash(source);
        const existing = existingFile.records?.[record.id];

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

        const existingSummary = existing?.summary?.trim() || record.summary.trim();
        const currentIssues = diagnoseTermSummary(existingSummary, record.title);
        const stale = !existing || existing.sourceHash !== sourceHash || existing.promptVersion !== TERM_SUMMARY_PROMPT_VERSION;
        const invalid = currentIssues.length > 0 || (existing?.qualityIssues?.length ?? 0) > 0;

        if (existing?.locked) {
          if ((stale || invalid) && deferGeneration) {
            return { record: existing, action: 'pending', changed: false, skipped: true };
          }
          if (stale || invalid) {
            return yield* Effect.fail(new Error(`Locked summary is stale or invalid: ${context.version} ${record.id}`));
          }
          return {
            record: existing,
            action: 'locked',
            changed: false,
            skipped: true,
          };
        }

        if (existing && !stale && !invalid && isPublishableTermSummary(existing)) {
          return {
            record: existing,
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
        if (reused && reused.version !== context.version) {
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
            record: existing,
            action: 'dry-run',
            changed: false,
            skipped: true,
          };
        }

        const llmClient = options.llmClient ?? openAiCompatibleLlmClient();
        const generated = yield* generateRecordWithRetries({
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
      });

      yield* Effect.forEach(selectedRecords, (record) => processRecord(record).pipe(
        Effect.map((processed) => {
          if (processed.changed) changedCount += 1;
          if (processed.skipped) skippedCount += 1;
          assignRecord(file, record.id, processed.record);
          options.onRecord?.({ recordId: record.id, action: processed.action });
        }),
      ), { concurrency: RECORD_CONCURRENCY, discard: true });
      if (changedCount === 0 && existingFile.generatedAt !== undefined && deferGeneration) {
        // A rerun that changes no record keeps the committed file bytes.
        file.generatedAt = existingFile.generatedAt;
      }

      if (!dryRun) {
        writeTermSummaryFile(outputPath, file);
      }
      result.versions.push({
        version: context.version,
        outputPath,
        recordCount: selectedRecords.length,
        changedCount,
        skippedCount,
        written: !dryRun,
      });
    }

    return result;
  }));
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
  return (request) => runPromise(Effect.gen(function* () {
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

    const response = yield* portStep(() => fetchImpl(`${baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }));
    if (!response.ok) {
      // The status already reports the failure; an unreadable body only leaves its text out.
      const errorText = yield* portStep(() => response.text()).pipe(Effect.orElseSucceed(() => ''));
      return yield* Effect.fail(new Error(`OpenAI-compatible summary request failed with ${response.status}: ${errorText.slice(0, 500)}`));
    }
    return decodeOpenAiCompatibleSummaryResponse(yield* portStep(() => response.json()), model);
  }));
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
  const { characters, loreEntries, generatedAt } = readTermCatalog(version, datasetRoot);
  const records = buildTermIndex({
    version,
    generatedAt,
    ...origins,
    characters,
    loreEntries,
  }).records;
  return { version, generatedAt, records, sourcesById: sourceRecordsById(characters, loreEntries) };
}

function readExistingSummaryFile(pathname: string): ExistingSummaryFile {
  if (!fs.existsSync(pathname)) return {};
  return readTermSummaryFile(pathname);
}

/** Sets or, for a deferred record without a reviewed predecessor, omits one record. */
function assignRecord(file: TermSummaryFile, recordId: string, record: TermSummaryRecord | undefined): void {
  if (record) file.records[recordId] = record;
  else delete file.records[recordId];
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

const generateRecordWithRetries = Effect.fn('data.generate-record-with-retries')(function* ({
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
}): Effect.fn.Return<TermSummaryRecord, unknown> {
  let previousSummary: string | undefined;
  let validationIssues: TermSummaryQualityIssue[] | undefined;
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    const result = yield* portStep(() => llmClient({
      version,
      record,
      existingSummary,
      publicContext: publicContextForSource(source),
      fullDetailSource: source.value.rawText,
      attempt,
      previousSummary,
      validationIssues,
    }));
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
  return yield* Effect.fail(new Error(`LLM summary failed validation after retries: ${version} ${record.id} ${validationIssues?.join(', ') ?? ''}`));
});

function requireSource(context: TermSummaryBuildContext, id: string): SourceRecord {
  const source = context.sourcesById.get(id);
  if (!source) {
    throw new Error(`Missing source record for ${context.version} ${id}`);
  }
  return source;
}

function publicContextForSource(source: SourceRecord): Record<string, unknown> {
  if (source.kind === 'character') {
    return pickFields(source.value, [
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
  return pickFields(source.value, [
    'category',
    'keys',
    'sourceComment',
  ]);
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
      if (record.promptVersion !== TERM_SUMMARY_PROMPT_VERSION || !isPublishableTermSummary(record)) continue;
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

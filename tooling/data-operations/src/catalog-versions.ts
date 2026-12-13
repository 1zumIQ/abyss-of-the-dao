import fs from 'node:fs';
import path from 'node:path';

import * as Effect from 'effect/Effect';

import type { CardFileInspection, CatalogVersionsProvision, InputState } from '@daoyuan/app-manifest/provisions';
import { failed } from '@daoyuan/cli/operation';
import { REGISTERED_VERSION_KEYS, type ConcreteVersionKey } from '@daoyuan/content/versioning';
import { VERSION_DEFINITIONS } from '@daoyuan/content/versioning/cards';
import { decodeCardFile, readReferencedCardSource, type DecodedCardFile } from '@daoyuan/data/card-file';
import { CATALOG_TERM_INDEX_ORIGINS, buildCatalogData, catalogTimestampInputs } from '@daoyuan/data/catalog-build';
import { loadExtractionConfig } from '@daoyuan/data/extraction-config';
import { compareImageIndexSnapshots, upstreamImageIndexUrl } from '@daoyuan/data/image-index-snapshot';
import { catalogDataCardSourcePath, catalogDataPackageRoot, catalogDataPath } from '@daoyuan/data/paths';
import { diffCardSources, summarizeCardSourceDiff } from '@daoyuan/data/source-diff';
import { termSummaryOutputPath } from '@daoyuan/data/term-summaries';
import { generateTermSummaries, loadDaoyuanToolingEnv, openAiCompatibleLlmClient } from '@daoyuan/data/term-summaries/generate';
import {
  VERSION_DEFINITIONS_PATH,
  planCardRegistration,
  renderVersionDefinitionsSource,
  seriesForCoreVersion,
} from '@daoyuan/data/version-registration';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import semver from 'semver';
import { z } from 'zod';

const reviewedSummariesSchema = z.record(z.string().min(1), z.string());

function relative(context: Readonly<{ repositoryRoot: string }>, pathname: string): string {
  return path.relative(context.repositoryRoot, pathname);
}

function readCard(cardPath: string, repositoryRoot: string): DecodedCardFile {
  const absolute = path.resolve(repositoryRoot, cardPath);
  if (!fs.existsSync(absolute)) throw failed(`Card file does not exist: ${cardPath}`);
  return decodeCardFile(new Uint8Array(fs.readFileSync(absolute)));
}

function inspection(decoded: DecodedCardFile): CardFileInspection {
  const { inspection: report } = decoded;
  return {
    format: report.format,
    formalName: report.card?.name ?? null,
    detectedCoreVersion: report.card?.detectedCoreVersion ?? null,
    problems: report.problems,
    report,
  };
}

function registeredSeries(key: string) {
  return VERSION_DEFINITIONS.catalog.find((series) => series.key === key);
}

function requireRegisteredSeries(series: string): ConcreteVersionKey {
  if (!(REGISTERED_VERSION_KEYS as readonly string[]).includes(series)) {
    throw failed(`Series ${series} is not registered; registered series: ${REGISTERED_VERSION_KEYS.join(', ')}`);
  }
  return series as ConcreteVersionKey;
}

/** Writes bytes only when they differ, creating the directory; reports the input's state. */
function stateOf(target: string, bytes: Uint8Array): InputState {
  if (!fs.existsSync(target)) return 'created';
  return Buffer.compare(fs.readFileSync(target), bytes) === 0 ? 'reused' : 'updated';
}

function write(target: string, bytes: Uint8Array | string): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes);
}

/** A provision method whose body runs synchronously: its throw rejects the Promise the provision declares. */
function settled<A>(body: () => A): Promise<A> {
  return runPromise(Effect.try({ try: body, catch: (error) => error }));
}

/** Card inputs, registration, image snapshots and summaries of the game catalog. */
export const catalogVersions = {
  inspectCard: (cardPath, context) => settled(() => inspection(readCard(cardPath, context.repositoryRoot))),

  extract: ({ cardPath, coreVersion, series, apply }, context) => settled(() => {
    seriesForCoreVersion(coreVersion);
    const seriesKey = series ?? seriesForCoreVersion(coreVersion).key;
    const decoded = readCard(cardPath, context.repositoryRoot);
    const report = inspection(decoded);
    const sourcePath = catalogDataCardSourcePath(coreVersion);
    const coverPath = catalogDataPath('data/catalog/versions', seriesKey, 'cover.png');
    const sourceState: InputState = decoded.sourceBytes ? stateOf(sourcePath, decoded.sourceBytes) : 'unavailable';
    const selected = registeredSeries(seriesKey)?.coreVersion;
    // A cover follows its series selection: an older patch never replaces the current one.
    const ownsCover = selected === undefined || semver.gte(coreVersion, selected);
    const coverState: InputState = !decoded.coverBytes
      ? 'unavailable'
      : ownsCover ? stateOf(coverPath, decoded.coverBytes) : 'reused';
    const source = { path: relative(context, sourcePath), state: sourceState === 'updated' ? 'conflict' as const : sourceState };
    if (apply && decoded.sourceBytes && source.state === 'created') write(sourcePath, decoded.sourceBytes);
    if (apply && decoded.coverBytes && source.state !== 'conflict' && decoded.sourceBytes && ownsCover
      && (coverState === 'created' || coverState === 'updated')) {
      write(coverPath, decoded.coverBytes);
    }
    return {
      coreVersion,
      series: seriesKey,
      source,
      cover: { path: relative(context, coverPath), state: coverState },
      inspection: report,
      provenance: {
        cardFile: path.basename(cardPath),
        file: decoded.inspection.file,
        format: decoded.inspection.format,
        crc: decoded.inspection.png ? { allValid: decoded.inspection.png.allCrcValid, chunks: decoded.inspection.png.chunks.length } : null,
        payloads: decoded.inspection.payloads,
        payloadsAgree: decoded.inspection.payloadsAgree,
        source: decoded.inspection.source,
        cover: decoded.inspection.png?.cover ?? null,
        card: decoded.inspection.card,
        executedContent: false,
      },
    };
  }),

  diff: ({ from, to }, context) => settled(() => {
    try {
      const before = readReferencedCardSource({ coreVersion: from }, context.repositoryRoot);
      const after = readReferencedCardSource(to, context.repositoryRoot);
      const diff = diffCardSources(before.source, after.source);
      return { summary: { from: before.label, to: after.label, ...summarizeCardSourceDiff(diff) }, diff };
    } catch (error) {
      throw failed((error as Error).message, { cause: error });
    }
  }),

  register: (request, context) => settled(() => {
    const sourcePath = catalogDataCardSourcePath(request.coreVersion);
    const extracted = fs.existsSync(sourcePath);
    // A plan may precede extraction when it names the card's formal name; writing never does.
    if (!extracted && (request.apply || !request.formalName)) {
      throw failed(`Exact source ${request.coreVersion} is not extracted; run daoyuan version extract first`);
    }
    const sourceName = extracted ? readReferencedCardSource({ coreVersion: request.coreVersion }, context.repositoryRoot).formalName : null;
    if (extracted && request.formalName && request.formalName !== sourceName) {
      throw failed(`Formal name ${request.formalName} differs from the source data.name ${String(sourceName)}; the Manifest requires them to match`);
    }
    const formalName = request.formalName ?? sourceName;
    if (!formalName) throw failed(`Exact source ${request.coreVersion} has no data.name`);
    let plan;
    try {
      plan = planCardRegistration(VERSION_DEFINITIONS, {
        coreVersion: request.coreVersion,
        formalName,
        ...(request.aliases ? { aliases: request.aliases } : {}),
        ...(request.from ? { from: request.from } : {}),
        ...(request.series ? { series: request.series } : {}),
        ...(request.label ? { label: request.label } : {}),
        ...(request.profile ? { profile: request.profile } : {}),
        ...(request.inheritsFrom ? { inheritsFrom: request.inheritsFrom } : {}),
        ...(request.characterPools === undefined ? {} : { characterPools: request.characterPools }),
        ...(request.opening === undefined ? {} : { opening: request.opening }),
        ...(request.keepSelection ? { select: false } : {}),
        publish: request.publish,
        makeDefault: request.makeDefault,
        termIndexLatest: request.termIndexLatest,
      });
    } catch (error) {
      throw failed((error as Error).message, { cause: error });
    }
    const written = request.apply && plan.changes.length > 0;
    if (written) {
      const current = fs.readFileSync(VERSION_DEFINITIONS_PATH, 'utf8');
      write(VERSION_DEFINITIONS_PATH, renderVersionDefinitionsSource(current, plan.definitions));
    }
    return {
      series: plan.series,
      path: relative(context, VERSION_DEFINITIONS_PATH),
      changes: plan.changes,
      reused: plan.reused,
      card: plan.card,
      written,
    };
  }),

  refreshImages: ({ series, filePath, revision, fetch: fetchUpstream, apply }, context) => runPromise(Effect.gen(function* () {
    const key = requireRegisteredSeries(series);
    if (loadExtractionConfig(key).imageDiscovery !== 'images-json') {
      return yield* Effect.fail(failed(`Series ${series} discovers images from its card source, not an ImageIndex snapshot`));
    }
    if (Boolean(filePath) === fetchUpstream) return yield* Effect.fail(failed('Pass either --file or --fetch'));
    let candidate: Uint8Array;
    if (fetchUpstream) {
      if (!revision) return yield* Effect.fail(failed('--fetch requires --revision <commit>'));
      const response = yield* portStep(() => fetch(upstreamImageIndexUrl(revision), { signal: context.signal }));
      if (!response.ok) return yield* Effect.fail(failed(`Upstream ImageIndex request failed with ${response.status}`));
      candidate = new Uint8Array(yield* portStep(() => response.arrayBuffer()));
    } else {
      const absolute = path.resolve(context.repositoryRoot, filePath!);
      if (!fs.existsSync(absolute)) throw failed(`ImageIndex file does not exist: ${filePath}`);
      candidate = new Uint8Array(fs.readFileSync(absolute));
    }
    const target = catalogDataPath('data/catalog/versions', series, 'images.json');
    const current = fs.existsSync(target) ? new Uint8Array(fs.readFileSync(target)) : null;
    let comparison;
    try {
      comparison = compareImageIndexSnapshots(current, candidate);
    } catch (error) {
      throw failed((error as Error).message, { cause: error });
    }
    const state: InputState = current === null ? 'created' : comparison.identical ? 'reused' : 'updated';
    if (apply && state !== 'reused') write(target, candidate);
    return {
      series,
      path: relative(context, target),
      state,
      sourceRevision: revision ?? null,
      entityCount: comparison.entityCount,
      entities: comparison.entities,
      sourceUrls: comparison.sourceUrls,
    };
  }).pipe(Effect.catchDefect(Effect.fail))),

  summaries: ({ series, recordIds, reviewedPath, llm, apply, stagingRoot }, context) => runPromise(Effect.gen(function* () {
    const key = requireRegisteredSeries(series);
    let reviewed: Record<string, string> = {};
    if (reviewedPath) {
      const parsed = reviewedSummariesSchema.safeParse(JSON.parse(fs.readFileSync(path.resolve(context.repositoryRoot, reviewedPath), 'utf8')));
      if (!parsed.success) throw failed(`${reviewedPath} must map record IDs to reviewed summaries`);
      reviewed = parsed.data;
    }
    // The committed catalog may hold stale summaries, so records come from a staging build.
    yield* portStep(() => buildCatalogData({ outputRoot: stagingRoot, termSummaries: 'unchecked' }));
    let llmClient: ReturnType<typeof openAiCompatibleLlmClient> | undefined;
    if (llm) {
      loadDaoyuanToolingEnv();
      llmClient = openAiCompatibleLlmClient({ ...process.env, ...context.environment } as Parameters<typeof openAiCompatibleLlmClient>[0]);
    }
    const records: { id: string; action: string }[] = [];
    const result = yield* portStep(() => generateTermSummaries({
      versions: [key],
      recordIds: [...recordIds, ...(recordIds.length > 0 ? Object.keys(reviewed) : [])].filter((id, index, all) => all.indexOf(id) === index),
      datasetRoot: stagingRoot,
      outputRoot: catalogDataPackageRoot,
      ...CATALOG_TERM_INDEX_ORIGINS,
      dryRun: !apply,
      generation: llm ? 'llm' : 'defer',
      reviewed,
      ...(llmClient ? { llmClient } : {}),
      onProgress: (event) => {
        if (event.type === 'record') records.push({ id: event.recordId, action: event.action });
      },
    }));
    return {
      series,
      path: relative(context, termSummaryOutputPath(catalogDataPackageRoot, key)),
      written: result.versions.some(({ written, changedCount }) => written && changedCount > 0),
      records: records.sort((left, right) => left.id.localeCompare(right.id)),
    };
  }).pipe(Effect.catchDefect(Effect.fail))),

  timestampInputs: () => catalogTimestampInputs(),
} satisfies CatalogVersionsProvision;

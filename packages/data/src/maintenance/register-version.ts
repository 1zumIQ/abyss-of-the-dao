import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import semver from 'semver';
import ts from 'typescript';
import * as z from 'zod';

import { monorepoRoot } from '@daoyuan/data/paths';
import { versionDefinitionsSchema } from '@daoyuan/data/version-definitions';

/**
 * Plans one exact-card registration against `VERSION_DEFINITIONS` and renders
 * the definitions back into their source file in its handwritten style, so
 * an unchanged registration reproduces the file byte for byte. Existing exact
 * identities are never rewritten: a conflicting request fails.
 */
export const VERSION_DEFINITIONS_PATH = path.join(monorepoRoot, 'packages/content/src/versioning/definitions.ts');

type VersionDefinitionsData = z.output<typeof versionDefinitionsSchema>;
type CardDefinitionData = VersionDefinitionsData['cards'][number];
type ComponentProfile = Exclude<CardDefinitionData['manifest'], false>['componentProfile'];

export type CardRegistrationRequest = Readonly<{
  coreVersion: string;
  /** Exact `data.name` of the source; the CardManifest requires them to match. */
  formalName: string;
  aliases?: readonly string[];
  /** Registered card whose reviewed profile and capabilities are the defaults. */
  from?: string;
  series?: string;
  label?: string;
  profile?: ComponentProfile;
  inheritsFrom?: string;
  characterPools?: boolean;
  opening?: boolean;
  /** Advance the series selection to this card (default: when it is newer). */
  select?: boolean;
  publish?: boolean;
  makeDefault?: boolean;
  termIndexLatest?: boolean;
}>;

export type CardRegistrationPlan = Readonly<{
  definitions: VersionDefinitionsData;
  card: CardDefinitionData;
  series: string;
  /** What the registration changes, in order; empty when it is already registered. */
  changes: readonly string[];
  reused: readonly string[];
}>;

export function seriesForCoreVersion(coreVersion: string): Readonly<{ key: string; label: string }> {
  const parsed = semver.parse(coreVersion);
  if (!parsed || parsed.prerelease.length > 0 || parsed.build.length > 0) throw new Error(`Invalid exact card version: ${coreVersion}`);
  return { key: `v${parsed.major}${parsed.minor}`, label: `${parsed.major}.${parsed.minor}` };
}

export function planCardRegistration(current: unknown, request: CardRegistrationRequest): CardRegistrationPlan {
  const definitions = structuredClone(versionDefinitionsSchema.parse(current));
  const derived = seriesForCoreVersion(request.coreVersion);
  const seriesKey = request.series ?? derived.key;
  const changes: string[] = [];
  const reused: string[] = [];
  const parent = request.from === undefined ? undefined : definitions.cards.find(({ coreVersion }) => coreVersion === request.from);
  if (request.from !== undefined && !parent) throw new Error(`Card ${request.from} is not registered`);

  let series = definitions.catalog.find(({ key }) => key === seriesKey);
  const createdSeries = !series;
  if (!series) {
    series = { key: seriesKey, label: request.label ?? derived.label, coreVersion: request.coreVersion };
    definitions.catalog.push(series);
    changes.push(`register series ${seriesKey} selecting ${request.coreVersion}`);
  }

  const parentManifest = parent?.manifest || undefined;
  const profile = request.profile ?? parentManifest?.componentProfile;
  const inheritsFrom = request.inheritsFrom ?? (parentManifest ? request.from : undefined);
  const card: CardDefinitionData = {
    coreVersion: request.coreVersion,
    catalogVersion: seriesKey,
    formalName: request.formalName,
    aliases: [...(request.aliases ?? [])],
    manifest: profile ? { componentProfile: profile, ...(inheritsFrom ? { inheritsFrom } : {}) } : false,
    characterPools: request.characterPools ?? parent?.characterPools ?? false,
    opening: request.opening ?? parent?.opening ?? false,
  };
  const existing = definitions.cards.find(({ coreVersion }) => coreVersion === request.coreVersion);
  if (existing) {
    if (!isDeepStrictEqual(existing, card)) {
      throw new Error(`Card ${request.coreVersion} is already registered differently; exact identities are never rewritten`);
    }
    reused.push(`card ${request.coreVersion} is already registered`);
  } else {
    definitions.cards.push(card);
    definitions.cards.sort((left, right) => semver.compare(left.coreVersion, right.coreVersion));
    changes.push(`register card ${request.coreVersion} in ${seriesKey}`);
  }

  const select = request.select ?? semver.gt(request.coreVersion, series.coreVersion);
  if (createdSeries) {
    // The new series selects its first card.
  } else if (series.coreVersion === request.coreVersion) {
    reused.push(`${seriesKey} already selects ${request.coreVersion}`);
  } else if (select) {
    changes.push(`advance ${seriesKey} from ${series.coreVersion} to ${request.coreVersion}`);
    series.coreVersion = request.coreVersion;
  }

  const policy = definitions.catalogPolicy;
  if (request.publish) {
    if (policy.published.includes(seriesKey)) reused.push(`${seriesKey} is already published`);
    else {
      const order = definitions.catalog.map(({ key }) => key);
      policy.published = [...policy.published, seriesKey].sort((left, right) => order.indexOf(left) - order.indexOf(right));
      changes.push(`publish ${seriesKey}`);
    }
  }
  for (const [requested, field] of [[request.makeDefault, 'default'], [request.termIndexLatest, 'termIndexLatest']] as const) {
    if (!requested) continue;
    if (policy[field] === seriesKey) reused.push(`${field} is already ${seriesKey}`);
    else {
      changes.push(`set ${field} from ${policy[field]} to ${seriesKey}`);
      policy[field] = seriesKey;
    }
  }

  return { definitions: versionDefinitionsSchema.parse(definitions), card, series: seriesKey, changes, reused };
}

function quote(value: string): string {
  return `'${value.replaceAll('\\', '\\\\').replaceAll('\'', '\\\'').replaceAll('\n', '\\n')}'`;
}

function list(values: readonly string[]): string {
  return `[${values.map(quote).join(', ')}]`;
}

/** The `VERSION_DEFINITIONS` object literal in the file's handwritten style. */
function renderVersionDefinitionsLiteral(input: unknown): string {
  const definitions = versionDefinitionsSchema.parse(input);
  const lines = [
    '{',
    '  catalog: [',
    ...definitions.catalog.map(({ key, label, coreVersion }) => (
      `    { key: ${quote(key)}, label: ${quote(label)}, coreVersion: ${quote(coreVersion)} },`
    )),
    '  ],',
    '  catalogPolicy: {',
    `    published: ${list(definitions.catalogPolicy.published)},`,
    `    default: ${quote(definitions.catalogPolicy.default)},`,
    `    termIndexLatest: ${quote(definitions.catalogPolicy.termIndexLatest)},`,
    '  },',
    '  cards: [',
    ...definitions.cards.flatMap((card) => [
      '    {',
      `      coreVersion: ${quote(card.coreVersion)},`,
      `      catalogVersion: ${quote(card.catalogVersion)},`,
      `      formalName: ${quote(card.formalName)},`,
      `      aliases: ${list(card.aliases)},`,
      `      manifest: ${card.manifest
        ? `{ componentProfile: ${quote(card.manifest.componentProfile)}${
          card.manifest.inheritsFrom ? `, inheritsFrom: ${quote(card.manifest.inheritsFrom)}` : ''
        } }`
        : 'false'},`,
      `      characterPools: ${card.characterPools},`,
      `      opening: ${card.opening},`,
      '    },',
    ]),
    '  ],',
    '}',
  ];
  return lines.join('\n');
}

/** Replaces only the `VERSION_DEFINITIONS` data in the definitions source, keeping its declarations. */
export function renderVersionDefinitionsSource(source: string, definitions: unknown): string {
  const sourceFile = ts.createSourceFile('definitions.ts', source, ts.ScriptTarget.Latest, true);
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'VERSION_DEFINITIONS') continue;
      let value = declaration.initializer;
      while (value && (ts.isAsExpression(value) || ts.isSatisfiesExpression(value))) value = value.expression;
      if (!value || !ts.isObjectLiteralExpression(value)) throw new Error('VERSION_DEFINITIONS is not an object literal');
      return source.slice(0, value.getStart(sourceFile)) + renderVersionDefinitionsLiteral(definitions) + source.slice(value.end);
    }
  }
  throw new Error('VERSION_DEFINITIONS declaration is missing');
}

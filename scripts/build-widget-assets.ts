import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONCRETE_VERSION_KEYS, DEFAULT_VERSION_KEY, type VersionKey } from '../src/config/versions';
import type { CharacterRecord } from '../src/domain/character';
import type { LoreRecord } from '../src/domain/lore';
import { buildTermIndex } from '../src/widget/term-index';

const projectRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

type DatasetIndex = {
  generatedAt: string;
  characters: Array<{ id: number }>;
};

type LoreIndex = {
  generatedAt: string;
  entries: Array<{ id: number }>;
};

type CharacterFile = {
  character: CharacterRecord;
};

type LoreFile = {
  entry: LoreRecord;
};

export type BuildWidgetAssetsOptions = {
  outputRoot?: string;
  datasetRoot?: string;
  canonicalOrigin?: string;
  bundleWidget?: boolean;
  bundleBuilder?: (options: {
    entryPoints: string[];
    outfile: string;
    absWorkingDir: string;
    bundle: boolean;
    format: 'esm';
    target: string;
    sourcemap: boolean;
    minify: boolean;
  }) => Promise<void>;
};

export function getWidgetOutputPaths(outputRoot = projectRoot) {
  const widgetRoot = path.join(outputRoot, 'public', 'widgets');
  return {
    widgetRoot,
    termIndexDir: path.join(widgetRoot, 'term-index'),
    widgetBundle: path.join(widgetRoot, 'daoyuan-term-widget.js'),
    widgetRuntimeBundle: path.join(widgetRoot, 'daoyuan-term-widget.runtime.js'),
  };
}

export async function buildWidgetAssets(options: BuildWidgetAssetsOptions = {}): Promise<void> {
  const outputRoot = options.outputRoot ?? projectRoot;
  const datasetRoot = options.datasetRoot ?? projectRoot;
  const canonicalOrigin = options.canonicalOrigin
    ?? process.env.NEXT_PUBLIC_CANONICAL_ORIGIN
    ?? 'https://daoyuan.mayuworld.com';
  const paths = getWidgetOutputPaths(outputRoot);
  fs.mkdirSync(paths.termIndexDir, { recursive: true });

  for (const version of CONCRETE_VERSION_KEYS) {
    const index = buildTermIndex({
      version,
      generatedAt: readGeneratedAt(version, datasetRoot),
      canonicalOrigin,
      characters: readCharacters(version, datasetRoot),
      loreEntries: readLoreEntries(version, datasetRoot),
    });
    const serializedIndex = `${JSON.stringify(index, null, 2)}\n`;
    fs.writeFileSync(path.join(paths.termIndexDir, `${version}.json`), serializedIndex);

    if (version === DEFAULT_VERSION_KEY) {
      fs.writeFileSync(path.join(paths.termIndexDir, 'latest.json'), serializedIndex);
    }
  }

  if (options.bundleWidget !== false) {
    const build = options.bundleBuilder ?? (await import('esbuild')).build;
    await build({
      entryPoints: [path.join(projectRoot, 'src', 'widget', 'daoyuan-term-widget.ts')],
      outfile: paths.widgetRuntimeBundle,
      absWorkingDir: projectRoot,
      bundle: true,
      format: 'esm',
      target: 'es2022',
      sourcemap: false,
      minify: true,
    });
    await build({
      entryPoints: [path.join(projectRoot, 'src', 'widget', 'daoyuan-term-widget-loader.ts')],
      outfile: paths.widgetBundle,
      absWorkingDir: projectRoot,
      bundle: true,
      format: 'esm',
      target: 'es2022',
      sourcemap: false,
      minify: true,
    });
  }
}

function readGeneratedAt(version: VersionKey, datasetRoot: string): string {
  const characterIndex = readJson<DatasetIndex>(datasetPath(datasetRoot, version, 'index.json'));
  const loreIndex = readJson<LoreIndex>(datasetPath(datasetRoot, version, 'lore', 'index.json'));
  return new Date(Math.max(Date.parse(characterIndex.generatedAt), Date.parse(loreIndex.generatedAt))).toISOString();
}

function readCharacters(version: VersionKey, datasetRoot: string): CharacterRecord[] {
  const index = readJson<DatasetIndex>(datasetPath(datasetRoot, version, 'index.json'));
  return index.characters.map((entry) => (
    readJson<CharacterFile>(datasetPath(datasetRoot, version, 'characters', `${entry.id}.json`)).character
  ));
}

function readLoreEntries(version: VersionKey, datasetRoot: string): LoreRecord[] {
  const index = readJson<LoreIndex>(datasetPath(datasetRoot, version, 'lore', 'index.json'));
  return index.entries.map((entry) => (
    readJson<LoreFile>(datasetPath(datasetRoot, version, 'lore', `${entry.id}.json`)).entry
  ));
}

function datasetPath(datasetRoot: string, version: VersionKey, ...segments: string[]): string {
  return path.join(datasetRoot, 'src', 'gen', 'datasets', version, ...segments);
}

function readJson<T>(pathname: string): T {
  return JSON.parse(fs.readFileSync(pathname, 'utf8')) as T;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildWidgetAssets().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}

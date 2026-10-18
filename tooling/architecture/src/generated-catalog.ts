import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import {
  compareCodeUnits,
  listFiles,
  readJsonFile,
  sha256,
  slashPath,
  stableJson,
  toJsonValue,
  type JsonValue,
} from './shared';

export async function extractGeneratedCatalogBaseline(
  projectRoot: string,
  outputRoot: string,
): Promise<JsonValue> {
  fs.rmSync(outputRoot, { recursive: true, force: true });
  fs.mkdirSync(outputRoot, { recursive: true });
  await runDatasetBuild(projectRoot, outputRoot);

  const generatedRoot = path.join(outputRoot, 'generated', 'catalog');
  const jsonPaths = [
    ...listFiles(generatedRoot).filter((pathname) => pathname.endsWith('.json')),
    path.join(outputRoot, 'generated', 'public', 'applause-character-registry.json'),
  ].filter((pathname) => fs.existsSync(pathname));

  const records = jsonPaths.map((pathname) => {
    const logicalKey = generatedCatalogLogicalKey(outputRoot, pathname);
    const normalized = normalizeGeneratedCatalogValue(readJsonFile(pathname));
    return {
      logicalKey,
      sha256: sha256(stableJson(normalized)),
    };
  }).sort((left, right) => compareCodeUnits(left.logicalKey, right.logicalKey));

  const typeScriptManifests = extractGeneratedTypeScriptManifestContracts(generatedRoot);

  const counts = records.reduce<Record<string, number>>((result, record) => {
    const kind = record.logicalKey.split(':').slice(0, 3).join(':');
    result[kind] = (result[kind] ?? 0) + 1;
    return result;
  }, {});

  return toJsonValue({
    schemaVersion: 1,
    provenance: 'DATASET_OUTPUT_ROOT temporary rebuild',
    normalization: { recursivelyOmittedKeys: ['generatedAt'] },
    counts,
    records,
    typeScriptManifests,
    aggregateSha256: sha256(stableJson({ records, typeScriptManifests })),
  });
}

export function normalizeGeneratedCatalogValue(value: unknown): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return toJsonValue(value);
  if (Array.isArray(value)) return value.map(normalizeGeneratedCatalogValue);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key, child]) => key !== 'generatedAt' && child !== undefined)
        .sort(([left], [right]) => compareCodeUnits(left, right))
        .map(([key, child]) => [key, normalizeGeneratedCatalogValue(child)]),
    );
  }
  throw new Error(`Unsupported generated catalog value: ${typeof value}`);
}

export function generatedCatalogLogicalKey(outputRoot: string, pathname: string): string {
  const relative = slashPath(path.relative(outputRoot, pathname));
  if (relative === 'generated/catalog/changelog.json' || relative === 'src/generated/catalog/changelog.json') {
    return 'changelog';
  }
  if (relative === 'generated/public/applause-character-registry.json' || relative === 'public/applause-character-registry.json') {
    return 'public:applause-character-registry';
  }
  const match = /^(?:generated\/catalog|src\/generated\/catalog)\/([^/]+)\/(.+)\.json$/.exec(relative);
  if (!match) throw new Error(`Unexpected generated catalog JSON path: ${relative}`);
  const [, version, suffix] = match;
  return datasetJsonLogicalKey(version!, suffix!);
}

type LoaderMapping = {
  exportName: string;
  version: string;
  id?: number;
  logicalTarget: string;
};

export function extractGeneratedTypeScriptManifestContracts(generatedRoot: string): JsonValue {
  const manifestFiles = [
    { logicalKey: 'dataset-loader-manifest', filename: 'manifest.ts' },
    { logicalKey: 'dataset-index-loader-manifest', filename: 'index-manifest.ts' },
  ];

  const manifests = manifestFiles.map(({ logicalKey, filename }) => {
    const pathname = path.join(generatedRoot, filename);
    if (!fs.existsSync(pathname)) throw new Error(`Temporary dataset build did not emit ${filename}.`);
    const sourceFile = ts.createSourceFile(
      pathname,
      fs.readFileSync(pathname, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );
    const exports: JsonValue[] = [];

    for (const statement of sourceFile.statements) {
      if (!ts.isVariableStatement(statement) || !hasExportModifier(statement)) continue;
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
        const exportName = declaration.name.text;
        const initializer = unwrapExpression(declaration.initializer);
        if (ts.isStringLiteralLike(initializer)) {
          exports.push(toJsonValue({
            exportName,
            kind: 'fingerprint',
            fingerprint: initializer.text,
          }));
          continue;
        }

        const mappings = collectLoaderMappings(exportName, initializer)
          .sort((left, right) => compareCodeUnits(stableJson(left), stableJson(right)));
        if (mappings.length > 0) {
          exports.push(toJsonValue({ exportName, kind: 'loader-map', mappings }));
        }
      }
    }

    exports.sort((left, right) => compareCodeUnits(stableJson(left), stableJson(right)));
    if (exports.length === 0) throw new Error(`Unable to extract generated exports from ${filename}.`);
    return toJsonValue({
      logicalKey,
      exports,
      semanticSha256: sha256(stableJson(exports)),
    });
  });

  return toJsonValue(manifests);
}

function collectLoaderMappings(exportName: string, initializer: ts.Expression): LoaderMapping[] {
  const imports: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length === 1
      && ts.isStringLiteralLike(node.arguments[0]!)
    ) {
      imports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  };
  visit(initializer);

  return imports.map((specifier) => {
    const target = /(?:^|\/)(v[^/]+)\/(.+)\.json$/u.exec(specifier);
    if (!target) throw new Error(`Unexpected JSON import in generated export ${exportName}.`);
    const [, version, suffix] = target;
    const idMatch = /^(?:characters|lore)\/(\d+)$/u.exec(suffix!);
    return {
      exportName,
      version: version!,
      ...(idMatch ? { id: Number(idMatch[1]) } : {}),
      logicalTarget: datasetJsonLogicalKey(version!, suffix!),
    };
  });
}

function hasExportModifier(node: ts.Node): boolean {
  return ts.canHaveModifiers(node)
    && Boolean(ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword));
}

function unwrapExpression(expression: ts.Expression): ts.Expression {
  if (
    ts.isAsExpression(expression)
    || ts.isTypeAssertionExpression(expression)
    || ts.isParenthesizedExpression(expression)
    || ts.isSatisfiesExpression(expression)
  ) return unwrapExpression(expression.expression);
  return expression;
}

function datasetJsonLogicalKey(version: string, suffix: string): string {
  if (suffix === 'index') return `dataset:${version}:index`;
  if (suffix === 'lore/index') return `dataset:${version}:lore-index`;
  if (suffix === 'fortunes/index') return `dataset:${version}:fortunes`;
  const character = /^characters\/(.+)$/.exec(suffix!);
  if (character) return `dataset:${version}:character:${character[1]}`;
  const lore = /^lore\/(.+)$/.exec(suffix!);
  if (lore) return `dataset:${version}:lore:${lore[1]}`;
  return `dataset:${version}:other:${suffix}`;
}

async function runDatasetBuild(projectRoot: string, outputRoot: string): Promise<void> {
  const tsx = path.join(projectRoot, 'node_modules', '.bin', 'tsx');
  const script = path.join(projectRoot, 'packages', 'catalog-data', 'src', 'build', 'build-data.ts');
  await new Promise<void>((resolve, reject) => {
    const child = spawn(tsx, [script], {
      cwd: projectRoot,
      env: {
        ...process.env,
        DATASET_OUTPUT_ROOT: outputRoot,
        // build-data.ts imports 'server-only' modules; mirror pnpm build:data's react-server condition.
        NODE_OPTIONS: [process.env.NODE_OPTIONS, '--conditions=react-server'].filter(Boolean).join(' '),
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    child.stderr?.resume();
    child.once('error', () => reject(new Error('Unable to start the temporary dataset build.')));
    child.once('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(
        `Temporary dataset build failed with exit code ${code ?? 'unknown'}. Run pnpm build:data separately for diagnostics.`,
      ));
    });
  });
}
